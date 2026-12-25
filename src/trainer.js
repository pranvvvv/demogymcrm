/**
 * A personal trainer's sheet. Same tabs and rules as a gym's, plus:
 *   Clients     six more columns: sessions in the pack, training days and time
 *   Plans       one more column: how many sessions (0 means they are not counted)
 *   SessionLog  every session that was marked, moved or added
 *   Progress    weight, waist and notes
 * The sheet says whether it belongs to a gym or a trainer: "Business type" in its Settings tab.
 */
import { cleanDays, counts, plusDays, schedule, standing, STATUSES, wantsReminder } from '../public/trainer-rules.js';
import { AppError, batchUpdate, deleteRow, sheetInfo } from './google.js';
import { BOLD, CLIENT_FORMATS, DATE, GymSheet, HEAD, HEADERS, RULES, TEXT, clientsTab, cells, cleanPlans, fromCell, nowSerial, parts,
  readClient, rowOf, str, tabDoc, toSerial, today, whole } from './gym.js';

export const TRAINER_HEADERS = [...HEADERS, 'Sessions', 'Used Before', 'Pack No', 'Days', 'Time', 'Days From'];
const LOG = 'SessionLog', LOG_HEAD = ['ID', 'Client ID', 'Client', 'Date', 'Time', 'Status', 'Pack No', 'Regular Day', 'Note', 'Marked At'];
const BODY = 'Progress', BODY_HEAD = ['ID', 'Client ID', 'Client', 'Date', 'Weight (kg)', 'Waist (in)', 'Note'];
const PLAN_HEAD = ['Plan name', 'Months', 'Price', 'Sessions'];
/** Starting prices only. The trainer changes them in Settings. */
const DEFAULT_PLANS = [['12 sessions', 1, 8400, 12], ['16 sessions', 1, 10400, 16], ['36 sessions', 3, 23400, 36], ['Monthly', 1, 8000, 0]];
const KEEP_DAYS = 60, KEEP_PROGRESS = 60;

export function newTrainerDoc({ gym, owner, whatsapp, email }) {
  const settings = [['Business name', gym], ['Business type', 'Trainer'], ['Owner name', owner || gym], ['Owner WhatsApp (with country code)', whatsapp],
    ['Owner email (daily report)', email], ['Country code', '91'], ['Currency symbol', '₹'], ['Remind days before expiry', '3'],
    ['Remind when sessions left', '2'], ['Cancel notice (hours)', '12'], ['Daily report hour (0-23)', '6']];
  return {
    properties: { title: gym + ' · GymOS', timeZone: 'Asia/Kolkata', locale: 'en_GB' },
    sheets: [
      clientsTab(TRAINER_HEADERS, { ...CLIENT_FORMATS, 16: TEXT, 17: TEXT, 18: DATE }),
      tabDoc(2, 'Settings', 2, [rowOf(['Setting', 'Value'], BOLD), ...settings.map((r) => rowOf(r))], [280, 260]),
      tabDoc(3, 'Plans', 4, [rowOf(PLAN_HEAD, BOLD), ...DEFAULT_PLANS.map((r) => rowOf(r))], [160, 90, 90, 90]),
      tabDoc(4, LOG, LOG_HEAD.length, [rowOf(LOG_HEAD, HEAD)], [130, 130, 180]),
      tabDoc(5, BODY, BODY_HEAD.length, [rowOf(BODY_HEAD, HEAD)], [130, 130, 180]),
    ],
  };
}

/** Opens a sheet as what it says it is. The tab list already tells in all but odd cases, so this is one trip. */
export async function openAnySheet(token, id, email, known) {
  const info = known || await sheetInfo(token, id);
  const Guess = info.sheets.some((s) => s.properties.title === LOG) ? TrainerSheet : GymSheet;
  const sheet = await new Guess(token, id, email, info).load();
  const Kind = sheet.settings.type === 'trainer' ? TrainerSheet : GymSheet;
  return Kind === Guess ? sheet : new Kind(token, id, email, info).load();
}

/** '07:30', also when somebody typed 7:30 or 7:30 PM in the sheet and Google turned it into part of a day. */
export function readTime(v) {
  if (typeof v === 'number') { const m = Math.round((v % 1) * 1440) % 1440; return v < 0 ? '' : clock(Math.floor(m / 60), m % 60); }
  const m = str(v).trim().match(/^(\d{1,2})[:.]?(\d{2})?(?::\d{2})?\s*([ap]m)?$/i);
  if (!m) return '';
  const h = m[3] ? (m[1] % 12) + (/p/i.test(m[3]) ? 12 : 0) : +m[1];
  return h < 24 && +(m[2] || 0) < 60 ? clock(h, +(m[2] || 0)) : '';
}
const clock = (h, m) => String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
const session = (r) => ({ id: str(r[0]), client: str(r[1]), date: fromCell(r[3]), time: readTime(r[4]), status: STATUSES.includes(str(r[5]).trim()) ? str(r[5]).trim() : 'Planned',
  pack: Number(r[6]) || 1, usual: fromCell(r[7]), note: str(r[8]) });
