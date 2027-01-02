/**
 * Pages for the gym's own members, without a sign-in:
 *   /m/<gym>/<member>/<key>   one member's own page
 *   /join/<gym>               the joining form
 *   /in/<gym>                 check-in, from a poster at the door
 * <gym> is a random code that the owner can change. <key> is a signature only our server can make, so nobody can guess another member's page.
 * All of it is off until the owner turns it on, and nothing here ever says whether a phone number belongs to a member.
 */
import { coversDay, endOf, freeTimes, isFrozen, owing, timetable } from '../public/member-rules.js';
import { plusDays, schedule, standing } from '../public/trainer-rules.js';
import { addVisits } from './attendance.js';
import { wallClock } from './clock.js';
import { BOOK_DAYS } from './club.js';
import { b64url } from './crypto.js';
import { AppError } from './google.js';
import { cleanPhone } from './gym.js';

export const isCode = (v) => /^[a-z2-9]{12}$/.test(String(v));
export function newCode() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 letters that are not mixed up
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => abc[b % 32]).join('');
}
export async function memberKey(secret, uid, code, member) {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(['gymos-member', uid, code, member].join('|')))).slice(0, 22);
}
const OFF = 'This page is switched off. Please ask at the front desk.';
const on = (v) => { if (v !== 'Yes') throw new AppError(OFF); };
const nowOf = (sheet) => wallClock(sheet.settings.zone).slice(0, 16);

/** Turns `amount` into the owner's payment address, when there is one. */
export const payAt = (s, amount) => (s.payLink && amount > 0 ? s.payLink.replaceAll('{amount}', String(amount)) : '');

const upcoming = (sheet, c, t) => schedule(sheet.data(), t, plusDays(t, BOOK_DAYS)).filter((x) => x.client === c.id && x.status === 'Planned');
/** Free times of a trainer, day by day. The clients' names never leave the server. */
function openTimes(sheet, t) {
  const s = sheet.settings, [from, to] = s.bookHours.split(' to '), now = nowOf(sheet), all = schedule(sheet.data(), t, plusDays(t, BOOK_DAYS)).filter((x) => x.status !== 'Cancelled'), out = [];
  for (let d = t; d <= plusDays(t, BOOK_DAYS); d = plusDays(d, 1)) {
    const times = freeTimes(d, { days: s.bookDays.split(', '), from, to, mins: s.bookMins }, all.filter((x) => x.date === d), now);
    if (times.length) out.push({ date: d, times });
  }
  return out;
}

function memberPage(sheet, c) {
  const s = sheet.settings, t = sheet.today(), trainer = s.type === 'trainer', k = trainer ? standing(c, sheet.log, t, s) : null, due = c.payment === 'Paid' ? 0 : owing(c);
  const page = { kind: s.type, gym: s.gym, cur: s.cur, cc: s.cc, today: t, name: c.name, plan: c.plan, start: c.start, end: endOf(c), due, pay: payAt(s, due), rolling: !!c.rolling, frozen: isFrozen(c, t) ? c.frozenUntil : '',
    leaving: c.leaving || '', asked: c.leaveAsked || '', told: c.leaveTold || '', phone: s.ownerPhone, qr: s.qrIn === 'Yes' };
  if (k && k.total) Object.assign(page, { left: k.left, total: k.total });
  if (s.selfBook === 'Yes' && !trainer) {
    const now = nowOf(sheet);
    page.classes = timetable(sheet.classes(), sheet.bookings(), t, plusDays(t, BOOK_DAYS)).filter((x) => x.date + ' ' + x.time > now).map((x) => {
      const mine = [...x.booked, ...x.waiting].find((b) => b.client === c.id);
      return { id: x.id, name: x.name, date: x.date, time: x.time, minutes: x.minutes, free: Math.max(0, x.places - x.booked.length), mine: mine ? mine.status : '', ok: coversDay(c, x.date) };
    });
  }
  if (trainer) page.sessions = upcoming(sheet, c, t).map((x) => ({ date: x.date, time: x.time, usual: x.usual, id: x.id }));
  if (trainer && s.selfBook === 'Yes') Object.assign(page, { times: openTimes(sheet, t), notice: s.cancelHours });
  return page;
}

