/**
 * The gym app's data actions, moved from Code.gs so they work on any owner's Google Sheet.
 * Same tabs, same columns, same rules. Dates are 'YYYY-MM-DD' in the app and real dates in the sheet.
 */
import { AppError, appendRow, deleteRow, readRanges, sheetInfo, writeRange } from './google.js';

export const HEADERS = ['ID', 'Name', 'Phone', 'Plan', 'Months', 'Amount', 'Start Date', 'Valid Till',
  'Payment', 'Paid On', 'Notes', 'Created At', 'Last Reminder'];
const SETTING_KEYS = {
  'Gym name': 'gym', 'Owner name': 'owner', 'Owner WhatsApp (with country code)': 'ownerPhone',
  'Owner email (daily report)': 'ownerEmail', 'Country code': 'cc', 'Currency symbol': 'cur',
  'Remind days before expiry': 'remindDays', 'Daily report hour (0-23)': 'reportHour',
};
const DEFAULT_PLANS = [['Monthly', 1, 1000], ['Quarterly', 3, 2700], ['Half-yearly', 6, 5000], ['Yearly', 12, 9000]];

/* ---------------- dates (India time, like the current app) ---------------- */
const IST = 5.5 * 36e5;
const EPOCH = Date.UTC(1899, 11, 30); // day 0 in Google Sheets
const pad = (n) => String(n).padStart(2, '0');

export const today = (now = Date.now()) => new Date(now + IST).toISOString().slice(0, 10);
export const hourNow = (now = Date.now()) => new Date(now + IST).getUTCHours();
const nowSerial = () => (Date.now() + IST - EPOCH) / 864e5;

function parts(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}
const ymd = (d) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
export const toSerial = (s) => (parts(s).getTime() - EPOCH) / 864e5;
/** Reads a sheet cell as a date: a real date, or text someone typed as 2026-12-25. */
export function fromCell(v) {
  if (typeof v === 'number') return v > 0 ? ymd(new Date(EPOCH + Math.floor(v) * 864e5)) : '';
  const s = String(v || '').trim();
  if (parts(s)) return s;
  const t = s ? Date.parse(s + ' UTC') : NaN;
  return isNaN(t) ? '' : ymd(new Date(t));
}
export function addDays(s, n) { return ymd(new Date(parts(s).getTime() + n * 864e5)); }
/** Valid till = start + N months - 1 day (16 Dec + 1 month = 15 Jan). */
export function addMonths(s, n) {
  const d = parts(s);
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(n || 1), d.getUTCDate()));
  if (r.getUTCDate() !== d.getUTCDate()) r.setUTCDate(0);
  else r.setUTCDate(r.getUTCDate() - 1);
  return ymd(r);
}
export function cleanPhone(p, cc) {
  let d = String(p || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 && cc) d = String(cc) + d;
  return d;
}

/* ---------------- new sheet ---------------- */
const cell = (v, extra) => ({ userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: String(v) }, ...extra });
const rowOf = (values, extra) => ({ values: values.map((v) => cell(v, extra)) });
const BOLD = { userEnteredFormat: { textFormat: { bold: true } } };
const ROWS = 1000;

/** A ready-made spreadsheet with the same three tabs and look as the original. */
export function newSheetDoc({ gym, owner, whatsapp, email }) {
  const white = { red: 1, green: 1, blue: 1 };
  const head = { userEnteredFormat: { backgroundColor: { red: 1, green: 0.353, blue: 0.212 }, textFormat: { bold: true, foregroundColor: white } } };
  const text = { numberFormat: { type: 'TEXT' } };
  const date = { numberFormat: { type: 'DATE', pattern: 'dd mmm yyyy' } };
  const formats = { 2: text, 6: date, 7: date, 9: date, 11: date, 12: date };
  const blankRow = { values: HEADERS.map((_, i) => (formats[i] ? { userEnteredFormat: formats[i] } : {})) };
  const settings = [['Gym name', gym], ['Owner name', owner || 'Owner'], ['Owner WhatsApp (with country code)', whatsapp],
    ['Owner email (daily report)', email], ['Country code', '91'], ['Currency symbol', '₹'],
    ['Remind days before expiry', '3'], ['Daily report hour (0-23)', '7']];
  const tab = (sheetId, title, columnCount, rowData, widths) => ({
    properties: { sheetId, title, gridProperties: { rowCount: ROWS, columnCount, frozenRowCount: 1 } },
    data: [{ startRow: 0, startColumn: 0, rowData, columnMetadata: widths.map((pixelSize) => ({ pixelSize })) }],
  });
  return {
    properties: { title: gym + ' · GymOS', timeZone: 'Asia/Kolkata', locale: 'en_GB' },
    sheets: [
      tab(1, 'Clients', HEADERS.length, [rowOf(HEADERS, head), ...Array(ROWS - 1).fill(blankRow)], [110, 180, 130]),
      tab(2, 'Settings', 2, [rowOf(['Setting', 'Value'], BOLD), ...settings.map((r) => rowOf(r))], [280, 260]),
      tab(3, 'Plans', 3, [rowOf(['Plan name', 'Months', 'Price'], BOLD), ...DEFAULT_PLANS.map((r) => rowOf(r))], [160, 90, 90]),
    ],
  };
}

