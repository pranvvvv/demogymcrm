/**
 * Joining forms, classes, bookings and bringing members in from a file. Everything lives in the owner's own sheet, in tabs made when first needed:
 *   JoinRequests    people who filled in the joining form, with what they signed
 *   Waivers         every wording of the waiver there has been, so a signature can be matched to what was signed
 *   Classes         the weekly timetable
 *   ClassBookings   who booked, waits or came
 * Members reach these through pages of their own, see guest.js.
 */
import { coversDay, timetable } from '../public/member-rules.js';
import { plusDays } from '../public/trainer-rules.js';
import { hex, sha256 } from './crypto.js';
import { AppError, batchUpdate } from './google.js';
import { CLIENT_FORMATS, DATE, GymSheet, MORE_HEAD, TEXT, addMonths, cells, cleanEmail, cleanPhone, fromCell, nowSerial, parts, str, toSerial, whole } from './gym.js';

const JOIN = 'JoinRequests', JOIN_HEAD = ['ID', 'Date', 'Name', 'Phone', 'Email', 'Plan', 'Start Date', 'Emergency Contact', 'Emergency Phone', 'Note', 'Waiver Agreed', 'Signed Name', 'Waiver Version', 'Signed At', 'Status', 'Client ID'];
const WAIVERS = 'Waivers', WAIVER_HEAD = ['Version', 'From', 'Text'];
const CLASSES = 'Classes', CLASS_HEAD = ['ID', 'Class', 'Day', 'Time', 'Minutes', 'Places', 'From', 'Until'];
const BOOKINGS = 'ClassBookings', BOOKING_HEAD = ['ID', 'Class ID', 'Class', 'Date', 'Client ID', 'Client', 'Status', 'Booked At'];
const MAX_CLASSES = 60, JOINS_A_DAY = 50;
/** How far ahead members can book. */
export const BOOK_DAYS = 14;
export const MAX_IMPORT = 100;

const request = (r) => ({ id: str(r[0]), date: fromCell(r[1]), name: str(r[2]), phone: str(r[3]).replace(/\D/g, ''), email: str(r[4]), plan: str(r[5]), start: fromCell(r[6]), contact: str(r[7]), contactPhone: str(r[8]), note: str(r[9]),
  signed: str(r[11]), signedOn: fromCell(r[13]), status: str(r[14]), client: str(r[15]) });
const klass = (r) => ({ id: str(r[0]), name: str(r[1]), day: str(r[2]), time: str(r[3]), minutes: Number(r[4]) || 60, places: Number(r[5]) || 0, from: fromCell(r[6]), until: fromCell(r[7]) });
const booking = (r) => ({ id: str(r[0]), class: str(r[1]), date: fromCell(r[3]), client: str(r[4]), name: str(r[5]), status: str(r[6]) });
const newId = (letter, day, used) => { let id; do id = letter + day.slice(2).replace(/-/g, '') + '-' + Math.floor(100000 + Math.random() * 900000); while (used.has(id)); return id; };
const value = (v) => (v === '' || v == null ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } });
const rowFor = (values, dates, texts) => ({ values: values.map((v, n) => ({ ...value(v), ...(dates.includes(n) ? { userEnteredFormat: DATE } : texts.includes(n) ? { userEnteredFormat: TEXT } : {}) })) });
const LOOK = 'userEnteredValue,userEnteredFormat.numberFormat';
const append = (sheetId, rows) => ({ appendCells: { sheetId, rows, fields: LOOK } });
export const waiverVersion = async (text) => hex(await sha256(text)).slice(0, 10);

