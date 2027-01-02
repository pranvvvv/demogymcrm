/**
 * One Gym object per owner. It runs that owner's actions one at a time (as the Apps Script lock did),
 * so two phones saving together cannot overwrite each other.
 * Kept in memory only, to save trips: the account, a short-lived Google access key and the sheet's tab list.
 * Kept in storage: IDs of recent saves, which phones want the morning alert, and the serial numbers of the gym's machines. Never any member data.
 * A fingerprint machine has an object of its own in the same namespace, named 'machine:' and its serial number. It only knows whose machine it is.
 * (One class for both, because a new class would stop Cloudflare from rolling back to the version before it.)
 */
import { DurableObject } from 'cloudflare:workers';
import { addVisits, attendance, linkNumber } from './attendance.js';
import { AppError, createSheet, refreshAccess } from './google.js';
import { country, zoneFor } from '../public/countries.js';
import { today } from './clock.js';
import { checkExistingSheet, cleanPhone, newSheetDoc } from './gym.js';
import { log, logError } from './log.js';
import { cleanSerial, cleanZone, machineOf, wallClock } from './machine.js';
import { accessOf } from './plans.js';
import { checkEndpoint, newPushKeys, sendPush } from './push.js';
import { nice } from './report.js';
import { open } from './crypto.js';
import { getAccount, saveError, updateGoogle, updateProfile } from './supabase.js';
import { newTrainerDoc, openAnySheet } from './trainer.js';
import { sendReminder, testNumbers } from './whatsapp.js';

const ACTIONS = ['saveClient', 'markPaid', 'renewClient', 'deleteClient', 'markReminded', 'saveSettings', 'savePlans',
  'saveSession', 'saveProgress', 'deleteProgress']; // the last three are for trainers only
