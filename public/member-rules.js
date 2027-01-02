/**
 * Rolling memberships, freezes and leaving. Used by the app, the member's own page and the server, so they can never disagree.
 * A member is { start, expiry, months, amount, payment, ... } as in the Clients tab, with what the MemberInfo tab adds:
 *   rolling      the plan carries on until they leave. Each new period starts unpaid
 *   anchor       the day the periods are counted from, so the 31st stays the 31st
 *   frozenFrom, frozenUntil   the first and last day of the newest freeze. The end date moved when it was made
 *   leaving      their last day
 *   leaveAsked, leaveTold     the day they asked to leave online, and the day the owner confirmed it
 *   noticed      the last UK membership notice
 */
const pad = (n) => String(n).padStart(2, '0');
const at = (s) => Date.UTC(+s.slice(0, 4), s.slice(5, 7) - 1, +s.slice(8, 10));
const ymd = (d) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const plus = (s, n) => ymd(new Date(at(s) + n * 864e5));
const between = (a, b) => Math.round((at(b) - at(a)) / 864e5);
/** The last day of `n` months from `s`: 16 Dec + 1 month = 15 Jan. The same as addMonths in src/gym.js. */
export function lastDay(s, n) {
  const d = new Date(at(s)), r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(n || 1), d.getUTCDate()));
  r.setUTCDate(r.getUTCDate() !== d.getUTCDate() ? 0 : r.getUTCDate() - 1);
  return ymd(r);
}

/** A rolling member as of today. Periods that went by are worked out here and only saved once money comes in. `owed` counts the unpaid ones. */
export function rolled(c, today) {
  if (!c.rolling || !c.expiry || !c.months || !c.start) return c;
  const unpaid = c.payment === 'Paid' ? 0 : Math.max(1, c.owed || 1), anchor = c.anchor || c.start;
  let { start, expiry } = c, n = 0, k = 1;
  while (expiry < today && !(c.leaving && c.leaving <= expiry) && n < 120) {
    start = plus(expiry, 1);
    while (lastDay(anchor, c.months * k) <= expiry) k++;
    expiry = lastDay(anchor, c.months * k);
    n++;
  }
  return n ? { ...c, start, expiry, anchor, payment: 'Pending', paidOn: '', owed: n + unpaid } : { ...c, owed: unpaid };
}
/** What they owe now: every unpaid period of a rolling plan, or the one amount. */
export const owing = (c) => c.amount * Math.max(1, c.owed || 1);

export const isFrozen = (c, today) => !!c.frozenFrom && c.frozenFrom <= today && today <= c.frozenUntil;
/** Their last day at the gym as things stand. */
export const endOf = (c) => (c.leaving && (!c.expiry || c.leaving < c.expiry) ? c.leaving : c.expiry);
/** Ordinary members are asked to renew near the end. These are not. */
export const noRenewal = (c, today) => !!(c.rolling || c.leaving || isFrozen(c, today));
/** A rolling member is asked for each new period once. Null for everybody else. */
export function rollingDue(c, today) {
  if (!noRenewal(c, today)) return null;
  return !!c.rolling && !c.leaving && !isFrozen(c, today) && c.payment !== 'Paid' && c.start <= today && !(c.reminded && c.reminded >= c.start);
}

