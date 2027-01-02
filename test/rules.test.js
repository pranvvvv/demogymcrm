/** The rules the app and the server share: rolling memberships, freezes, notices, free times and reading a file of members. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coversDay, freeTimes, guessColumns, isMonthFirst, lastDay, memberChange, noticeDue, owing, readDate, readTable, rolled, rollingDue, showWeight, timetable, toKg } from '../public/member-rules.js';
import { schedule, standing } from '../public/trainer-rules.js';
import { addMonths } from '../src/gym.js';

const member = { id: 'M1', name: 'A', start: '2027-01-31', expiry: '2027-02-28', months: 1, amount: 30, payment: 'Paid', rolling: true, created: '2027-01-31', reminded: '' };
const change = (c, what, a, t) => { const { expiry, more } = memberChange(c, what, a, t); return { ...c, ...(expiry ? { expiry } : {}), ...more }; };

test('a rolling member moves on by whole months and keeps the day they started on', () => {
  for (let i = 0; i < 400; i++) { const s = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10); for (const n of [1, 3, 12]) assert.equal(lastDay(s, n), addMonths(s, n)); }
  assert.deepEqual([rolled(member, '2027-02-28').start, rolled(member, '2027-02-28').owed], ['2027-01-31', 0]);
  const march = rolled(member, '2027-03-01');
  assert.deepEqual([march.start, march.expiry, march.payment, march.owed], ['2027-03-01', '2027-03-30', 'Pending', 1]);
  const may = rolled(member, '2027-05-10'); // three periods went by unpaid
  assert.deepEqual([may.start, may.expiry, may.owed, owing(may)], ['2027-05-01', '2027-05-30', 3, 90]);
  assert.deepEqual(rolled({ ...member, rolling: undefined }, '2027-05-10').expiry, '2027-02-28');
  assert.equal(rolled({ ...member, leaving: '2027-02-28' }, '2027-05-10').expiry, '2027-02-28');
  assert.equal(rollingDue(march, '2027-03-01'), true);
  assert.equal(rollingDue({ ...march, reminded: '2027-03-02' }, '2027-03-05'), false);
  assert.equal(rollingDue({ ...member, rolling: undefined }, '2027-03-01'), null);
});

test('a freeze moves the end date, and coming back early gives the rest back', () => {
  const t = '2027-02-10', c = change(member, 'freeze', { from: '2027-02-10', until: '2027-02-19' }, t);
  assert.deepEqual([c.expiry, c.anchor], ['2027-03-10', '2027-03-11']);
  assert.equal(coversDay(c, '2027-02-15'), false);
  assert.equal(coversDay(c, '2027-02-20'), true);
  assert.deepEqual([rolled(c, '2027-03-11').start, rolled(c, '2027-03-11').expiry], ['2027-03-11', '2027-04-10']);
  const back = change(c, 'unfreeze', {}, '2027-02-15'); // five days frozen, five given back
  assert.deepEqual([back.expiry, back.frozenUntil], ['2027-03-05', '2027-02-14']);
  const never = change(c, 'unfreeze', {}, t);
  assert.deepEqual([never.expiry, never.frozenFrom], [member.expiry, '']);
  for (const bad of [{ from: '2027-02-10', until: '2027-02-09' }, { from: '2027-03-05', until: '2027-03-09' }, { from: 'x', until: '2027-02-19' }, { from: '2027-02-10', until: '2029-02-19' }]) assert.throws(() => memberChange(member, 'freeze', bad, t));
  assert.throws(() => memberChange(c, 'freeze', { from: t, until: t }, t), /End the freeze/);
  assert.throws(() => memberChange({ ...member, owed: 2 }, 'freeze', { from: t, until: t }, t), /owe more/);
});

test('UK notices: about every six months, or a month before a yearly plan starts again', () => {
  const c = { ...member, start: '2027-01-01', expiry: '2027-01-31', created: '2027-01-01' };
  assert.equal(noticeDue(c, '2027-06-10'), '');
  assert.equal(noticeDue(c, '2027-06-20'), '2027-06-30');
  assert.equal(noticeDue({ ...c, noticed: '2027-06-20' }, '2027-07-20'), '');
  const year = { ...c, months: 12, expiry: '2027-12-31' };
  assert.deepEqual([noticeDue(year, '2027-11-30'), noticeDue(year, '2027-12-01'), noticeDue({ ...year, noticed: '2027-12-02' }, '2027-12-20')], ['', '2027-12-01', '']);
  assert.equal(noticeDue({ ...c, leaving: '2027-06-30' }, '2027-06-20'), '');
});

test('a trainer is never told to renew a client whose plan goes on, is frozen or ends', () => {
  const c = { ...member, sessions: 0, usedBefore: 0, pack: 1, days: ['Mon', 'Wed'], time: '07:00', daysFrom: '2027-01-31' }, rules = { remindDays: 3, lowSessions: 2 };
  assert.equal(standing(c, [], '2027-02-27', rules).st, 'active');
  const frozen = change(c, 'freeze', { from: '2027-02-08', until: '2027-02-14' }, '2027-02-08');
  assert.equal(standing(frozen, [], '2027-02-10', rules).st, 'frozen');
  const days = (x, a, b) => schedule({ clients: [x], sessions: [], today: a }, a, b).map((s) => s.date);
  assert.deepEqual(days(frozen, '2027-02-08', '2027-02-17'), ['2027-02-15', '2027-02-17']);
  assert.deepEqual(days({ ...c, leaving: '2027-02-10' }, '2027-02-08', '2027-02-17'), ['2027-02-08', '2027-02-10']);
});

test('pounds come back as they were typed', () => {
  for (let lb = 80; lb < 400; lb += 0.1) { const v = Math.round(lb * 10) / 10; assert.equal(showWeight(toKg(v, 'lb'), 'lb'), v); }
  assert.deepEqual([toKg('', 'lb'), toKg('80.5', 'kg'), showWeight(80.5, 'kg')], ['', 80.5, 80.5]);
});

test('classes and free times', () => {
  const k = { id: 'C1', name: 'Spin', day: 'Mon', time: '18:00', places: 1, from: '2027-01-01', until: '2027-01-12' }, b = [{ class: 'C1', date: '2027-01-11', client: 'M1', status: 'Booked' }, { class: 'C1', date: '2027-01-11', client: 'M2', status: 'Waiting' }];
  const t = timetable([k], b, '2027-01-04', '2027-01-20');
  assert.deepEqual(t.map((x) => [x.date, x.booked.length, x.waiting.length]), [['2027-01-04', 0, 0], ['2027-01-11', 1, 1]]);
  const open = { days: ['Mon'], from: '07:00', to: '10:00', mins: 60 };
  assert.deepEqual(freeTimes('2027-01-11', open, [{ time: '08:30' }], '2027-01-10 12:00'), ['07:00']);
  assert.deepEqual(freeTimes('2027-01-11', open, [], '2027-01-11 07:30'), ['08:00', '09:00']);
  assert.deepEqual(freeTimes('2027-01-12', open, [], '2027-01-10 12:00'), []);
});

test('a file of members: separators, quotes, headings and dates', () => {
  assert.deepEqual(readTable('\uFEFFName;Phone\r\n"Lee; ""Al""";1\r\n\r\nB;2'), [['Name', 'Phone'], ['Lee; "Al"', '1'], ['B', '2']]);
  assert.deepEqual(readTable('Name\tPhone\nA, B\t1'), [['Name', 'Phone'], ['A, B', '1']]);
  assert.deepEqual(guessColumns(['First Name', 'Last Name', 'Mobile Phone', 'Email Address', 'Membership', 'Start Date', 'Expiration Date', 'Price']), { first: 0, last: 1, phone: 2, email: 3, plan: 4, start: 5, expiry: 6, amount: 7 });
  for (const [v, us, want] of [['31/12/2026', false, '2026-12-31'], ['12/31/2026', true, '2026-12-31'], ['2026-12-31', true, '2026-12-31'], ['31 Dec 2026', true, '2026-12-31'], ['December 31, 2026', false, '2026-12-31'], ['1/2/27', false, '2027-02-01'], ['1/2/27', true, '2027-01-02'], ['31/02/2026', false, ''], ['soon', false, '']]) assert.equal(readDate(v, us), want, v);
  assert.deepEqual([isMonthFirst(['01/02/2027', '13/02/2027'], true), isMonthFirst(['01/02/2027', '02/13/2027'], false), isMonthFirst(['01/02/2027'], true)], [false, true, true]);
});
