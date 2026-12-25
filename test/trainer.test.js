import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanDays, packOf, plusDays, schedule, standing, unmarked, wantsReminder, weekday } from '../public/trainer-rules.js';
import { trainerDemo } from '../public/trainer.js';
import { hourNow, today } from '../src/gym.js';
import { readTime } from '../src/trainer.js';
import { act, f, get, gym, mf, post, signIn, start } from './helpers.js';

const T = today(), ago = (n) => plusDays(T, -n), on = (...dates) => dates.map(weekday);
const base = { id: 'M1', name: 'Rahul', sessions: 12, usedBefore: 0, pack: 1, days: [], time: '07:00', daysFrom: ago(30), start: ago(20), expiry: plusDays(T, 10), reminded: '' };
const S = (date, status = 'Done', more = {}) => ({ id: 'S' + date + (more.time || ''), client: 'M1', date, time: '07:00', status, pack: 1, usual: date, note: '', ...more });
const LIMITS = { remindDays: 3, lowSessions: 2 };

test('missed sessions count, cancelled ones do not, and another pack is left alone', () => {
  const p = packOf({ ...base, usedBefore: 3 }, [S(ago(5)), S(ago(4), 'Missed'), S(ago(3), 'Cancelled'), S(ago(2), 'Planned'), S(ago(9), 'Done', { pack: 0 })]);
  assert.deepEqual([p.used, p.left, p.taken.length], [5, 7, 2]);
  assert.equal(packOf({ ...base, sessions: 0 }, [S(ago(1))]).left, null);
});

test('a client is ending soon by sessions or by date, and is reminded once for each step', () => {
  const log = (n) => Array.from({ length: n }, (_, i) => S(ago(n - i)));
  const at = (n, more) => { const c = { ...base, ...more }; const k = standing(c, log(n), T, LIMITS); return [k.st, wantsReminder(c, k, T)]; };
  assert.deepEqual(at(9), ['active', false]);
  assert.deepEqual(at(10), ['soon', true]);
  assert.deepEqual(at(10, { reminded: T }), ['soon', false]);
  assert.deepEqual(at(12, { reminded: ago(3) }), ['over', true]); // reminded at 2 left, now the pack is finished
  assert.deepEqual(at(14), ['over', true]);
  assert.deepEqual(at(1, { expiry: plusDays(T, 2) }), ['soon', true]);
  assert.deepEqual(at(1, { expiry: ago(20) }), ['over', false]); // long gone
});

test('the schedule: regular days, a moved session, an extra one, and what was never marked', () => {
  const c = { ...base, days: on(T, ago(2)), daysFrom: ago(6) };
  const next = plusDays(T, 1);
  const sessions = [S(ago(2)), S(next, 'Planned', { id: 'moved', usual: T, time: '18:00' }), S(next, 'Planned', { id: 'extra', usual: '', time: '06:00' })];
  const data = { clients: [c], sessions, today: T };
  assert.deepEqual(schedule(data, T, T), []); // moved to tomorrow
  assert.deepEqual(schedule(data, next, next).map((s) => [s.id, s.n]), [['extra', 2], ['moved', 3]]);
  assert.deepEqual(unmarked(data), []);
  assert.deepEqual(unmarked({ ...data, sessions: [] }).map((s) => s.date), [ago(2)]);
  // A finished plan leaves the schedule a week after it ends.
  assert.equal(schedule({ ...data, sessions: [], clients: [{ ...c, expiry: ago(8) }] }, T, plusDays(T, 20)).length, 0);
  assert.deepEqual([cleanDays('fri, Monday;tue'), cleanDays(''), cleanDays(['Sun', 'x'])], [['Mon', 'Tue', 'Fri'], [], ['Sun']]);
  assert.deepEqual(['07:30', '7 PM', '7:05 am', 0.3125, '25:00', 'soon', ''].map(readTime), ['07:30', '19:00', '07:05', '07:30', '', '', '']);
});

const trainer = async (user) => {
  const { cookie } = await signIn(user);
  const out = await post('/api/setup', cookie, { gym: 'Arjun Fitness', whatsapp: '9876543210', type: 'trainer' });
  assert.equal(out.ok, true, out.error);
  return cookie;
};
const sheet = () => [...f.sheets.values()][0];
const add = (cookie, more) => act(cookie, 'saveClient', { newId: 'M261226-100001', name: 'Rahul', phone: '9123456789', plan: '12 sessions', start: ago(6), payment: 'Paid', days: on(T, ago(1)), time: '07:00', ...more });

