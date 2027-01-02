/**
 * How a trainer's sessions are counted. Used by both the app and the server, so the two can never disagree.
 * A session is { id, client, date, time, status, pack, usual, note }.
 *   status  'Planned', 'Done', 'Missed' (counts as used) or 'Cancelled' (does not count)
 *   pack    which of the client's packs it was taken from: 1, 2, 3...
 *   usual   the regular day this session stands for. Empty for an extra session.
 * Regular sessions that nobody has touched yet are not saved anywhere: they are worked out from the client's days and time.
 */
import { endOf, isFrozen, noRenewal, rollingDue } from './member-rules.js';
export const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const STATUSES = ['Planned', 'Done', 'Missed', 'Cancelled'];
/** A regular session that was never marked is asked about for this many days. */
export const ASK_DAYS = 7;
/** Clients often keep training for a few days before they renew, so their sessions stay on the schedule this long. */
export const GRACE_DAYS = 7;

const at = (s) => Date.UTC(+s.slice(0, 4), s.slice(5, 7) - 1, +s.slice(8, 10));
export const plusDays = (s, n) => new Date(at(s) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((at(b) - at(a)) / 864e5);
export const weekday = (s) => WEEK[(new Date(at(s)).getUTCDay() + 6) % 7];
export const cleanDays = (v) => WEEK.filter((d) => (Array.isArray(v) ? v : String(v ?? '').split(/[^A-Za-z]+/)).some((x) => String(x).slice(0, 3).toLowerCase() === d.toLowerCase()));
export const counts = (s) => s.status === 'Done' || s.status === 'Missed';
const order = (a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99'));

/** Where a client stands in their pack. `left` is null when the plan has no session count, and below zero when they trained past the pack. */
export function packOf(c, sessions) {
  const taken = sessions.filter((s) => s.client === c.id && s.pack === c.pack && counts(s)).sort(order);
  const used = c.usedBefore + taken.length, total = c.sessions || 0;
  return { taken, used, total, left: total ? total - used : null };
}

/** 'over' has ended, 'soon' is about to end. `since` is the day it got there, so one reminder is enough for each step. */
export function standing(c, sessions, today, { remindDays, lowSessions }) {
  const p = packOf(c, sessions), days = c.expiry ? daysBetween(today, c.expiry) : -9999;
  const reached = (n) => { const s = p.taken[n - c.usedBefore - 1]; return s ? s.date : c.start; };
  const windowOpens = c.expiry ? plusDays(c.expiry, -remindDays) : c.start;
  let st = 'active', since = '';
  // Plans that go on by themselves, freezes and people who are leaving are never asked to renew, see member-rules.js.
  if (noRenewal(c, today)) {
    const gone = endOf(c) < today, st = gone ? 'over' : isFrozen(c, today) ? 'frozen' : 'active';
    const last = sessions.filter((s) => s.client === c.id && s.status === 'Done' && s.date <= today).map((s) => s.date).sort().pop() || '';
    return { ...p, days: daysBetween(today, endOf(c)), st, since: gone ? plusDays(endOf(c), 1) : '', last };
  }
  if (days < 0) { st = 'over'; since = c.expiry ? plusDays(c.expiry, 1) : c.start; } else if (p.total && p.left <= 0) { st = 'over'; since = reached(p.total); } else if (p.total && p.left <= lowSessions) {
    st = 'soon'; since = reached(p.total - lowSessions);
  }
  if (st === 'active' && days <= remindDays) { st = 'soon'; since = windowOpens; }
  const last = sessions.filter((s) => s.client === c.id && s.status === 'Done' && s.date <= today).map((s) => s.date).sort().pop() || '';
  return { ...p, days, st, since, last };
}
/** Pack about to end or just ended, and not reminded since. Old endings are left alone. */
export const wantsReminder = (c, k, today) => rollingDue(c, today) ?? ((k.st === 'soon' || (k.st === 'over' && daysBetween(k.since, today) <= GRACE_DAYS)) && !(c.reminded && c.reminded >= k.since));

/**
 * Every session from `from` to `to`, in order, each with its number in the pack (`n`).
 * Sessions still to come are numbered as if they all happen, so the last one of a pack can be seen coming.
 */
export function schedule({ clients, sessions, today }, from, to) {
  const out = [], begin = plusDays(today, -ASK_DAYS) < from ? plusDays(today, -ASK_DAYS) : from;
  for (const c of clients) {
    const mine = sessions.filter((s) => s.client === c.id), settled = new Set(mine.map((s) => s.usual).filter(Boolean));
    const all = mine.filter((s) => s.date >= begin && s.date <= to).map((s) => ({ ...s }));
    const days = cleanDays(c.days);
    const first = c.daysFrom > begin ? c.daysFrom : begin, stop = c.leaving && endOf(c) === c.leaving ? c.leaving : c.rolling || !c.expiry ? to : plusDays(c.expiry, GRACE_DAYS), last = stop < to ? stop : to;
    if (days.length) for (let d = first; d <= last; d = plusDays(d, 1)) {
      if (days.includes(weekday(d)) && !settled.has(d) && !isFrozen(c, d)) all.push({ id: '', client: c.id, date: d, time: c.time, status: 'Planned', pack: c.pack, usual: d, note: '' });
    }
    const { taken, used } = packOf(c, sessions);
    let next = used;
    for (const s of all.sort(order)) {
      if (counts(s)) { const i = taken.findIndex((t) => t.id === s.id); s.n = i < 0 ? 0 : c.usedBefore + i + 1; } else if (s.status === 'Planned') s.n = ++next;
      if (s.date >= from) out.push(s);
    }
  }
  return out.sort(order);
}
/** Regular or planned sessions of the last few days that were never marked. */
export const unmarked = (data) => schedule(data, plusDays(data.today, -ASK_DAYS), plusDays(data.today, -1)).filter((s) => s.status === 'Planned');