async function bookSession(sheet, c, { date, time }) {
  const t = sheet.today(), k = standing(c, sheet.log, t, sheet.settings);
  if (!openTimes(sheet, t).some((d) => d.date === date && d.times.includes(time))) throw new AppError('That time has just gone. Please pick another.');
  if (!coversDay(c, date)) throw new AppError('Your plan does not cover that day. Please ask your trainer.');
  if (k.total && k.left - upcoming(sheet, c, t).length <= 0) throw new AppError('All the sessions of your pack are used or booked.');
  await sheet.saveSession({ client: c.id, date, time, status: 'Planned', usual: '', note: 'Booked by the client' });
}
async function cancelSession(sheet, c, { date, id, usual }) {
  const s = upcoming(sheet, c, sheet.today()).find((x) => x.date === date && (id ? x.id === id : x.usual && x.usual === usual));
  if (!s) throw new AppError('Session not found. Please load the page again.');
  const ms = (v) => Date.parse(v.replace(' ', 'T') + ':00Z');
  if (ms(s.date + ' ' + (s.time || '00:00')) - ms(nowOf(sheet)) < sheet.settings.cancelHours * 36e5) throw new AppError(`Sessions can be cancelled here until ${sheet.settings.cancelHours} hours before. Please message your trainer.`);
  await sheet.saveSession({ id: s.id, client: c.id, date: s.date, time: s.time, usual: s.usual, status: 'Cancelled', note: 'Cancelled by the client' });
}

/** One call from a page. `member` is set only when the page's key was right. */
export async function guestCall(sheet, what, body, member) {
  const s = sheet.settings;
  if (what === 'join' || what === 'form') {
    on(s.joinForm);
    if (what === 'join') { await sheet.addRequest(body); return { done: true }; }
    return { kind: s.type, gym: s.gym, cur: s.cur, cc: s.cc, country: s.country, today: sheet.today(), waiver: s.waiver, plans: sheet.plans.map(({ name, months, price, sessions }) => ({ name, months, price, sessions })) };
  }
  if (what === 'door') { on(s.qrIn); return { gym: s.gym, cc: s.cc, kind: s.type }; }
  if (what === 'in') {
    on(s.qrIn);
    const phone = member ? '' : cleanPhone(body.phone, s.cc), all = sheet.clients();
    if (!member && (phone.length < 10 || phone.length > 15)) throw new AppError('Please enter your phone number.');
    // The same answer whether or not this number is a member's.
    for (const c of member ? [sheet.client(member)] : all.filter((x) => x.phone === phone).slice(0, 1)) await addVisits(sheet, [{ number: c.id, member: c.id, at: wallClock(s.zone) }], 'QR code');
    return member ? { done: true, name: sheet.client(member).name } : { done: true };
  }
  on(s.pages);
  if (!member) throw new AppError('This link does not work any more. Please ask for a new one.');
  const c = sheet.client(member), t = sheet.today();
  if (what === 'leave') {
    if (!c.leaving) await sheet.saveMore(c, { leaving: endOf(c) > t ? endOf(c) : t, leaveAsked: t, leaveTold: '' });
  } else if (what === 'stay') {
    if (c.leaveAsked && c.leaving >= t) await sheet.saveMore(c, { leaving: '', leaveAsked: '', leaveTold: '' });
  } else if (what === 'book' || what === 'cancel') {
    on(s.selfBook);
    if (s.type === 'trainer') await (what === 'book' ? bookSession : cancelSession)(sheet, c, body);
    else if (what === 'book') {
      const k = sheet.classes().find((x) => x.id === body.class);
      if (k && body.date + ' ' + k.time <= nowOf(sheet)) throw new AppError('That class has started.');
      await sheet.bookClass(String(body.class), body.date, c.id, true);
    } else {
      const b = sheet.bookings().find((x) => x.client === c.id && x.class === body.class && x.date === body.date && (x.status === 'Booked' || x.status === 'Waiting'));
      if (b && b.date >= t) await sheet.markBooking(b.id, 'Cancelled');
    }
  } else if (what !== 'open') throw new AppError('Unknown action');
  return memberPage(sheet, sheet.client(member));
}