const ACCOUNT_MS = 60_000, TABS_MS = 600_000, KEEP_IDS = 300, MAX_PHONES = 10, MAX_MACHINES = 5;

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
  async forget() {
    for (const m of await this.machines()) await machineOf(this.env, m.serial).machineFree(m.uid);
    this.known = this.key = this.tabs = null;
    await this.ctx.storage.deleteAll();
  }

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
    if (s.reportHour !== account.google.report_hour || s.zone !== account.google.zone) await this.saveGoogle(account, { report_hour: s.reportHour, zone: s.zone });
    const want = { gym: ['gym_name', s.gym], name: ['name', s.owner === 'Owner' ? '' : s.owner], whatsapp: ['whatsapp', s.ownerPhone],
      kind: ['kind', s.type], country: ['country', s.country] };
    const stale = Object.keys(want).filter((k) => want[k][1] && want[k][1] !== account[k]);
    if (!stale.length) return;
    // Already safe in the sheet. If this copy fails, the next visit tries again.
    try {
      await updateProfile(this.env, account.id, Object.fromEntries(stale.map((k) => want[k])));
      for (const k of stale) account[k] = want[k][1];
    } catch (err) { logError('profile_copy_failed', err); }
  }

  /** Makes the owner's sheet. `replace` is only for a sheet that was deleted. */
  async setup(account, { gym, whatsapp, type, country: id, zone, replace }) {
    gym = String(gym || '').trim().slice(0, 80);
    const place = country(id), phone = cleanPhone(whatsapp, place.cc);
    zone = zoneFor(place.id, zone);
    if (!gym) throw new AppError(type === 'trainer' ? 'Please enter your name.' : 'Please enter your gym name.');
    if (phone.length < 10 || phone.length > 15) throw new AppError(place.cc === '91' ? 'Please enter a 10-digit WhatsApp number.' : 'Please enter a valid WhatsApp number.');
    if (account.google.spreadsheet_id) {
      if (!replace) return null; // a second tap must not make a second sheet
      const gone = await this.sheet(account).then(() => false, (e) => { if (e.code === 'sheet_missing') return true; throw e; });
      if (!gone) return null;
    }
    const made = await createSheet(await this.token(account), (type === 'trainer' ? newTrainerDoc : newSheetDoc)({ gym, owner: account.name, whatsapp: phone, email: account.email, place, zone }));
    await this.saveGoogle(account, { spreadsheet_id: made.spreadsheetId, report_hour: 7, zone, last_report_date: today(Date.now(), zone) });
    await updateProfile(this.env, account.id, { gym_name: gym, whatsapp: phone, kind: type, country: place.id });
    return null;
  }

  async useSheet(account, id) {
    if (!/^[\w-]{20,}$/.test(String(id))) throw new AppError('Please pick a Google Sheet.');
    const token = await this.token(account);
    await checkExistingSheet(token, id);
    const { settings } = await openAnySheet(token, id, account.email);
    await this.saveGoogle(account, { spreadsheet_id: id, report_hour: settings.reportHour, zone: settings.zone, last_report_date: today(Date.now(), settings.zone) });
    await updateProfile(this.env, account.id, { gym_name: settings.gym, whatsapp: settings.ownerPhone, kind: settings.type, country: settings.country });
    return null;
  }

  /** Short-lived key for Google's own file picker. It only reaches files this app made or was given. */
  async pickerToken(account) { return this.token(account); }

  /* ---------------- check-ins from the gym's machine ---------------- */
  async machines() { return await this.ctx.storage.get('machines') || []; }
  /** From the machine, through the same queue as the owner's own saves. */
  async arrive(account, serial, marks) {
    const m = (await this.machines()).find((x) => x.serial === serial);
    if (!m) throw new AppError('This machine was disconnected.');
    const sheet = await this.sheet(account), count = await addVisits(sheet, marks, m.name);
    if (this.tabs) this.tabs.info = sheet.info;
    return count;
  }
  /** From the app. 'status' never opens the sheet, so the app can ask for it every few seconds while a machine is being set up. */
  async attendance(account, job, { serial, name, zone, number, member } = {}) {
    if (!account.google.spreadsheet_id) throw new AppError('Set up your Google Sheet first.', 'setup');
    let list = await this.machines();
    serial = cleanSerial(serial);
    if (job === 'add') {
      if (!serial) throw new AppError('Please check the serial number. It has only letters and numbers, without spaces.');
      if (!list.some((m) => m.serial === serial)) {
        if (list.length >= MAX_MACHINES) throw new AppError(`You can connect up to ${MAX_MACHINES} machines.`);
        zone = cleanZone(zone);
        if (!await machineOf(this.env, serial).machineClaim({ uid: account.id, zone, since: wallClock(zone).slice(0, 10) })) throw new AppError('This machine is already connected to another GymOS account. Check the serial number. If it is right, contact us.');
        list = [...list, { serial, uid: account.id, zone, name: String(name || '').trim().slice(0, 40) || 'Machine ' + (list.length + 1) }];
        await this.ctx.storage.put('machines', list);
      }
    } else if (job === 'remove') {
      if (list.some((m) => m.serial === serial)) {
        await machineOf(this.env, serial).machineFree(account.id);
        list = list.filter((m) => m.serial !== serial);
        await this.ctx.storage.put('machines', list);
      }
    } else if (job === 'link') {
      const sheet = await this.sheet(account);
      await linkNumber(sheet, number, member);
      if (this.tabs) this.tabs.info = sheet.info;
    } else if (job !== 'list' && job !== 'status') throw new AppError('Unknown action');
    const machines = await Promise.all(list.map(async (m) => {
      const s = await machineOf(this.env, m.serial).machineStatus(account.id) || {};
      return { serial: m.serial, name: m.name, seen: s.seen || 0, touched: s.touched || 0, odd: s.odd || '' };
    }));
    const day = wallClock(list.length ? list[0].zone : cleanZone()).slice(0, 10);
    if (job === 'status' || !list.length) return { machines, today: day };
    const sheet = await this.sheet(account), data = await attendance(sheet, day);
    if (this.tabs) this.tabs.info = sheet.info;
    return { machines, today: day, ...data };
  }

  /* ---------------- only in an object named after a machine ---------------- */
  machine = null; // { uid, zone, since, seen, touched, odd }
  async whose() { return this.machine || (this.machine = await this.ctx.storage.get('machine') || null); }
  async machineSave(patch) { this.machine = { ...this.machine, ...patch }; await this.ctx.storage.put('machine', this.machine); }
  /** False when it belongs to somebody else. */
  async machineClaim({ uid, zone, since }) {
    const m = await this.whose();
    if (m && m.uid !== uid) return false;
    this.machine = null;
    await this.machineSave({ uid, zone, since, seen: 0, touched: 0, odd: '' });
    return true;
  }
  async machineFree(uid) {
    const m = await this.whose();
    if (!m || m.uid !== uid) return;
    this.machine = null;
    await this.ctx.storage.deleteAll();
  }
  /** The machine called. Null when nobody added it. */
  async machineSeen() {
    const m = await this.whose();
    if (m && Date.now() - m.seen > 50_000) await this.machineSave({ seen: Date.now() });
    return this.machine;
  }
  async machineTouched() { if (await this.whose()) await this.machineSave({ touched: Date.now(), odd: '' }); }
  /** The last check-in had a date from before the machine was added, or one still to come: its past, or a clock that is wrong. */
  async machineOdd(odd) { const m = await this.whose(); if (m && m.odd !== odd) await this.machineSave({ odd }); }
  async machineStatus(uid) { const m = await this.whose(); return m && m.uid === uid ? m : null; }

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
  async morning(account, appUrl, day) {
    const push = await this.ctx.storage.get('push');
    const alerts = push && push.phones.length, numbers = testNumbers(this.env);
    if (alerts || numbers.length) {
      const sheet = await this.sheet(account);
      const data = sheet.data(), due = sheet.due(), worthAlert = sheet.alertToday();
      await this.saveGoogle(account, { last_report_date: day });
      if (numbers.length && data.settings.type === 'gym') await this.autoRemind(sheet, due, numbers);
      if (alerts && worthAlert) await this.alertPhones(appUrl);
    } else await this.saveGoogle(account, { last_report_date: day });
    return null;
  }
}