/** Each of these answers the fields that change, or throws the reason why not. */
const no = (m) => { throw new Error(m); };
const real = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(at(s)) && ymd(new Date(at(s))) === s;
export function freeze(c, from, until, today) {
  if (!real(from) || !real(until)) no('Please pick both days.');
  if (until < from) no('The last day cannot be before the first.');
  if (until < today) no('That freeze is already over.');
  if (between(from, until) > 365) no('A freeze can be up to one year.');
  if (c.frozenUntil && c.frozenUntil >= today) no('End the freeze they have first.');
  if (!c.expiry || endOf(c) < from) no('Their plan ends before that day.');
  if (from < c.start) no('The freeze cannot start before this period did.');
  const expiry = plus(c.expiry, between(from, until) + 1);
  return { expiry, frozenFrom: from, frozenUntil: until, anchor: c.rolling ? plus(expiry, 1) : '', ...(c.leaving ? { leaving: plus(c.leaving, between(from, until) + 1) } : {}) };
}
/** They are back today. The days of the freeze that are left come off the end date again. */
export function unfreeze(c, today) {
  if (!c.frozenUntil || c.frozenUntil < today) no('They are not frozen.');
  const from = c.frozenFrom > today ? c.frozenFrom : today, left = between(from, c.frozenUntil) + 1, expiry = plus(c.expiry, -left), early = c.frozenFrom >= today;
  return { expiry, frozenFrom: early ? '' : c.frozenFrom, frozenUntil: early ? '' : plus(today, -1), anchor: c.rolling ? plus(expiry, 1) : '', ...(c.leaving ? { leaving: plus(c.leaving, -left) } : {}) };
}
export function leave(c, on, today) {
  if (!real(on)) no('Please pick their last day.');
  if (on < today) no('Their last day cannot be in the past.');
  if (between(today, on) > 730) no('That day is too far away.');
  return { leaving: on };
}
/** Everything the owner can change about a membership besides the form. Answers the new end date, if it moves, and what else changes. */
export function memberChange(c, what, a, today) {
  if (what === 'freeze' || what === 'unfreeze') {
    if (c.owed > 1) no('They owe more than one period. Mark it as paid first.');
    const { expiry, ...more } = what === 'freeze' ? freeze(c, a.from, a.until, today) : unfreeze(c, today);
    return { expiry, more };
  }
  if (what === 'leave') return { more: { ...leave(c, a.on, today), leaveTold: '' } };
  if (what === 'stay') return { more: { leaving: '', leaveAsked: '', leaveTold: '' } };
  if (what === 'told') return { more: { leaveTold: today } };
  if (what === 'noticed') return { more: { noticed: today } };
  return no('Unknown action');
}
/** What a member owes after an edit, and which fields a plain member does not carry at all. */
export const EXTRAS = ['email', 'rolling', 'anchor', 'frozenFrom', 'frozenUntil', 'leaving', 'leaveAsked', 'leaveTold', 'noticed', 'waiver', 'autoRef', 'autoState'];
/** Is this edit still about the same paid period? Then a freeze, and what was owed before, stay as they are. */
export const samePeriod = (was, start, months) => !!was && was.start === start && was.months === months && !!was.expiry;

/**
 * UK rules on subscription contracts ask for a reminder about every six months on a plan that rolls on, and before a plan of a year or more
 * starts again. This works out when one is due; the owner sends it. https://www.legislation.gov.uk/ukpga/2024/13/part/4/chapter/2
 */
export function noticeDue(c, today) {
  if (!c.rolling || c.leaving || !c.expiry) return '';
  if (c.months >= 12) { const day = plus(c.expiry, -30); return day <= today && !(c.noticed && c.noticed >= day) ? day : ''; }
  const since = c.noticed || c.created || c.anchor || c.start, day = lastDay(since, 6);
  // Ten days early, so there is time to send it.
  return plus(day, -10) <= today ? day : '';
}

/* ---------------- weight ---------------- */
const LB = 2.2046226;
/** The sheet always holds kg. */
export const showWeight = (kg, unit) => (kg ? Math.round(kg * (unit === 'lb' ? LB : 1) * 10) / 10 : 0);
export const toKg = (v, unit) => (String(v ?? '').trim() === '' ? '' : Math.round(Number(v) / (unit === 'lb' ? LB : 1) * 100) / 100);