test('a trainer: sign up, add a client, mark, move, undo, renew, and the sheet always agrees', async () => {
  await start();
  const cookie = await trainer();
  let d = (await act(cookie, 'getData')).data;
  assert.deepEqual([d.settings.type, d.settings.cancelHours, d.settings.lowSessions, d.sessions, d.progress, d.plans.length], ['trainer', 12, 2, [], [], 4]);
  const same = async (out) => { assert.equal(out.ok, true, out.error); assert.deepEqual(out.data, (await act(cookie, 'getData')).data); d = out.data; };
  await same(await add(cookie, { used: 9 }));
  const c = d.clients[0];
  assert.deepEqual([c.sessions, c.usedBefore, c.pack, c.days, c.time, c.daysFrom], [12, 9, 1, cleanDays(on(T, ago(1))), '07:00', T]);

  const mark = (more) => act(cookie, 'saveSession', { client: c.id, date: T, time: '07:00', usual: T, status: 'Done', ...more });
  await same(await mark({ id: 'S261226-100001' }));
  await same(await mark({ id: 'S261226-100002', status: 'Missed' })); // the same session from a second phone
  assert.deepEqual(d.sessions.map((s) => [s.id, s.status]), [['S261226-100001', 'Missed']]);
  assert.equal(typeof sheet().tabs.SessionLog.rows[1][3], 'number'); // a real date
  await same(await mark({ status: 'Planned' }));
  await same(await mark({ status: 'Planned', date: plusDays(T, 1), time: '18:00' }));
  assert.equal((await mark({ date: plusDays(T, 1) })).ok, false); // still to come
  assert.deepEqual(schedule(d, T, T), []);
  await same(await mark({ date: T, time: '07:00' }));
  for (const [i, usual] of ['', ''].entries()) await same(await mark({ id: 'S261226-20000' + i, usual, time: '1' + i + ':00' }));
  await same(await mark({ id: 'S261226-300000', usual: '', time: '20:00' }));
  assert.equal(packOf(d.clients[0], d.sessions).left, -1);

  // The extra session comes off the new pack. The old ones stay with the old pack, also when corrected.
  await same(await act(cookie, 'renewClient', c.id, '16 sessions', T, 'Pending', true));
  assert.deepEqual([d.clients[0].sessions, d.clients[0].usedBefore, d.clients[0].pack, d.clients[0].days, d.clients[0].payment], [15, 0, 2, c.days, 'Pending']);
  assert.equal(packOf(d.clients[0], d.sessions).used, 0);
  await same(await mark({ id: 'S261226-300000', usual: '', status: 'Missed', time: '20:00' }));
  assert.equal(packOf(d.clients[0], d.sessions).used, 0);

  // Editing keeps the pack. New days count from today.
  await same(await act(cookie, 'markReminded', c.id));
  await same(await act(cookie, 'saveClient', { id: c.id, name: 'Rahul V', phone: '9123456789', plan: '16 sessions', start: T, amount: 100, payment: 'Paid', days: [], time: '' }));
  assert.deepEqual([d.clients[0].sessions, d.clients[0].pack, d.clients[0].days, d.clients[0].time, d.clients[0].reminded, d.clients[0].created], [15, 2, [], '', T, T]);

  for (const bad of [{ client: 'nobody' }, { status: 'Paid' }, { date: '2026-02-30' }, { id: 'x', client: c.id, date: 'x' }]) assert.equal((await mark(bad)).ok, false, JSON.stringify(bad));
  assert.equal((await add(cookie, { newId: 'M261226-100009', time: '' })).ok, false);
});

test('progress: one entry a day, checked, and can be deleted', async () => {
  await start();
  const cookie = await trainer();
  await add(cookie);
  const save = (f) => act(cookie, 'saveProgress', { client: 'M261226-100001', date: T, ...f });
  await save({ weight: '82.46', waist: '' });
  let d = (await save({ weight: 82, waist: 36, note: '=1+1' })).data;
  assert.deepEqual(d.progress.map(({ weight, waist, note, date }) => [weight, waist, note, date]), [[82, 36, '=1+1', T]]);
  await save({ date: ago(9), weight: 84 });
  d = (await act(cookie, 'getData')).data;
  assert.deepEqual(d.progress.map((p) => p.weight), [84, 82]);
  for (const bad of [{}, { weight: 5 }, { waist: 'x' }, { weight: 80, date: plusDays(T, 1) }]) assert.equal((await save(bad)).ok, false, JSON.stringify(bad));
  d = (await act(cookie, 'deleteProgress', d.progress[0].id)).data;
  assert.deepEqual(d.progress.map((p) => p.weight), [82]);
  assert.equal((await act(cookie, 'deleteProgress', 'nope')).ok, false);
});

