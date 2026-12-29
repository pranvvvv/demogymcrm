/**
 * One Gym object per owner. It runs that owner's actions one at a time (as the Apps Script lock did),
 * so two phones saving together cannot overwrite each other.
 * Kept in memory only, to save trips: the account, a short-lived Google access key and the sheet's tab list.
 * Kept in storage: IDs of recent saves, and which phones want the morning alert. Never any member data.
 */
import { DurableObject } from 'cloudflare:workers';
import { AppError, createSheet, refreshAccess } from './google.js';
import { country } from '../public/countries.js';
import { checkExistingSheet, cleanPhone, newSheetDoc, today } from './gym.js';
import { log, logError } from './log.js';
import { accessOf } from './plans.js';
import { checkEndpoint, newPushKeys, sendPush } from './push.js';
import { nice } from './report.js';
import { open } from './crypto.js';
import { getAccount, saveError, updateGoogle, updateProfile } from './supabase.js';
import { newTrainerDoc, openAnySheet } from './trainer.js';
import { sendReminder, testNumbers } from './whatsapp.js';

const ACTIONS = ['saveClient', 'markPaid', 'renewClient', 'deleteClient', 'markReminded', 'saveSettings', 'savePlans',
  'saveSession', 'saveProgress', 'deleteProgress']; // the last three are for trainers only
const ACCOUNT_MS = 60_000, TABS_MS = 600_000, KEEP_IDS = 300, MAX_PHONES = 10;

export class Gym extends DurableObject {
  queue = Promise.resolve();
  known = null; // { account, until }
  key = null; // { sealed, token, until }
  tabs = null; // { id, info, until }

  /** Every call waits its turn and answers { ok, data } or { ok, error, code }. */
  run(userId, job, args = []) {
    const turn = this.queue.then(async () => {
      try {
        const account = await this.account(userId);
        if (!account) throw new AppError('Please sign in again.', 'signed_out');
        if (!accessOf(account.sub).ok) throw new AppError('Your plan has ended.', 'plan_needed');
        return { ok: true, data: await this[job](account, ...args) };
      } catch (err) {
        if (!(err instanceof AppError)) {
          logError('gym_job_failed', err, { job });
          this.ctx.waitUntil(saveError(this.env, job, err, userId));
        }
        // Whatever went wrong may be fixed outside (payment, sign-in, sheet), so look again next time.
        this.known = this.tabs = null;
        return { ok: false, error: err instanceof AppError ? err.message : 'Something went wrong. Please try again.', code: err.code };
      }
    });
    this.queue = turn;
    return turn;
  }

  async account(userId) {
    if (this.known && this.known.until > Date.now()) return this.known.account;
    const account = await getAccount(this.env, userId);
    this.known = account && { account, until: Date.now() + ACCOUNT_MS };
    return account;
  }
  /** Opening the app or signing in always looks at the account afresh. */
  async refresh(userId) { this.known = null; return this.account(userId); }
  /** The account was deleted: nothing of it stays here. */
  async forget() { this.known = this.key = this.tabs = null; await this.ctx.storage.deleteAll(); }

  async token({ id, google }) {
    const sealed = google.refresh_token_enc;
    if (!sealed) throw new AppError('Connect Google Sheets to continue.', 'reconnect');
    if (this.key && this.key.sealed === sealed && this.key.until > Date.now()) return this.key.token;
    const refresh = await open(this.env.APP_SECRET, 'google', sealed, id);
    if (!refresh) throw new AppError('Google needs you to connect again.', 'reconnect');
    const out = await refreshAccess(this.env, refresh);
    this.key = { sealed, token: out.access_token, until: Date.now() + (out.expires_in - 120) * 1000 };
    return out.access_token;
  }

  async sheet(account) {
    const id = account.google.spreadsheet_id;
    if (!id) throw new AppError('Set up your Google Sheet first.', 'setup');
    const token = await this.token(account);
    const info = this.tabs && this.tabs.id === id && this.tabs.until > Date.now() ? this.tabs.info : undefined;
    const load = (known) => openAnySheet(token, id, account.email, known);
    // A remembered tab may have been renamed since, so check the list again before giving up.
    const sheet = await load(info).catch((err) => { if (info) return load(); throw err; });
    if (sheet.info !== info) this.tabs = { id, info: sheet.info, until: Date.now() + TABS_MS };
    return sheet;
  }

  /** `once` is the save's own ID. If the same save arrives twice (bad signal, double tap) it is done only once. */
  async action(account, name, args, once) {
    if (name !== 'getData' && !ACTIONS.includes(name)) throw new AppError('Unknown action');
    const sheet = await this.sheet(account);
    if (account.pending) await this.applyEdit(account, sheet);
    await this.matchAccount(account, sheet.settings);
    if (name === 'getData') return sheet.data();
    if (!sheet[name]) throw new AppError('Unknown action');
    const done = once ? await this.ctx.storage.get('done') || [] : [];
    if (once && done.includes(once)) return sheet.data();
    const data = await sheet[name](...args);
    if (this.tabs) this.tabs.info = sheet.info; // the save may have looked the tabs up again, or made one
    if (name === 'saveSettings') await this.matchAccount(account, sheet.settings);
    if (once) await this.ctx.storage.put('done', [...done, once].slice(-KEEP_IDS));
    return data;
  }

  /** A name or number changed by the admin goes into the owner's sheet, while the owner is using the app. */
  async applyEdit(account, sheet) {
    try {
      const changes = Object.entries(account.pending).map(([k, to]) => [k, { from: sheet.settings[k], to }]);
      await sheet.saveSettings(Object.fromEntries(changes));
      if (this.tabs) this.tabs.info = sheet.info;
      await updateProfile(this.env, account.id, { pending_edit: null });
      account.pending = null;
    } catch (err) { logError('admin_edit_failed', err); } // tried again on the next visit
  }