const measure = (r) => ({ id: str(r[0]), client: str(r[1]), date: fromCell(r[3]), weight: Number(r[4]) || 0, waist: Number(r[5]) || 0, note: str(r[6]) });
const newId = (letter, wanted, used) => {
  let id = new RegExp('^' + letter + '\\d{6}-\\d{6}$').test(wanted) ? wanted : '';
  while (!id || used.has(id)) id = letter + today().slice(2).replace(/-/g, '') + '-' + Math.floor(100000 + Math.random() * 900000);
  return id;
};
const realDate = (v, message) => { if (!parts(v)) throw new AppError(message); return v; };

export class TrainerSheet extends GymSheet {
  lastColumn = 'S';
  otherTabs = { Settings: 'C', Plans: 'D', [LOG]: 'J', [BODY]: 'G' };
  rules = {
    ...RULES,
    gym: (v) => { const s = str(v).trim().slice(0, 80); if (!s) throw new AppError('Please enter your business name.'); return s; },
    lowSessions: (v) => { const n = whole(v, 1, 20); if (n === null) throw new AppError('Sessions left must be from 1 to 20.'); return n; },
    cancelHours: (v) => { const n = whole(v, 0, 72); if (n === null) throw new AppError('Notice must be from 0 to 72 hours.'); return n; },
  };
  planHead = PLAN_HEAD;
  planRow(p) { return [p.name, p.months, p.price, p.sessions]; }
  readPlans(rows) {
    const plans = rows.filter((r) => str(r[0]).trim());
    return (plans.length ? plans : DEFAULT_PLANS).map((r) => ({ name: str(r[0]).trim(), months: Number(r[1]) || 1, price: Number(r[2]) || 0, sessions: whole(r[3] ?? 0, 0, 500) || 0 }));
  }
  cleanPlans(list) {
    return cleanPlans(list).map((p, i) => {
      const sessions = whole(list[i].sessions ?? '', 0, 500);
      if (sessions === null) throw new AppError('Sessions must be a whole number, or 0 if you do not count them.');
      return { ...p, sessions };
    });
  }
  readClient(r) {
    return { ...readClient(r), sessions: Number(r[13]) || 0, usedBefore: Number(r[14]) || 0, pack: Number(r[15]) || 1,
      days: cleanDays(r[16]), time: readTime(r[17]), daysFrom: fromCell(r[18]) || fromCell(r[6]) || today() };
  }
  /** Sessions, Used Before, Pack No, Days, Time, Days From. */
  extraFor(f, plan, start, now) {
    const days = cleanDays(f.days), time = days.length ? readTime(f.time) : '';
    if (days.length && !time) throw new AppError('Please pick a training time.');
    const same = now && now.plan === f.plan;
    // New days count from today, so earlier days are not asked about. Going back to a client's own days changes nothing.
    const from = now && now.days.join() === days.join() ? now.daysFrom : start > today() ? start : today();
    const used = now ? now.usedBefore : whole(f.used ?? 0, 0, 500);
    if (used === null) throw new AppError('Sessions already used must be a whole number.');
    return [same ? now.sessions : plan.sessions, used, now ? now.pack : 1, days.join(', '), time, toSerial(from)];
  }
  /** A new pack starts at zero. `carry` brings along what was left, or takes off sessions given beyond the old pack. */
  extraOnRenew(c, plan, carry) {
    const { left } = standing(c, this.log, today(), this.settings);
    const sessions = plan.sessions && carry === true && left ? Math.max(1, plan.sessions + left) : plan.sessions;
    return [sessions, 0, c.pack + 1, c.days.join(', '), c.time, toSerial(c.daysFrom)];
  }

  read(get) { this.logRows = get(LOG); this.bodyRows = get(BODY); this.sort(); }
  sort() { this.log = this.logRows.map(session); this.body = this.bodyRows.map(measure); }
  data() {
    const d = super.data(), s = this.settings, from = plusDays(d.today, -KEEP_DAYS);
    Object.assign(d.settings, { lowSessions: s.lowSessions, cancelHours: s.cancelHours });
    const packs = new Map(d.clients.map((c) => [c.id, c.pack]));
    d.sessions = this.log.filter((x) => x.id && x.date && packs.has(x.client) && (x.date >= from || x.pack === packs.get(x.client)));
    const per = {};
    d.progress = this.body.filter((x) => x.id && x.date && packs.has(x.client)).sort((a, b) => b.date.localeCompare(a.date))
      .filter((x) => (per[x.client] = (per[x.client] || 0) + 1) <= KEEP_PROGRESS).reverse();
    return d;
  }
  due() { const t = today(); return this.clients().filter((c) => wantsReminder(c, standing(c, this.log, t, this.settings), t)); }
  alertToday() { const d = this.data(); return this.due().length > 0 || schedule(d, d.today, d.today).some((s) => s.status === 'Planned'); }

