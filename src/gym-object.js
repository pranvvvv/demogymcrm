/**
 * One Gym object per owner. It runs that owner's actions one at a time (as the Apps Script lock did),
 * so two phones saving together cannot overwrite each other. It keeps a short-lived Google
 * access key in memory only and stores no member data.
 */
import { DurableObject } from 'cloudflare:workers';
import { AppError, createSheet, refreshAccess } from './google.js';
import { GymSheet, checkExistingSheet, cleanPhone, newSheetDoc, today } from './gym.js';
import { accessOf } from './plans.js';
import { reportEmail, sendEmail } from './report.js';
import { open } from './crypto.js';
import { getAccount, updateGoogle, updateProfile } from './supabase.js';

const ACTIONS = ['saveClient', 'markPaid', 'renewClient', 'deleteClient', 'markReminded'];

export class Gym extends DurableObject {
  queue = Promise.resolve();
  key = null; // { sealed, token, until }
  lastEmail = 0;

  /** Every call waits its turn and answers { ok, data } or { ok, error, code }. */
  run(userId, job, args = []) {
    const turn = this.queue.then(async () => {
      try {
        const account = await getAccount(this.env, userId);
        if (!account) throw new AppError('Please sign in again.', 'signed_out');
        if (!accessOf(account.sub).ok) throw new AppError('Your plan has ended.', 'plan_needed');
        return { ok: true, data: await this[job](account, ...args) };
      } catch (err) {
        if (!(err instanceof AppError)) console.error(job, err && err.stack || err);
        return { ok: false, error: err instanceof AppError ? err.message : 'Something went wrong. Please try again.', code: err.code };
      }
    });
    this.queue = turn;
    return turn;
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
    if (!account.google.spreadsheet_id) throw new AppError('Set up your Google Sheet first.', 'setup');
    return new GymSheet(await this.token(account), account.google.spreadsheet_id, account.email).load();
  }

  async action(account, name, args) {
    if (name !== 'getData' && !ACTIONS.includes(name)) throw new AppError('Unknown action');
    const sheet = await this.sheet(account);
    if (sheet.settings.reportHour !== account.google.report_hour) await updateGoogle(this.env, account.id, { report_hour: sheet.settings.reportHour });
    return name === 'getData' ? sheet.data() : sheet[name](...args);
  }

  /** Makes the owner's sheet. `replace` is only for a sheet that was deleted. */
  async setup(account, { gym, whatsapp, replace }) {
    gym = String(gym || '').trim().slice(0, 80);
    const phone = cleanPhone(whatsapp, '91');
    if (!gym) throw new AppError('Please enter your gym name.');
    if (phone.length < 10 || phone.length > 15) throw new AppError('Please enter a 10-digit WhatsApp number.');
    if (account.google.spreadsheet_id) {
      if (!replace) return null; // a second tap must not make a second sheet
      const gone = await this.sheet(account).then(() => false, (e) => { if (e.code === 'sheet_missing') return true; throw e; });
      if (!gone) return null;
    }
    const made = await createSheet(await this.token(account), newSheetDoc({ gym, owner: account.name, whatsapp: phone, email: account.email }));
    await updateGoogle(this.env, account.id, { spreadsheet_id: made.spreadsheetId, report_hour: 7, last_report_date: today() });
    await updateProfile(this.env, account.id, { gym_name: gym, whatsapp: phone });
    return null;
  }

  async useSheet(account, id) {
    if (!/^[\w-]{20,}$/.test(String(id))) throw new AppError('Please pick a Google Sheet.');
    const token = await this.token(account);
    await checkExistingSheet(token, id);
    const { settings } = await new GymSheet(token, id, account.email).load();
    await updateGoogle(this.env, account.id, { spreadsheet_id: id, report_hour: settings.reportHour, last_report_date: today() });
    await updateProfile(this.env, account.id, { gym_name: settings.gym, whatsapp: settings.ownerPhone });
    return null;
  }

  /** Short-lived key for Google's own file picker. It only reaches files this app made or was given. */
  async pickerToken(account) { return this.token(account); }

  async report(account, appUrl, manual) {
    if (manual && Date.now() - this.lastEmail < 6e4) throw new AppError('Report already sent. Try again in a minute.');
    const sheet = await this.sheet(account);
    const to = sheet.settings.ownerEmail;
    await sendEmail(this.env, to, reportEmail(sheet.data(), accessOf(account.sub), appUrl));
    this.lastEmail = Date.now();
    if (!manual) await updateGoogle(this.env, account.id, { last_report_date: today() });
    return 'Report sent to ' + to;
  }
}
