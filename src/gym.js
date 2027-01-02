/**
 * The gym app's data actions, moved from Code.gs so they work on any owner's Google Sheet.
 * Same tabs, same columns, same rules. Dates are 'YYYY-MM-DD' in the app and real dates in the sheet.
 */
import { country, countryOfSheet, fullPhone, zoneFor } from '../public/countries.js';
import { cleanDays } from '../public/trainer-rules.js';
import { memberChange, rollingDue, rolled, samePeriod } from '../public/member-rules.js';
import { HOME_ZONE, cleanZone, today, wallClock } from './clock.js';
import { AppError, appendRow, batchUpdate, deleteRow, readRanges, sheetInfo, writeRange } from './google.js';

export const HEADERS = ['ID', 'Name', 'Phone', 'Plan', 'Months', 'Amount', 'Start Date', 'Valid Till',
  'Payment', 'Paid On', 'Notes', 'Created At', 'Last Reminder'];
const SETTING_KEYS = {
  'Gym name': 'gym', 'Owner name': 'owner', 'Owner WhatsApp (with country code)': 'ownerPhone',
  'Owner email (daily report)': 'ownerEmail', 'Country code': 'cc', 'Currency symbol': 'cur',
  'Remind days before expiry': 'remindDays', 'Daily report hour (0-23)': 'reportHour', 'Time zone': 'zone',
  'Send reminders by': 'sendBy', 'Payment link': 'payLink', 'Weight unit': 'unit',
  // Pages for members, see guest.js. All of them are off until the owner turns them on.
  'Member pages': 'pages', 'Joining form': 'joinForm', 'QR check-in': 'qrIn', 'Waiver text': 'waiver',
  'Clients can book': 'selfBook', 'Booking days': 'bookDays', 'Booking hours': 'bookHours', 'Session minutes': 'bookMins', 'Email reminders by themselves': 'autoEmail',
  // Only in a trainer's sheet, see trainer.js. A sheet without a business type belongs to a gym.
  'Business name': 'gym', 'Business type': 'type', 'Remind when sessions left': 'lowSessions', 'Cancel notice (hours)': 'cancelHours',
};
/** Settings that are simply on or off. Anything but Yes in the sheet is off. */
const SWITCHES = ['pages', 'joinForm', 'qrIn', 'selfBook', 'autoEmail'];
export const SEND_BY = ['WhatsApp', 'Text', 'Email'];
const DEFAULT_PLANS = [['Monthly', 1, 1000], ['Quarterly', 3, 2700], ['Half-yearly', 6, 5000], ['Yearly', 12, 9000]];

/* ---------------- dates ---------------- */
const EPOCH = Date.UTC(1899, 11, 30); // day 0 in Google Sheets
const pad = (n) => String(n).padStart(2, '0');

export { hourNow, today } from './clock.js';
export const nowSerial = (zone = HOME_ZONE) => (Date.parse(wallClock(zone).replace(' ', 'T') + 'Z') - EPOCH) / 864e5;