/** An owner's own sheet must already have the Clients tab in our column order. */
export async function checkExistingSheet(token, id) {
  const info = await sheetInfo(token, id);
  const tabs = info.sheets.map((s) => s.properties.title);
  if (!tabs.includes('Clients')) throw new AppError('That sheet has no "Clients" tab. Pick a GymOS sheet or create a new one.');
  const [head] = await readRanges(token, id, ['Clients!A1:M1']);
  const cols = (head[0] || []).map((h) => String(h).trim().toLowerCase());
  if (HEADERS.some((h, i) => cols[i] !== h.toLowerCase())) throw new AppError('The columns in that sheet do not match GymOS. Create a new sheet instead.');
}

/* ---------------- one gym ---------------- */
export function readSettings(rows, fallbackEmail) {
  const s = { gym: 'My Gym', owner: 'Owner', ownerPhone: '', ownerEmail: '', cc: '91', cur: '₹', remindDays: 3, reportHour: 7 };
  for (const r of rows) {
    const k = SETTING_KEYS[String(r[0] ?? '').trim()];
    if (k && String(r[1] ?? '').trim() !== '') s[k] = String(r[1]).trim();
  }
  s.ownerEmail = s.ownerEmail || fallbackEmail || '';
  s.cc = s.cc.replace(/\D/g, '');
  s.ownerPhone = s.ownerPhone.replace(/\D/g, '');
  if (s.ownerPhone.length < 10) s.ownerPhone = '';
  s.remindDays = Number(s.remindDays) || 3;
  const h = Math.floor(Number(s.reportHour));
  s.reportHour = h >= 0 && h <= 23 ? h : 7;
  return s;
}
function readPlans(rows) {
  const plans = rows.filter((r) => String(r[0] ?? '').trim())
    .map((r) => ({ name: String(r[0]).trim(), months: Number(r[1]) || 1, price: Number(r[2]) || 0 }));
  return plans.length ? plans : DEFAULT_PLANS.map(([name, months, price]) => ({ name, months, price }));
}
const str = (v) => String(v ?? '');
function readClient(r) {
  return {
    id: str(r[0]), name: str(r[1]), phone: str(r[2]).replace(/\D/g, ''), plan: str(r[3]),
    months: Number(r[4]) || 0, amount: Number(r[5]) || 0, start: fromCell(r[6]), expiry: fromCell(r[7]),
    payment: str(r[8]) || 'Pending', paidOn: fromCell(r[9]), notes: str(r[10]), created: fromCell(r[11]), reminded: fromCell(r[12]),
  };
}

export class GymSheet {
  /** `info` is the tab list from an earlier visit. It rarely changes, so remembering it saves a trip to Google. */
  constructor(token, id, email, info) { this.t = token; this.id = id; this.email = email; this.info = info; }

  async load() {
    // The whole Settings/Plans tabs may be missing in an owner's own sheet, so check the tab list first.
    this.info = this.info || await sheetInfo(this.t, this.id);
    const tabs = this.info.sheets.map((s) => s.properties.title);
    if (!tabs.includes('Clients')) throw new AppError('The "Clients" tab is missing from your Google Sheet.', 'sheet_missing');
    const extra = ['Settings', 'Plans'].filter((t) => tabs.includes(t));
    const [clients, ...rest] = await readRanges(this.t, this.id, ['Clients!A2:M', ...extra.map((t) => t + '!A2:C')]);
    const get = (t) => (extra.includes(t) ? rest[extra.indexOf(t)] : []);
    this.rows = clients;
    this.settings = readSettings(get('Settings'), this.email);
    this.plans = readPlans(get('Plans'));
    return this;
  }
  data() {
    const s = this.settings;
    return {
      settings: { gym: s.gym, owner: s.owner, ownerPhone: s.ownerPhone, cc: s.cc, cur: s.cur, remindDays: s.remindDays, reportHour: s.reportHour, hasEmail: !!s.ownerEmail, live: true },
      plans: this.plans, clients: this.clients(), today: today(),
    };
  }
  clients() { return this.rows.map(readClient).filter((c) => c.id && c.name); }
  plan(name) { return this.plans.find((p) => p.name === name) || this.plans[0]; }
  row(id) {
    const i = id ? this.rows.findIndex((r) => str(r[0]) === String(id)) : -1;
    if (i < 0) throw new AppError('Client not found. Refresh and try again.');
    return i + 2;
  }
  /** Saves to the sheet, then makes the same change to the copy in hand, so the answer needs no second read. */
  async write(row, from, to, values) {
    await writeRange(this.t, this.id, `Clients!${from}${row}:${to}${row}`, [values]);
    values.forEach((v, i) => { this.rows[row - 2][from.charCodeAt(0) - 65 + i] = v; });
  }