/* ---------------- classes and booking ---------------- */
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayName = (s) => WEEK[new Date(at(s)).getUTCDay()];
export const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const clockOf = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
/** The classes of the days from..to, each with how many places are taken. */
export function timetable(classes, bookings, from, to) {
  const out = [];
  for (let d = from; d <= to; d = plus(d, 1)) for (const k of classes) {
    if (k.day !== dayName(d) || k.from && d < k.from || k.until && d > k.until) continue;
    const who = bookings.filter((b) => b.class === k.id && b.date === d);
    out.push({ ...k, date: d, booked: who.filter((b) => b.status === 'Booked' || b.status === 'Came'), waiting: who.filter((b) => b.status === 'Waiting') });
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
/** May they train on that day? */
export const coversDay = (c, date) => !!c.expiry && c.start <= date && (c.rolling && !c.leaving || date <= endOf(c)) && !isFrozen(c, date);

/** The free times of one day. `taken` are { time } already booked, each as long as `mins`. */
export function freeTimes(date, { days, from, to, mins }, taken, now) {
  if (!days.includes(dayName(date))) return [];
  const out = [], busy = taken.filter((s) => s.time).map((s) => minutes(s.time));
  for (let m = minutes(from); m + mins <= minutes(to); m += mins) {
    const t = clockOf(m);
    if (date + ' ' + t > now && !busy.some((b) => Math.abs(b - m) < mins)) out.push(t);
  }
  return out;
}

/* ---------------- a file of members ---------------- */
/** Comma, semicolon or tab, with quotes as Excel writes them. */
export function readTable(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  const head = text.slice(0, text.search(/\r?\n|$/)), sep = ['\t', ';', ','].map((s) => [head.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = []; let row = [], cell = '', quoted = false;
  const end = () => { row.push(cell.trim()); cell = ''; }, line = () => { end(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (ch === sep) end(); else if (ch === '\n') line(); else if (ch !== '\r') cell += ch;
  }
  line();
  return rows;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** 31/12/2026, 12/31/2026, 2026-12-31, 31 Dec 2026 or Dec 31, 2026. `monthFirst` is the American way. Empty when it is no date. */
export function readDate(v, monthFirst) {
  const s = String(v ?? '').trim().replace(/[T ]\d{1,2}:\d{2}.*$/, ''); let y, m, d, x;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) [, y, m, d] = x;
  else if ((x = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/))) { [, d, m, y] = x; if (monthFirst) [d, m] = [m, d]; } else if ((x = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[- ]([a-z]{3})[a-z]*[-, ]+(\d{4}|\d{2})$/i))) { [, d, m, y] = x; m = MONTHS.indexOf(m.toLowerCase()) + 1; } else if ((x = s.match(/^([a-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?,? +(\d{4})$/i))) { [, m, d, y] = x; m = MONTHS.indexOf(m.toLowerCase()) + 1; } else return '';
  y = String(y).length === 2 ? '20' + y : y;
  const out = y + '-' + pad(m) + '-' + pad(d);
  return real(out) ? out : '';
}
/** Whether the dates in a column must be month first: one day above 12 tells. Otherwise the country decides. */
export function isMonthFirst(list, usual) {
  const both = list.map((v) => String(v ?? '').trim().match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/)).filter(Boolean);
  if (both.some((m) => +m[1] > 12)) return false;
  return both.some((m) => +m[2] > 12) || usual;
}
const COLUMNS = { name: /^(full |member |client |customer )?name$/, first: /^first ?name|^forename|^given/, last: /^last ?name|^surname|^family/, phone: /phone|mobile|cell|whats|tel/, email: /e-?mail/, plan: /plan|membership|package|tier|product/, start: /^start|joined|join date|from|since/, expiry: /expir|valid|end|renew|until|next (bill|pay)/, amount: /amount|price|fee|cost|rate/, payment: /payment|paid|status|balance/, notes: /note|comment/ };
/** Which column is which, by its heading. */
export function guessColumns(head) {
  const out = {}, used = new Set();
  for (const [k, re] of Object.entries(COLUMNS)) { const i = head.findIndex((h, n) => !used.has(n) && re.test(String(h).trim().toLowerCase().replace(/[_]+/g, ' '))); if (i >= 0) { out[k] = i; used.add(i); } }
  return out;
}