export function parts(s) {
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
export const cleanPhone = fullPhone;

/* ---------------- new sheet ---------------- */
const cell = (v, extra) => ({ userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: String(v) }, ...extra });
export const rowOf = (values, extra) => ({ values: values.map((v) => cell(v, extra)) });
/** Writes values and leaves the look of the cells alone. An empty value clears the cell. Text can never run as a formula. */
export const cells = (sheetId, row, columnIndex, values) => ({ updateCells: {
  start: { sheetId, rowIndex: row - 1, columnIndex }, fields: 'userEnteredValue',
  rows: values.map((r) => ({ values: r.map((v) => (v === '' ? {} : cell(v))) })),
} });
export const BOLD = { userEnteredFormat: { textFormat: { bold: true } } };
const ROWS = 1000;
const white = { red: 1, green: 1, blue: 1 };
export const HEAD = { userEnteredFormat: { backgroundColor: { red: 1, green: 0.353, blue: 0.212 }, textFormat: { bold: true, foregroundColor: white } } };
export const TEXT = { numberFormat: { type: 'TEXT' } }, DATE = { numberFormat: { type: 'DATE', pattern: 'dd mmm yyyy' } };
export const tabDoc = (sheetId, title, columnCount, rowData, widths) => ({
  properties: { sheetId, title, gridProperties: { rowCount: ROWS, columnCount, frozenRowCount: 1 } },
  data: [{ startRow: 0, startColumn: 0, rowData, columnMetadata: widths.map((pixelSize) => ({ pixelSize })) }],
});
/** The Clients tab: heading, then empty rows that already show phone numbers and dates correctly. */
export function clientsTab(headers, formats) {
  const blankRow = { values: headers.map((_, i) => (formats[i] ? { userEnteredFormat: formats[i] } : {})) };
  return tabDoc(1, 'Clients', headers.length, [rowOf(headers, HEAD), ...Array(ROWS - 1).fill(blankRow)], [110, 180, 130]);
}
export const CLIENT_FORMATS = { 2: TEXT, 6: DATE, 7: DATE, 9: DATE, 11: DATE, 12: DATE };

/** Starting prices that make sense in the owner's own currency. */
export const localPrices = (plans, place) => plans.map(([name, months, price, ...more]) => [name, months, Math.round(price / place.cut), ...more]);