  async saveClient(f) {
    f = f || {};
    const name = str(f.name).trim();
    const phone = cleanPhone(f.phone, this.settings.cc);
    if (!name) throw new AppError('Please enter the client name.');
    if (phone.length < 10) throw new AppError('Please enter a valid phone number.');
    const plan = this.plan(f.plan);
    const start = parts(f.start) ? f.start : today();
    const amount = f.amount === '' || f.amount == null ? plan.price : Number(f.amount) || 0;
    const paid = f.payment === 'Paid';
    const body = [name, phone, plan.name, plan.months, amount, toSerial(start), toSerial(addMonths(start, plan.months)), paid ? 'Paid' : 'Pending'];
    if (f.id) {
      const row = this.row(f.id);
      const paidOn = paid ? this.rows[row - 2][9] || nowSerial() : '';
      await this.write(row, 'B', 'K', [...body, paidOn, str(f.notes)]);
    } else {
      const used = new Set(this.rows.map((r) => str(r[0])));
      // The app shows a new member before the save finishes, so it picks the ID. Anything odd or taken is replaced.
      let id = /^M\d{6}-\d{4,8}$/.test(f.newId) ? f.newId : '';
      const twin = id && this.clients().find((c) => c.id === id);
      if (twin && twin.name === name && twin.phone === phone) return this.data(); // already saved, only the answer was lost
      if (!id || used.has(id)) do id = 'M' + today().slice(2).replace(/-/g, '') + '-' + Math.floor(1000 + Math.random() * 9000); while (used.has(id));
      const made = [id, ...body, paid ? nowSerial() : '', str(f.notes), nowSerial(), ''];
      await appendRow(this.t, this.id, 'Clients!A1:M1', made);
      this.rows.push(made);
    }
    return this.data();
  }
  async markPaid(id) { await this.write(this.row(id), 'I', 'J', ['Paid', nowSerial()]); return this.data(); }
  /** The new period starts the day after the old one ends, or today if it already ended. */
  async renewClient(id, planName, startStr, payment) {
    const row = this.row(id);
    const c = readClient(this.rows[row - 2]);
    const plan = this.plan(planName || c.plan);
    const next = c.expiry ? addDays(c.expiry, 1) : '';
    const start = parts(startStr) ? startStr : next > today() ? next : today();
    const paid = payment === 'Paid';
    const note = (c.notes ? c.notes + ' | ' : '') + 'Renewed ' + today() + ' (' + plan.name + ')';
    await this.write(row, 'D', 'K', [plan.name, plan.months, plan.price, toSerial(start), toSerial(addMonths(start, plan.months)),
      paid ? 'Paid' : 'Pending', paid ? nowSerial() : '', note]);
    return this.data();
  }
  async deleteClient(id) {
    const row = this.row(id);
    // Look the tab up again: deleting by a remembered number could hit the wrong tab if the owner rebuilt it.
    this.info = await sheetInfo(this.t, this.id);
    const tab = this.info.sheets.find((s) => s.properties.title === 'Clients');
    if (!tab) throw new AppError('The "Clients" tab is missing from your Google Sheet.', 'sheet_missing');
    await deleteRow(this.t, this.id, tab.properties.sheetId, row);
    this.rows.splice(row - 2, 1);
    return this.data();
  }
  async markReminded(id) { await this.write(this.row(id), 'M', 'M', [nowSerial()]); return this.data(); }
}

/* ---------------- mornings ---------------- */
/** Plans that end within the reminder days and were not reminded since that window opened. */
export function needReminder({ clients, today: t, settings }) {
  return clients.filter((c) => c.expiry && c.expiry >= t && t >= addDays(c.expiry, -settings.remindDays) &&
    !(c.reminded && c.reminded >= addDays(c.expiry, -settings.remindDays)));
}
export function reportCounts(data) {
  const t = parts(data.today).getTime();
  const days = (c) => (parts(c.expiry) ? Math.round((parts(c.expiry).getTime() - t) / 864e5) : -9999);
  const pending = data.clients.filter((c) => c.payment !== 'Paid');
  return {
    active: data.clients.filter((c) => days(c) >= 0).length,
    soon: data.clients.filter((c) => days(c) >= 0 && days(c) <= data.settings.remindDays).length,
    expired: data.clients.filter((c) => days(c) < 0).length,
    pending: pending.length,
    due: pending.reduce((a, c) => a + c.amount, 0),
  };
}