  async saveGoogle(account, patch) {
    await updateGoogle(this.env, account.id, patch);
    Object.assign(account.google, patch);
  }

  /** The sheet decides. The account keeps a copy of the report hour, of the names and number it was set up with, and of whether it is a gym or a trainer. */
  async matchAccount(account, s) {
    if (s.reportHour !== account.google.report_hour) await this.saveGoogle(account, { report_hour: s.reportHour });
    const want = { gym: ['gym_name', s.gym], name: ['name', s.owner === 'Owner' ? '' : s.owner], whatsapp: ['whatsapp', s.ownerPhone],
      kind: ['kind', s.type] };
    const stale = Object.keys(want).filter((k) => want[k][1] && want[k][1] !== account[k]);
    if (!stale.length) return;
    // Already safe in the sheet. If this copy fails, the next visit tries again.
    try {
      await updateProfile(this.env, account.id, Object.fromEntries(stale.map((k) => want[k])));
      for (const k of stale) account[k] = want[k][1];
    } catch (err) { logError('profile_copy_failed', err); }
  }

  /** Makes the owner's sheet. `replace` is only for a sheet that was deleted. */
  async setup(account, { gym, whatsapp, type, country: id, replace }) {
    gym = String(gym || '').trim().slice(0, 80);
    const place = country(id), phone = cleanPhone(whatsapp, place.cc);
    if (!gym) throw new AppError(type === 'trainer' ? 'Please enter your name.' : 'Please enter your gym name.');
    if (phone.length < 10 || phone.length > 15) throw new AppError(place.cc === '91' ? 'Please enter a 10-digit WhatsApp number.' : 'Please enter a valid WhatsApp number.');
    if (account.google.spreadsheet_id) {
      if (!replace) return null; // a second tap must not make a second sheet
      const gone = await this.sheet(account).then(() => false, (e) => { if (e.code === 'sheet_missing') return true; throw e; });
      if (!gone) return null;
    }
    const made = await createSheet(await this.token(account), (type === 'trainer' ? newTrainerDoc : newSheetDoc)({ gym, owner: account.name, whatsapp: phone, email: account.email, place }));
    await this.saveGoogle(account, { spreadsheet_id: made.spreadsheetId, report_hour: 7, last_report_date: today() });
    await updateProfile(this.env, account.id, { gym_name: gym, whatsapp: phone, kind: type });
    return null;
  }

  async useSheet(account, id) {
    if (!/^[\w-]{20,}$/.test(String(id))) throw new AppError('Please pick a Google Sheet.');
    const token = await this.token(account);
    await checkExistingSheet(token, id);
    const { settings } = await openAnySheet(token, id, account.email);
    await this.saveGoogle(account, { spreadsheet_id: id, report_hour: settings.reportHour, last_report_date: today() });
    await updateProfile(this.env, account.id, { gym_name: settings.gym, whatsapp: settings.ownerPhone, kind: settings.type });
    return null;
  }

  /** Short-lived key for Google's own file picker. It only reaches files this app made or was given. */
  async pickerToken(account) { return this.token(account); }

  /* ---------------- morning alert on the owner's phone ---------------- */
  async pushKey() {
    let push = await this.ctx.storage.get('push');
    if (!push) await this.ctx.storage.put('push', push = { keys: await newPushKeys(), phones: [] });
    return push.keys.publicKey;
  }
  async pushOn(_account, endpoint) {
    endpoint = checkEndpoint(endpoint);
    await this.pushKey();
    const push = await this.ctx.storage.get('push');
    await this.ctx.storage.put('push', { ...push, phones: [...push.phones.filter((p) => p !== endpoint), endpoint].slice(-MAX_PHONES) });
    return null;
  }
  async pushOff(_account, endpoint) {
    const push = await this.ctx.storage.get('push');
    if (push) await this.ctx.storage.put('push', { ...push, phones: push.phones.filter((p) => p !== endpoint) });
    return null;
  }
  async alertPhones(appUrl) {
    const push = await this.ctx.storage.get('push');
    const gone = [];
    await Promise.all(push.phones.map((p) => sendPush(push.keys, p, appUrl)
      .then((ok) => { if (!ok) gone.push(p); }, (err) => logError('push_failed', err))));
    if (gone.length) await this.ctx.storage.put('push', { ...push, phones: push.phones.filter((p) => !gone.includes(p)) });
  }

  /** Official WhatsApp test sends: only members whose number is on the test list, once per plan period. */
  async autoRemind(sheet, due, numbers) {
    for (const c of due.filter((c) => numbers.includes(c.phone))) {
      try {
        await sendReminder(this.env, c, sheet.settings.gym, nice(c.expiry));
        await sheet.markReminded(c.id);
        log('whatsapp_sent');
      } catch (err) { logError('whatsapp_failed', err); }
    }
  }

  /** Once a day at the owner's hour: the phone alert and the WhatsApp test reminders. Nothing is emailed. */
  async morning(account, appUrl) {
    const push = await this.ctx.storage.get('push');
    const alerts = push && push.phones.length, numbers = testNumbers(this.env);
    if (alerts || numbers.length) {
      const sheet = await this.sheet(account);
      const data = sheet.data(), due = sheet.due(), worthAlert = sheet.alertToday();
      await this.saveGoogle(account, { last_report_date: today() });
      if (numbers.length && data.settings.type === 'gym') await this.autoRemind(sheet, due, numbers);
      if (alerts && worthAlert) await this.alertPhones(appUrl);
    } else await this.saveGoogle(account, { last_report_date: today() });
    return null;
  }
}