/** A ready-made spreadsheet with the same three tabs and look as the original. */
export function newSheetDoc({ gym, owner, whatsapp, email, place = country(), zone = zoneFor(place.id) }) {
  const settings = [['Gym name', gym], ['Owner name', owner || 'Owner'], ['Owner WhatsApp (with country code)', whatsapp],
    ['Owner email (daily report)', email], ['Country code', place.cc], ['Currency symbol', place.cur],
    ['Remind days before expiry', '3'], ['Daily report hour (0-23)', '7'], ['Time zone', zone]];
  return {
    properties: { title: gym + ' · GymOS', timeZone: zone, locale: place.id === 'US' ? 'en_US' : 'en_GB' },
    sheets: [
      clientsTab(HEADERS, CLIENT_FORMATS),
      tabDoc(2, 'Settings', 2, [rowOf(['Setting', 'Value'], BOLD), ...settings.map((r) => rowOf(r))], [280, 260]),
      tabDoc(3, 'Plans', 3, [rowOf(['Plan name', 'Months', 'Price'], BOLD), ...localPrices(DEFAULT_PLANS, place).map((r) => rowOf(r))], [160, 90, 90]),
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
/** A web address people can pay at. {amount} in it becomes the amount. */
const isLink = (v) => { try { return /^https:\/\/[^\s<>"']+$/.test(v) && !!new URL(v.replace('{amount}', '1')).hostname.includes('.'); } catch { return false; } };
/** '07:00 to 20:00', however it was typed. Empty when it makes no sense. */
function readHours(v) {
  const m = String(v || '').match(/^\s*(\d{1,2}):(\d{2})\D+(\d{1,2}):(\d{2})\s*$/);
  if (!m || +m[1] > 23 || +m[3] > 24 || +m[2] > 59 || +m[4] > 59) return '';
  const from = pad(+m[1]) + ':' + m[2], to = pad(+m[3]) + ':' + m[4];
  return from < to ? from + ' to ' + to : '';
}
export function readSettings(rows, fallbackEmail) {
  const s = { gym: 'My Gym', owner: 'Owner', ownerPhone: '', ownerEmail: '', cc: '91', cur: '₹', remindDays: 3, reportHour: 7, type: 'gym', lowSessions: 2, cancelHours: 12,
    zone: '', sendBy: '', payLink: '', unit: '', waiver: '', bookDays: '', bookHours: '', bookMins: 60, ...Object.fromEntries(SWITCHES.map((k) => [k, ''])) };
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
  s.type = s.type.toLowerCase() === 'trainer' ? 'trainer' : 'gym';
  s.lowSessions = whole(s.lowSessions, 1, 20) ?? 2;
  s.cancelHours = whole(s.cancelHours, 0, 72) ?? 12;
  const place = countryOfSheet(s);
  s.country = place ? place.id : '';
  // A sheet from before this setting has none, and then the country decides.
  s.zone = cleanZone(s.zone || zoneFor(s.country));
  s.sendBy = SEND_BY.find((v) => v.toLowerCase() === s.sendBy.toLowerCase()) || (s.country === 'US' ? 'Text' : 'WhatsApp');
  s.unit = /^(lb|lbs|pounds?)$/i.test(s.unit) ? 'lb' : /^kg/i.test(s.unit) || s.country !== 'US' ? 'kg' : 'lb';
  if (!isLink(s.payLink)) s.payLink = '';
  for (const k of SWITCHES) s[k] = /^(yes|on|true)$/i.test(s[k]) ? 'Yes' : '';
  s.bookDays = cleanDays(s.bookDays).join(', ') || 'Mon, Tue, Wed, Thu, Fri';
  s.bookHours = readHours(s.bookHours) || '07:00 to 20:00';
  s.bookMins = whole(s.bookMins, 15, 240) ?? 60;
  return s;
}
function readPlans(rows) {
  const plans = rows.filter((r) => String(r[0] ?? '').trim())
    .map((r) => ({ name: String(r[0]).trim(), months: Number(r[1]) || 1, price: Number(r[2]) || 0 }));
  return plans.length ? plans : DEFAULT_PLANS.map(([name, months, price]) => ({ name, months, price }));
}
export const str = (v) => String(v ?? '');
export function readClient(r) {
  return {
    id: str(r[0]), name: str(r[1]), phone: str(r[2]).replace(/\D/g, ''), plan: str(r[3]),
    months: Number(r[4]) || 0, amount: Number(r[5]) || 0, start: fromCell(r[6]), expiry: fromCell(r[7]),
    payment: str(r[8]) || 'Pending', paidOn: fromCell(r[9]), notes: str(r[10]), created: fromCell(r[11]), reminded: fromCell(r[12]),
  };
}

/* ---------------- owner's settings and plans ---------------- */
export const whole = (v, min, max) => { const n = Number(v); return String(v).trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null; };
/** What the app may change, and the rule for each. Returns the value to put in the sheet. */
export const RULES = {
  gym: (v) => need(str(v).trim().slice(0, 80), 'Please enter your gym name.'),
  owner: (v) => need(str(v).trim().slice(0, 80), 'Please enter your name.'),
  ownerPhone: (v, s) => { const p = cleanPhone(v, s.cc); return need(p.length >= 10 && p.length <= 15 && p, 'Please enter a valid WhatsApp number.'); },
  ownerEmail: (v) => { const m = str(v).trim(); return need(m.length <= 200 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(m) && m, 'Please enter a valid email address.'); },
  remindDays: (v) => need(whole(v, 1, 30), 'Reminder days must be from 1 to 30.'),
  reportHour: (v) => { const h = whole(v, 0, 23); if (h === null) throw new AppError('Please pick an hour.'); return h; },
  zone: (v) => need(/^[A-Za-z]+(\/[\w+-]+)+$/.test(str(v)) && cleanZone(v) !== (v === HOME_ZONE || v === 'Asia/Calcutta' ? '' : HOME_ZONE) && cleanZone(v), 'Please pick a time zone.'),
  sendBy: (v) => need(SEND_BY.includes(v) && v, 'Please pick how to send.'),
  payLink: (v) => { const u = str(v).trim(); if (u && (u.length > 500 || !isLink(u))) throw new AppError('Please paste a full web address that starts with https://'); return u; },
  unit: (v) => need(['kg', 'lb'].includes(v) && v, 'Please pick kg or lb.'),
  waiver: (v) => str(v).trim().slice(0, 10_000),
  bookDays: (v) => need(cleanDays(v).join(', '), 'Please pick at least one day.'),
  bookHours: (v) => need(readHours(v), 'Please type the hours as 07:00 to 20:00.'),
  bookMins: (v) => need(whole(v, 15, 240), 'Minutes must be from 15 to 240.'),
  ...Object.fromEntries(SWITCHES.map((k) => [k, (v) => (v === 'Yes' ? 'Yes' : 'No')])),
};
export function need(v, message) { if (!v) throw new AppError(message); return v; }
const CHANGED = 'This was changed somewhere else meanwhile. Check the new value and try again.';
export const MAX_PLANS = 12;

export function cleanPlans(list) {
  if (!Array.isArray(list) || !list.length) throw new AppError('Keep at least one plan.');
  if (list.length > MAX_PLANS) throw new AppError(`You can have up to ${MAX_PLANS} plans.`);
  const plans = list.map((p) => {
    const name = need(str(p && p.name).trim().slice(0, 40), 'Please enter a plan name.');
    const months = need(whole(p.months, 1, 60), 'Months must be a whole number from 1 to 60.');
    const price = Number(p.price);
    if (str(p.price).trim() === '' || !(price >= 0 && price <= 1e7)) throw new AppError('Please enter a valid price.');
    return { name, months, price };
  });
  const names = plans.map((p) => p.name.toLowerCase());
  const twin = plans.find((p, i) => names.indexOf(names[i]) !== i);
  if (twin) throw new AppError(`You already have a plan called ${twin.name}.`);
  return plans;
}

/* ---------------- what the Clients tab has no column for ---------------- */
const MORE = 'MemberInfo';
export const MORE_HEAD = ['Client ID', 'Client', 'Email', 'Rolling', 'Billing From', 'Frozen From', 'Frozen Until', 'Leaving On', 'Leave Asked', 'Leave Confirmed', 'Notice Sent', 'Waiver Signed', 'Auto Pay', 'Auto Pay State'];
const MORE_KEYS = [, , 'email', 'rolling', 'anchor', 'frozenFrom', 'frozenUntil', 'leaving', 'leaveAsked', 'leaveTold', 'noticed', 'waiver', 'autoRef', 'autoState'];
const MORE_DATES = [4, 5, 6, 7, 8, 9, 10, 11];
export const cleanEmail = (v) => { const m = str(v).trim(); if (m && !(m.length <= 200 && /^[^\s@<>,;"?&]+@[^\s@<>,;"?&]+\.[^\s@<>,;"?&]+$/.test(m))) throw new AppError('Please enter a valid email address.'); return m; };
/** Only what is filled in, so most members carry nothing extra. */
function readMore(r) {
  const out = {};
  MORE_KEYS.forEach((k, i) => { const v = MORE_DATES.includes(i) ? fromCell(r[i]) : k === 'rolling' ? /^yes$/i.test(str(r[i])) : str(r[i]).trim(); if (v) out[k] = v; });
  return out;
}

/** Read only when the sheet has them. Joining forms and classes are in club.js. */
const CLUB_TABS = { [MORE]: 'N', JoinRequests: 'P', Classes: 'H', ClassBookings: 'H' };
export { CLUB_TABS };

export class GymSheet {
  /** `info` is the tab list from an earlier visit. It rarely changes, so remembering it saves a trip to Google. */
  constructor(token, id, email, info) { this.t = token; this.id = id; this.email = email; this.info = info; }

  /* What a trainer's sheet does differently is changed in trainer.js. */
  lastColumn = 'M';
  otherTabs = { Settings: 'C', Plans: 'C', ...CLUB_TABS };
  rules = RULES;
  planHead = ['Plan name', 'Months', 'Price'];
  planRow(p) { return [p.name, p.months, p.price]; }
  readPlans(rows) { return readPlans(rows); }
  cleanPlans(list) { return cleanPlans(list); }
  readClient(r) { return readClient(r); }
  /** Values for the columns after M: for a new or edited client, and for a renewed one. */
  extraFor() { return []; }
  extraOnRenew() { return []; }
  /** Members to remind today, and whether this morning is worth an alert. */
  due() { return needReminder(this.data()); }
  alertToday() { return this.due().length > 0; }

  today() { return today(Date.now(), this.settings.zone); }

  async load() {
    // The whole Settings/Plans tabs may be missing in an owner's own sheet, so check the tab list first.
    this.info = this.info || await sheetInfo(this.t, this.id);
    const tabs = this.info.sheets.map((s) => s.properties.title);
    if (!tabs.includes('Clients')) throw new AppError('The "Clients" tab is missing from your Google Sheet.', 'sheet_missing');
    const extra = Object.keys(this.otherTabs).filter((t) => tabs.includes(t));
    const [clients, ...rest] = await readRanges(this.t, this.id, ['Clients!A2:' + this.lastColumn, ...extra.map((t) => t + '!A2:' + this.otherTabs[t])]);
    const get = (t) => (extra.includes(t) ? rest[extra.indexOf(t)] : []);
    this.rows = clients;
    this.moreRows = get(MORE);
    this.readClub(get);
    this.read(get);
    this.settingRows = get('Settings');
    this.planRows = get('Plans');
    this.settings = readSettings(this.settingRows, this.email);
    this.plans = this.readPlans(this.planRows);
    return this;
  }
  /** Takes any other tabs a kind of business keeps. */
  read() {}
  /** Joining forms and classes, see club.js. */
  readClub() {}
  clubData() { return {}; }
  data() {
    const s = this.settings;
    return {
      settings: { gym: s.gym, owner: s.owner, ownerPhone: s.ownerPhone, ownerEmail: s.ownerEmail, cc: s.cc, cur: s.cur, remindDays: s.remindDays, reportHour: s.reportHour, hasEmail: !!s.ownerEmail, live: true, type: s.type,
        country: s.country, zone: s.zone, sendBy: s.sendBy, payLink: s.payLink, unit: s.unit, waiver: s.waiver, bookDays: s.bookDays, bookHours: s.bookHours, bookMins: s.bookMins, ...Object.fromEntries(SWITCHES.map((k) => [k, s[k]])) },
      plans: this.plans, clients: this.clients(), today: this.today(), ...this.clubData(),
    };
  }
  clients() {
    const t = this.today(), more = new Map(this.moreRows.map((r) => [str(r[0]), r]));
    return this.rows.map((r) => this.readClient(r)).filter((c) => c.id && c.name).map((c) => (more.has(c.id) ? rolled({ ...c, ...readMore(more.get(c.id)) }, t) : c));
  }
  client(id) { const c = this.clients().find((x) => x.id === String(id)); if (!c) throw new AppError('Client not found. Refresh and try again.'); return c; }
  /** Changes what the MemberInfo tab holds for one member. Answers the requests, so they can be saved in one go with other changes. */
  async moreRequests(c, patch) {
    const i = this.moreRows.findIndex((r) => str(r[0]) === c.id), now = i < 0 ? [] : this.moreRows[i], next = MORE_HEAD.map((_, n) => now[n] ?? '');
    next[0] = c.id; next[1] = c.name;
    for (const [k, v] of Object.entries(patch)) {
      const n = MORE_KEYS.indexOf(k);
      if (n > 1) next[n] = k === 'rolling' ? (v ? 'Yes' : '') : v && MORE_DATES.includes(n) ? toSerial(v) : v || '';
    }
    if (next.every((v, n) => v === (now[n] ?? '')) || i < 0 && next.slice(2).every((v) => v === '')) return { requests: [], keep() {} };
    const requests = [], sheetId = await this.tabFor(MORE, MORE_HEAD, requests), at = i < 0 ? this.moreRows.length : i;
    const rows = [{ values: next.map((v, n) => ({ ...(v === '' ? {} : cell(v)), ...(MORE_DATES.includes(n) ? { userEnteredFormat: DATE } : {}) })) }], fields = 'userEnteredValue,userEnteredFormat.numberFormat';
    requests.push(i < 0 ? { appendCells: { sheetId, rows, fields } } : { updateCells: { start: { sheetId, rowIndex: i + 1, columnIndex: 0 }, rows, fields } });
    return { requests, keep: () => { this.moreRows[at] = next; } };
  }
  async saveMore(c, patch, more = []) {
    const m = await this.moreRequests(c, patch);
    if (m.requests.length || more.length) await batchUpdate(this.t, this.id, [...m.requests, ...more]);
    m.keep();
  }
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

  /** Writes up to the Notes column (K), and in the same go any columns that come after M. L and M are kept as they are. */
  writeWith(row, from, values, extra) {
    if (!extra.length) return this.write(row, from, 'K', values);
    const now = this.rows[row - 2];
    return this.write(row, from, this.lastColumn, [...values, now[11] ?? '', now[12] ?? '', ...extra]);
  }

  async saveClient(f) {
    f = f || {};
    const name = str(f.name).trim();
    const phone = cleanPhone(f.phone, this.settings.cc);
    if (!name) throw new AppError('Please enter the client name.');
    if (phone.length < 10) throw new AppError('Please enter a valid phone number.');
    let plan = this.plan(f.plan), now = null;
    if (f.id) {
      // Staying on the same plan keeps the months it was sold with, even if that plan has since changed or gone.
      now = this.readClient(this.rows[this.row(f.id) - 2]);
      if (now.months && now.plan === f.plan) plan = { ...plan, name: now.plan, months: now.months };
    }
    const start = parts(f.start) ? f.start : this.today();
    const amount = f.amount === '' || f.amount == null ? plan.price : Number(f.amount) || 0;
    const paid = f.payment === 'Paid';
    const was = f.id ? this.client(f.id) : null, same = samePeriod(was, start, plan.months), email = f.email === undefined ? was && was.email || '' : cleanEmail(f.email);
    const rolling = f.rolling === undefined ? !!(was && was.rolling) : f.rolling === true;
    if (rolling && plan.sessions) throw new AppError('A plan that counts sessions cannot renew by itself.');
    // A member without any of this never gets a line in that tab.
    const more = { email, rolling, anchor: rolling && same && was.anchor || '', ...(same ? {} : { frozenFrom: '', frozenUntil: '' }), ...(f.waiver && parts(f.waiver) ? { waiver: f.waiver } : {}) };
    // The periods a rolling member has not paid for are counted from what the sheet says, so an edit leaves it alone.
    const owes = same && rolling && !paid && now.start !== was.start;
    const body = [name, phone, plan.name, plan.months, amount, toSerial(owes ? now.start : start), toSerial(owes ? now.expiry : same ? was.expiry : addMonths(start, plan.months)), paid ? 'Paid' : owes ? now.payment : 'Pending'];
    const extra = this.extraFor(f, plan, start, now);
    if (f.id) {
      const row = this.row(f.id);
      const paidOn = paid ? now.start === start && this.rows[row - 2][9] || nowSerial(this.settings.zone) : owes ? this.rows[row - 2][9] ?? '' : '';
      await this.writeWith(row, 'B', [...body, paidOn, str(f.notes)], extra);
      await this.saveMore({ id: was.id, name }, more);
    } else {
      const used = new Set(this.rows.map((r) => str(r[0])));
      // The app shows a new member before the save finishes, so it picks the ID. Anything odd or taken is replaced.
      let id = /^M\d{6}-\d{4,8}$/.test(f.newId) ? f.newId : '';
      const twin = id && this.clients().find((c) => c.id === id);
      if (twin && twin.name === name && twin.phone === phone) return this.data(); // already saved, only the answer was lost
      if (!id || used.has(id)) do id = 'M' + this.today().slice(2).replace(/-/g, '') + '-' + Math.floor(1000 + Math.random() * 9000); while (used.has(id));
      const made = [id, ...body, paid ? nowSerial(this.settings.zone) : '', str(f.notes), nowSerial(this.settings.zone), '', ...extra];
      await this.saveMore({ id, name }, more); // first: if the next save fails, this line alone does no harm
      await appendRow(this.t, this.id, `Clients!A1:${this.lastColumn}1`, made);
      this.rows.push(made);
    }
    return this.data();
  }
  /** A rolling member's new period is saved here, with the money for it. */
  async markPaid(id) {
    const row = this.row(id), c = this.client(id), raw = this.readClient(this.rows[row - 2]), paid = ['Paid', nowSerial(this.settings.zone)];
    if (c.start !== raw.start) {
      await this.saveMore(c, { anchor: c.anchor });
      await this.write(row, 'G', 'J', [toSerial(c.start), toSerial(c.expiry), ...paid]);
    } else await this.write(row, 'I', 'J', paid);
    return this.data();
  }
  /** Freeze, leave, stay and so on. The rules are in member-rules.js, which the app uses too. */
  async changeMember(id, what, args) {
    const row = this.row(id), c = this.client(id);
    let out;
    try { out = memberChange(c, String(what), args || {}, this.today()); } catch (err) { throw new AppError(err.message); }
    await this.saveMore(c, out.more);
    if (out.expiry) await this.write(row, 'G', 'J', [toSerial(c.start), toSerial(out.expiry), c.payment, c.payment === 'Paid' ? this.rows[row - 2][9] ?? '' : '']);
    return this.data();
  }
  /** The new period starts the day after the old one ends, or today if it already ended. */
  async renewClient(id, planName, startStr, payment, carry) {
    const row = this.row(id);
    const c = this.client(id);
    const plan = this.plan(planName || c.plan);
    const next = c.expiry ? addDays(c.expiry, 1) : '';
    const start = parts(startStr) ? startStr : next > this.today() ? next : this.today();
    const paid = payment === 'Paid';
    const note = (c.notes ? c.notes + ' | ' : '') + 'Renewed ' + this.today() + ' (' + plan.name + ')';
    await this.writeWith(row, 'D', [plan.name, plan.months, plan.price, toSerial(start), toSerial(addMonths(start, plan.months)),
      paid ? 'Paid' : 'Pending', paid ? nowSerial(this.settings.zone) : '', note], this.extraOnRenew(c, plan, carry));
    // Somebody who renews is not leaving any more, and is counted from this new start.
    await this.saveMore(c, { anchor: '', frozenFrom: '', frozenUntil: '', leaving: '', leaveAsked: '', leaveTold: '', ...(plan.sessions ? { rolling: false } : {}) });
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
    const i = this.moreRows.findIndex((r) => str(r[0]) === String(id)), extra = i >= 0 && this.info.sheets.find((s) => s.properties.title === MORE);
    if (extra) { await deleteRow(this.t, this.id, extra.properties.sheetId, i + 2); this.moreRows.splice(i, 1); }
    return this.data();
  }

  /** Tab numbers are looked up again before a change, in case the owner rebuilt a tab. A missing tab is made. */
  async tabFor(title, head, requests) {
    this.info = await sheetInfo(this.t, this.id);
    const tabs = this.info.sheets.map((s) => s.properties);
    const tab = tabs.find((t) => t.title === title);
    if (tab) return tab.sheetId;
    const sheetId = Math.max(...tabs.map((t) => t.sheetId)) + 1;
    this.info.sheets.push({ properties: { sheetId, title } });
    requests.push({ addSheet: { properties: { sheetId, title } } }, cells(sheetId, 1, 0, [head]));
    return sheetId;
  }
  /** `changes` is { key: { from, to } }. `from` is what the owner saw, so a newer change is never overwritten unseen. */
  async saveSettings(changes) {
    const keys = Object.keys(Object(changes));
    if (!keys.length || keys.some((k) => !Object.hasOwn(this.rules, k))) throw new AppError('Nothing to change.');
    const next = {};
    for (const k of keys) {
      const { from, to } = Object(changes[k]);
      next[k] = this.rules[k](to, this.settings);
      if (str(from) !== str(this.settings[k]) && str(next[k]) !== str(this.settings[k])) throw new AppError(CHANGED, 'changed');
    }
    const requests = [];
    const sheetId = await this.tabFor('Settings', ['Setting', 'Value'], requests);
    const rows = this.settingRows.map((r) => [...r]);
    for (const k of keys) {
      let i = rows.findLastIndex((r) => SETTING_KEYS[str(r[0]).trim()] === k);
      if (i < 0) i = rows.push([Object.keys(SETTING_KEYS).find((l) => SETTING_KEYS[l] === k)]) - 1;
      const label = str(rows[i][0]).trim();
      rows[i][1] = next[k];
      requests.push(cells(sheetId, i + 2, 0, [[label, next[k]]]));
    }
    // The file in Google Drive carries the gym name too, unless the owner gave it a name of their own.
    const title = this.info.properties && this.info.properties.title;
    if (next.gym && title === this.settings.gym + ' · GymOS') requests.push({ updateSpreadsheetProperties: { properties: { title: next.gym + ' · GymOS' }, fields: 'title' } });
    await batchUpdate(this.t, this.id, requests);
    this.settingRows = rows;
    this.settings = readSettings(rows, this.email);
    return this.data();
  }
  /**
   * Saves the whole plan list. `was` on each plan is its place in `seen`, the list the owner had on screen.
   * A renamed plan is renamed on its members too. Members keep their own amount and end date.
   */
  async savePlans(list, seen) {
    const plans = this.cleanPlans(list);
    if (JSON.stringify(seen) !== JSON.stringify(this.plans)) throw new AppError(CHANGED, 'changed');
    const names = new Map();
    list.forEach((p, i) => { const old = this.plans[p.was]; if (old && old.name !== plans[i].name) names.set(old.name, plans[i].name); });
    const requests = [];
    const sheetId = await this.tabFor('Plans', this.planHead, requests);
    const rows = plans.map((p) => this.planRow(p));
    const blank = Array(Math.max(0, this.planRows.length - rows.length)).fill(this.planHead.map(() => ''));
    requests.push(cells(sheetId, 2, 0, [...rows, ...blank]));
    const moved = this.rows.map((r, i) => [i, names.get(str(r[3]).trim())]).filter(([, name]) => name);
    if (moved.length) {
      const clients = this.info.sheets.find((s) => s.properties.title === 'Clients');
      if (!clients) throw new AppError('The "Clients" tab is missing from your Google Sheet.', 'sheet_missing');
      for (const [i, name] of moved) requests.push(cells(clients.properties.sheetId, i + 2, 3, [[name]]));
    }
    await batchUpdate(this.t, this.id, requests);
    for (const [i, name] of moved) this.rows[i][3] = name;
    this.planRows = rows;
    this.plans = plans;
    return this.data();
  }
  async markReminded(id) { await this.write(this.row(id), 'M', 'M', [nowSerial(this.settings.zone)]); return this.data(); }
}

/* ---------------- mornings ---------------- */
/** Plans that end within the reminder days and were not reminded since that window opened. */
export function needReminder({ clients, today: t, settings }) {
  return clients.filter((c) => rollingDue(c, t) ?? (c.expiry && c.expiry >= t && t >= addDays(c.expiry, -settings.remindDays) &&
    !(c.reminded && c.reminded >= addDays(c.expiry, -settings.remindDays))));
}