  /** Adds a row under the last one, or writes over row `i`. The dates show as dates whatever the tab looks like. */
  async put(title, head, rows, i, values, dates, texts) {
    const requests = [], tab = this.info.sheets.find((x) => x.properties.title === title);
    const sheetId = tab ? tab.properties.sheetId : await this.tabFor(title, head, requests);
    const row = { values: values.map((v, n) => ({ ...(v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } }),
      ...(dates.includes(n) ? { userEnteredFormat: DATE } : texts.includes(n) ? { userEnteredFormat: TEXT } : {}) })) };
    const fields = 'userEnteredValue,userEnteredFormat.numberFormat';
    requests.push(i < 0 ? { appendCells: { sheetId, rows: [row], fields } } : { updateCells: { start: { sheetId, rowIndex: i + 1, columnIndex: 0 }, rows: [row], fields } });
    await batchUpdate(this.t, this.id, requests);
    if (i < 0) rows.push(values); else rows[i] = values;
    this.sort();
    return this.data();
  }

  /**
   * Marks, moves or adds one session. A regular session that was not touched before has no ID yet, so it is known by
   * its client and regular day: two phones marking the same one still make one row.
   */
  async saveSession(f) {
    f = f || {};
    const c = this.readClient(this.rows[this.row(f.client) - 2]);
    const date = realDate(f.date, 'Please pick a day.'), time = readTime(f.time);
    const usual = f.usual ? realDate(f.usual, 'Please pick a day.') : '';
    if (!STATUSES.includes(f.status)) throw new AppError('Unknown action');
    let i = f.id ? this.log.findIndex((s) => s.id === f.id) : -1;
    if (i < 0 && usual) i = this.log.findIndex((s) => s.client === c.id && s.usual === usual);
    if (i >= 0 && this.log[i].client !== c.id) throw new AppError('Session not found. Refresh and try again.');
    const old = this.log[i];
    if (counts(f) && date > today()) throw new AppError('That session is still to come. Mark it once the day is here.');
    const pack = old && counts(old) ? old.pack : c.pack; // correcting an old session leaves it in the pack it was taken from
    const id = old ? old.id : newId('S', f.id, new Set(this.log.map((s) => s.id)));
    const keep = old ? old.usual : usual;
    return this.put(LOG, LOG_HEAD, this.logRows, i, [id, c.id, c.name, toSerial(date), time, f.status, pack, keep ? toSerial(keep) : '',
      str(f.note ?? (old ? old.note : '')).slice(0, 500), nowSerial()], [3, 7, 9], [4]);
  }

  /** One entry a day for each client. Saving the same day again replaces it. */
  async saveProgress(f) {
    f = f || {};
    const c = this.readClient(this.rows[this.row(f.client) - 2]);
    const date = realDate(f.date, 'Please pick a day.');
    if (date > today()) throw new AppError('That day is still to come.');
    const number = (v, min, max, message) => { const s = str(v).trim(); if (!s) return ''; const n = Number(s); if (!(n >= min && n <= max)) throw new AppError(message); return Math.round(n * 10) / 10; };
    const weight = number(f.weight, 20, 400, 'Weight must be from 20 to 400 kg.'), waist = number(f.waist, 15, 100, 'Waist must be from 15 to 100 inches.');
    const note = str(f.note).trim().slice(0, 500);
    if (weight === '' && waist === '' && !note) throw new AppError('Please enter a weight, a waist or a note.');
    const i = this.body.findIndex((x) => x.client === c.id && x.date === date);
    const id = i >= 0 ? this.body[i].id : newId('P', f.id, new Set(this.body.map((x) => x.id)));
    return this.put(BODY, BODY_HEAD, this.bodyRows, i, [id, c.id, c.name, toSerial(date), weight, waist, note], [3], []);
  }
  async deleteProgress(id) {
    const i = this.body.findIndex((x) => x.id && x.id === id);
    if (i < 0) throw new AppError('Entry not found. Refresh and try again.');
    await deleteRow(this.t, this.id, await this.tabFor(BODY, BODY_HEAD, []), i + 2);
    this.bodyRows.splice(i, 1);
    this.sort();
    return this.data();
  }
}

/** Totals for the morning email. */
export function trainerCounts(d) {
  const all = d.clients.map((c) => ({ ...c, ...standing(c, d.sessions, d.today, d.settings) })), pending = all.filter((c) => c.payment !== 'Paid');
  return { active: all.filter((c) => c.st !== 'over').length, soon: all.filter((c) => c.st === 'soon').length, expired: all.filter((c) => c.st === 'over').length,
    pending: pending.length, due: pending.reduce((a, c) => a + c.amount, 0), today: schedule(d, d.today, d.today).filter((s) => s.status === 'Planned').length };
}