const { saveClient, saveSettings, alertToday } = GymSheet.prototype;
Object.assign(GymSheet.prototype, {
  readClub(get) { this.joinRows = get(JOIN); this.classRows = get(CLASSES); this.bookingRows = get(BOOKINGS); },
  /** What the app shows of it. Nothing is added for a gym that uses none of this. */
  clubData() {
    const t = this.today(), from = plusDays(t, -7);
    const requests = this.joinRows.map(request).filter((r) => r.id && r.name && r.status === 'New');
    const classes = this.classRows.map(klass).filter((k) => k.id && k.name && (!k.until || k.until >= from));
    const bookings = this.bookingRows.map(booking).filter((b) => b.id && b.date >= from && b.status !== 'Cancelled');
    return { ...(requests.length ? { requests } : {}), ...(classes.length ? { classes, bookings } : {}) };
  },
  alertToday() { return alertToday.call(this) || !!this.clubData().requests || this.clients().some((c) => c.leaveAsked && !c.leaveTold); },

  /* ---------- joining ---------- */
  /** From the public form. Answers nothing about the gym's members. */
  async addRequest(f) {
    const s = this.settings, t = this.today(), line = (v, n) => str(v).replace(/\s+/g, ' ').trim().slice(0, n);
    const name = line(f.name, 80), phone = cleanPhone(f.phone, s.cc), email = cleanEmail(f.email), signed = line(f.signed, 80);
    if (!name) throw new AppError('Please enter your name.');
    if (phone.length < 10 || phone.length > 15) throw new AppError('Please enter a valid phone number.');
    const plan = this.plans.find((p) => p.name === f.plan);
    if (!plan) throw new AppError('Please pick a plan.');
    const start = parts(f.start) ? f.start : t;
    if (start < t || start > plusDays(t, 90)) throw new AppError('Please pick a start date in the next 90 days.');
    if (s.waiver && (f.agree !== true || !signed)) throw new AppError('Please read the waiver, tick the box and type your full name.');
    const today = this.joinRows.map(request).filter((r) => r.date === t);
    if (today.some((r) => r.status === 'New' && r.phone === phone && r.name === name)) return; // pressed twice
    if (today.length >= JOINS_A_DAY) throw new AppError('The form is busy today. Please ask at the front desk.');
    const requests = [], sheetId = await this.tabFor(JOIN, JOIN_HEAD, requests), now = nowSerial(s.zone);
    const made = [newId('J', t, new Set(this.joinRows.map((r) => str(r[0])))), toSerial(t), name, phone, email, plan.name, toSerial(start), line(f.contact, 80), line(f.contactPhone, 30), line(f.note, 300),
      s.waiver ? 'Yes' : '', s.waiver ? signed : '', s.waiver ? await waiverVersion(s.waiver) : '', s.waiver ? now : '', 'New', ''];
    requests.push(append(sheetId, [rowFor(made, [1, 6, 13], [3, 8])]));
    await batchUpdate(this.t, this.id, requests);
    this.joinRows.push(made);
  },
  async settleRequest(id, status, client = '') {
    const i = this.joinRows.findIndex((r) => str(r[0]) === str(id));
    if (i < 0) throw new AppError('That request is gone. Refresh and try again.');
    const requests = [], sheetId = await this.tabFor(JOIN, JOIN_HEAD, requests);
    requests.push(cells(sheetId, i + 2, 14, [[status, client]]));
    await batchUpdate(this.t, this.id, requests);
    this.joinRows[i][14] = status; this.joinRows[i][15] = client;
  },
  async declineRequest(id) { await this.settleRequest(id, 'Declined'); return this.data(); },
  /** A member made from a request keeps the date they signed the waiver, and the request is marked as done. */
  async saveClient(f) {
    const ask = f && f.join ? this.joinRows.map(request).find((r) => r.id === f.join) : null;
    await saveClient.call(this, ask && ask.signedOn ? { ...f, waiver: ask.signedOn } : f);
    if (ask && ask.status === 'New') {
      const c = this.clients().filter((x) => x.phone === cleanPhone(f.phone, this.settings.cc)).pop();
      await this.settleRequest(ask.id, 'Added', c ? c.id : '');
    }
    return this.data();
  },
  async saveSettings(changes) {
    const out = await saveSettings.call(this, changes);
    if (changes.waiver && this.settings.waiver) {
      const requests = [], sheetId = await this.tabFor(WAIVERS, WAIVER_HEAD, requests);
      requests.push(append(sheetId, [rowFor([await waiverVersion(this.settings.waiver), toSerial(this.today()), this.settings.waiver], [1], [0])]));
      await batchUpdate(this.t, this.id, requests);
    }
    return out;
  },

  /* ---------- members from a file ---------- */
  /** All of them in one go or none. Someone who is already there, by name and number, is left alone. */
  async importClients(list) {
    if (!Array.isArray(list) || !list.length || list.length > MAX_IMPORT) throw new AppError('Nothing to bring in.');
    const t = this.today(), now = nowSerial(this.settings.zone), key = (name, phone) => name.toLowerCase() + '|' + phone;
    const used = new Set(this.rows.map((r) => str(r[0]))), there = new Set(this.clients().map((c) => key(c.name, c.phone)));
    const rows = [], more = []; let twins = 0, odd = 0;
    for (const f of list.map(Object)) {
      const name = str(f.name).replace(/\s+/g, ' ').trim().slice(0, 80), phone = cleanPhone(f.phone, this.settings.cc);
      let email = ''; try { email = cleanEmail(f.email); } catch { /* left out */ }
      if (!name || phone.length < 10 || phone.length > 15) { odd++; continue; }
      if (there.has(key(name, phone))) { twins++; continue; }
      const known = this.plans.find((p) => p.name.toLowerCase() === str(f.plan).trim().toLowerCase());
      const plan = known || { ...this.plans[0], name: str(f.plan).trim().slice(0, 40) || this.plans[0].name, months: whole(f.months, 1, 60) || 1, ...(f.plan ? { sessions: 0, price: 0 } : {}) };
      let start = parts(f.start) ? f.start : '', expiry = parts(f.expiry) ? f.expiry : '';
      // Only an end date: the period began that many months before it.
      if (!start && expiry) { start = plusDays(expiry, 1 - Math.round(plan.months * 30.44)); if (start > t) start = t; }
      start = start || t;
      if (!expiry || expiry < start) expiry = addMonths(start, plan.months);
      const amount = Number(f.amount), paid = f.payment !== 'Pending', id = newId('M', t, used);
      used.add(id); there.add(key(name, phone));
      rows.push([id, name, phone, plan.name, plan.months, str(f.amount).trim() !== '' && amount >= 0 && amount <= 1e7 ? amount : plan.price, toSerial(start), toSerial(expiry), paid ? 'Paid' : 'Pending', paid ? toSerial(start) : '', str(f.notes).trim().slice(0, 500), now, '',
        ...this.extraFor({ plan: plan.name }, plan, start, null)]);
      if (email) more.push([id, name, email, ...Array(MORE_HEAD.length - 3).fill('')]);
    }
    if (rows.length) {
      const requests = [], clients = this.info.sheets.find((s) => s.properties.title === 'Clients').properties.sheetId, formats = { ...CLIENT_FORMATS, 16: TEXT, 17: TEXT, 18: DATE };
      const dates = Object.keys(formats).filter((n) => formats[n] === DATE).map(Number), texts = Object.keys(formats).filter((n) => formats[n] === TEXT).map(Number);
      if (more.length) { const sheetId = await this.tabFor('MemberInfo', MORE_HEAD, requests); requests.push(append(sheetId, more.map((r) => rowFor(r, [], [])))); }
      requests.push(append(clients, rows.map((r) => rowFor(r, dates, texts))));
      await batchUpdate(this.t, this.id, requests);
      this.rows.push(...rows); this.moreRows.push(...more);
    }
    return { ...this.data(), brought: { added: rows.length, twins, odd } };
  },

  /* ---------- classes ---------- */
  classes() { return this.classRows.map(klass); },
  bookings() { return this.bookingRows.map(booking); },
  async saveClass(f) {
    f = f || {};
    const t = this.today(), name = str(f.name).trim().slice(0, 60), minutes = whole(f.minutes, 5, 480), places = whole(f.places, 1, 1000);
    if (!name) throw new AppError('Please enter a name for the class.');
    if (!['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].includes(f.day)) throw new AppError('Please pick a day.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(str(f.time))) throw new AppError('Please pick a time.');
    if (!minutes) throw new AppError('Minutes must be from 5 to 480.');
    if (!places) throw new AppError('Places must be a whole number.');
    const i = f.id ? this.classRows.findIndex((r) => str(r[0]) === str(f.id)) : -1;
    if (i < 0 && this.classes().filter((k) => !k.until).length >= MAX_CLASSES) throw new AppError(`You can have up to ${MAX_CLASSES} classes a week.`);
    const old = i >= 0 ? this.classes()[i] : null, id = old ? old.id : /^C\d{6}-\d{6}$/.test(f.newId) && !this.classRows.some((r) => str(r[0]) === f.newId) ? f.newId : newId('C', t, new Set(this.classRows.map((r) => str(r[0]))));
    if (old && (old.day !== f.day || old.time !== f.time) && this.bookings().some((b) => b.class === old.id && b.date >= t && b.status === 'Booked')) throw new AppError('People have booked this class. Stop it and make a new one, so nobody comes at the wrong time.');
    const row = [id, name, f.day, f.time, minutes, places, old && old.from ? toSerial(old.from) : toSerial(t), ''];
    const requests = [], sheetId = await this.tabFor(CLASSES, CLASS_HEAD, requests), made = rowFor(row, [6, 7], [3]);
    requests.push(i < 0 ? append(sheetId, [made]) : { updateCells: { start: { sheetId, rowIndex: i + 1, columnIndex: 0 }, rows: [made], fields: LOOK } });
    await batchUpdate(this.t, this.id, requests);
    if (i < 0) this.classRows.push(row); else this.classRows[i] = row;
    return this.data();
  },
  /** No more of this class from today on. What was booked for later is cancelled. */
  async stopClass(id) {
    const i = this.classRows.findIndex((r) => str(r[0]) === str(id));
    if (i < 0) throw new AppError('Class not found. Refresh and try again.');
    const t = this.today(), until = toSerial(plusDays(t, -1)), requests = [], sheetId = await this.tabFor(CLASSES, CLASS_HEAD, requests), log = this.info.sheets.find((s) => s.properties.title === BOOKINGS);
    requests.push(cells(sheetId, i + 2, 7, [[until]]));
    const gone = this.bookings().map((b, n) => [b, n]).filter(([b]) => b.class === id && b.date >= t && b.status !== 'Cancelled').map(([, n]) => n);
    if (log) for (const n of gone) requests.push(cells(log.properties.sheetId, n + 2, 6, [['Cancelled']]));
    await batchUpdate(this.t, this.id, requests);
    this.classRows[i][7] = until;
    for (const n of gone) this.bookingRows[n][6] = 'Cancelled';
    return this.data();
  },
  /** `self` is set when the member books. Then the plan must cover the day. */
  async bookClass(classId, date, clientId, self = false) {
    const c = this.client(clientId), t = this.today();
    if (!parts(date) || date < (self ? t : plusDays(t, -7)) || date > plusDays(t, self ? BOOK_DAYS : 60)) throw new AppError('Please pick another day.');
    const k = timetable(this.classes(), this.bookings(), date, date).find((x) => x.id === classId);
    if (!k) throw new AppError('That class is not on that day.');
    if (self && !coversDay(c, date)) throw new AppError('Your plan does not cover that day. Please ask at the front desk.');
    if ([...k.booked, ...k.waiting].some((b) => b.client === c.id)) return this.data();
    const row = [newId('B', t, new Set(this.bookingRows.map((r) => str(r[0])))), k.id, k.name, toSerial(date), c.id, c.name, k.booked.length < k.places ? 'Booked' : 'Waiting', nowSerial(this.settings.zone)];
    const requests = [], sheetId = await this.tabFor(BOOKINGS, BOOKING_HEAD, requests);
    requests.push(append(sheetId, [rowFor(row, [3, 7], [])]));
    await batchUpdate(this.t, this.id, requests);
    this.bookingRows.push(row);
    return this.data();
  },
  /** Came, Booked or Cancelled. A free place goes to whoever has waited longest. */
  async markBooking(id, status) {
    if (!['Booked', 'Came', 'Cancelled'].includes(status)) throw new AppError('Unknown action');
    const all = this.bookings(), i = all.findIndex((b) => b.id === str(id));
    if (i < 0) throw new AppError('Booking not found. Refresh and try again.');
    const requests = [], sheetId = await this.tabFor(BOOKINGS, BOOKING_HEAD, requests), set = [[i, status]], b = all[i];
    if (status === 'Cancelled' && b.status === 'Booked' && b.date >= this.today()) {
      const k = this.classes().find((x) => x.id === b.class), same = all.map((x, n) => [x, n]).filter(([x]) => x.class === b.class && x.date === b.date && x.id !== b.id);
      const next = same.find(([x]) => x.status === 'Waiting');
      if (k && next && same.filter(([x]) => x.status === 'Booked' || x.status === 'Came').length < k.places) set.push([next[1], 'Booked']);
    }
    for (const [n, s] of set) requests.push(cells(sheetId, n + 2, 6, [[s]]));
    await batchUpdate(this.t, this.id, requests);
    for (const [n, s] of set) this.bookingRows[n][6] = s;
    return this.data();
  },
});