test('trainer settings and plans are saved, and lost tabs come back on the next save', async () => {
  await start();
  const cookie = await trainer();
  let out = await act(cookie, 'saveSettings', { gym: { from: 'Arjun Fitness', to: 'Arjun PT' }, cancelHours: { from: 12, to: 0 }, lowSessions: { from: 2, to: 3 } });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual([out.data.settings.gym, out.data.settings.cancelHours, out.data.settings.lowSessions], ['Arjun PT', 0, 3]);
  assert.equal(sheet().tabs.Settings.rows.filter((r) => r[1] === 'Arjun PT').length, 1);
  assert.deepEqual((await act(cookie, 'getData')).data, out.data);
  for (const bad of [{ cancelHours: { from: 0, to: 100 } }, { type: { from: 'trainer', to: 'gym' } }]) assert.equal((await act(cookie, 'saveSettings', bad)).ok, false);
  const plans = out.data.plans;
  out = await act(cookie, 'savePlans', [{ name: 'Couple', months: 2, price: 15000, sessions: 20 }], plans);
  assert.deepEqual(out.data.plans, [{ name: 'Couple', months: 2, price: 15000, sessions: 20 }]);
  assert.deepEqual((await act(cookie, 'getData')).data.plans, out.data.plans);
  assert.equal((await act(cookie, 'savePlans', [{ name: 'X', months: 1, price: 1, sessions: 1.5 }], out.data.plans)).ok, false);
  await add(cookie, { plan: 'Couple' });
  delete sheet().tabs.SessionLog;
  out = await act(cookie, 'getData');
  assert.equal(out.data?.settings.type ?? (await act(cookie, 'getData')).data.settings.type, 'trainer');
  out = await act(cookie, 'saveSession', { client: 'M261226-100001', date: T, time: '07:00', usual: T, status: 'Done' });
  assert.equal(out.data.sessions.length, 1);
});

test('a gym stays a gym: same tabs, and no trainer actions', async () => {
  await start();
  const cookie = await gym();
  assert.deepEqual(Object.keys(sheet().tabs), ['Clients', 'Settings', 'Plans']);
  const d = (await act(cookie, 'getData')).data;
  assert.deepEqual([d.settings.type, d.sessions, d.settings.cancelHours], ['gym', undefined, undefined]);
  for (const a of ['saveSession', 'saveProgress', 'deleteProgress']) assert.equal((await act(cookie, a, {})).error, 'Unknown action');
});

test('a trainer is alerted on days with sessions, and the email holds totals only', async () => {
  await start();
  const cookie = await trainer();
  await post('/api/push-key', cookie, {});
  await post('/api/push-on', cookie, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
  const cron = async () => {
    Object.assign(f.google_connections.get('user-g1'), { report_hour: hourNow(), last_report_date: '2026-01-01' });
    sheet().tabs.Settings.rows.find((r) => r[0].startsWith('Daily'))[1] = String(hourNow());
    await (await mf.getWorker()).scheduled({ cron: '*/10 * * * *' });
  };
  await cron();
  assert.equal(f.pushes.length, 0);
  await add(cookie);
  await cron();
  assert.equal(f.pushes.length, 1);
  const mail = f.emails.at(-1);
  assert.match(mail.text, /Sessions today: 1\nActive clients: 1/);
  assert.ok(!/Rahul|9123456789/.test(JSON.stringify(mail)));
  assert.equal((await get('/api/me', cookie)).status, 200);
});

test('what the app shows before the sheet answers is what the sheet then says', async () => {
  await start();
  const cookie = await trainer();
  let d = (await add(cookie, { used: 2 })).data;
  const demo = trainerDemo({ load() { return this.db; }, find(id) { return this.db.clients.find((c) => c.id === id); }, save() {}, out() { return this.db; } }, () => T);
  const id = d.clients[0].id;
  for (const step of [['saveSession', { id: 'S261226-400001', client: id, date: T, time: '07:00', usual: T, status: 'Done', note: '' }], ['saveSession', { id: 'S261226-400002', client: id, date: plusDays(T, 2), time: '09:30', usual: '', status: 'Planned', note: '' }],
    ['saveSession', { id: 'S261226-400001', client: id, date: T, time: '07:00', usual: T, status: 'Cancelled', note: '' }], ['saveProgress', { id: 'P261226-400003', client: id, date: T, weight: '80.25', waist: '', note: 'ok' }]]) {
    const guess = Object.assign(Object.create(demo), { db: structuredClone(d) })[step[0]](step[1]);
    d = (await act(cookie, ...step)).data;
    assert.deepEqual([guess.sessions, guess.progress], [d.sessions, d.progress], step[0]);
  }
});
