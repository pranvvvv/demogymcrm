/** Memberships that go on, joining, members' own pages, classes, booking, staff and collecting. Against the real Worker. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayName } from '../public/member-rules.js';
import { today } from '../src/clock.js';
import { addDays, addMonths, fromCell, hourNow } from '../src/gym.js';
import { act, f, get, gym, mf, post, start } from './helpers.js';

const t = today(), UK = { country: 'GB', whatsapp: '07700 900123', zone: 'Europe/London' };
const book = () => [...f.sheets.values()][0].tabs;
const set = async (cookie, changes) => { const now = (await act(cookie, 'getData')).data.settings; return act(cookie, 'saveSettings', Object.fromEntries(Object.entries(changes).map(([k, to]) => [k, { from: now[k], to }]))); };
const add = async (cookie, more = {}) => { const out = await act(cookie, 'saveClient', { name: 'Asha Rao', phone: '9000000001', plan: 'Monthly', start: t, payment: 'Paid', ...more }); assert.equal(out.ok, true, out.error); return out.data.clients.at(-1); };
const guest = (body) => post('/api/member', '', body);
const ok = (out) => { assert.equal(out.ok, true, out.error); return out.data; };
const morning = async () => { const g = f.google_connections.get('user-g1'), h = hourNow(Date.now(), g.zone); Object.assign(g, { report_hour: h, last_report_date: '2026-01-01' }); book().Settings.rows.find((r) => r[0].startsWith('Daily'))[1] = String(h); await (await mf.getWorker()).scheduled({ cron: '*/10 * * * *' }); };

test('a rolling member: unpaid again each period, and paying saves the new period in the sheet', async () => {
  await start();
  const cookie = await gym(), from = addDays(t, -40), c = await add(cookie, { start: from, rolling: true, email: 'asha@example.com' });
  assert.deepEqual([c.start, c.payment, c.owed, c.email], [addDays(addMonths(from, 1), 1), 'Pending', 1, 'asha@example.com']);
  assert.equal(fromCell(book().Clients.rows[1][6]), from); // the sheet still says what was last paid
  // Changing the name must not forget what is owed.
  const edited = ok(await act(cookie, 'saveClient', { ...c, name: 'Asha R', payment: 'Pending' })).clients[0];
  assert.deepEqual([edited.name, edited.start, edited.owed, fromCell(book().Clients.rows[1][6]), book().Clients.rows[1][8]], ['Asha R', c.start, 1, from, 'Paid']);
  const paid = ok(await act(cookie, 'markPaid', c.id)).clients[0];
  assert.deepEqual([paid.payment, paid.start, paid.owed], ['Paid', c.start, 0]);
  assert.equal(fromCell(book().Clients.rows[1][7]), c.expiry);
  const frozen = ok(await act(cookie, 'changeMember', c.id, 'freeze', { from: t, until: addDays(t, 9) })).clients[0];
  assert.deepEqual([frozen.expiry, frozen.frozenUntil], [addDays(c.expiry, 10), addDays(t, 9)]);
  assert.deepEqual(ok(await act(cookie, 'getData')).clients[0], frozen);
  assert.equal(ok(await act(cookie, 'changeMember', c.id, 'unfreeze')).clients[0].expiry, c.expiry);
  assert.equal((await act(cookie, 'changeMember', c.id, 'fly')).ok, false);
  ok(await act(cookie, 'deleteClient', c.id));
  assert.equal(book().MemberInfo.rows.length, 1); // only the heading is left
  // Somebody without any of this never gets a line there.
  await add(cookie, { name: 'Plain', phone: '9000000002' });
  assert.equal(book().MemberInfo.rows.length, 1);
});

test('bringing members in from a file', async () => {
  await start();
  const cookie = await gym();
  await add(cookie);
  const row = (n, more) => ({ name: 'Person ' + n, phone: '90000001' + String(n).padStart(2, '0'), plan: 'monthly', start: t, ...more });
  const out = ok(await act(cookie, 'importClients', [row(1, { email: 'p1@example.com', amount: '450.5' }), row(1), { name: 'asha rao', phone: '90000 00001' }, { name: 'No Phone' }, row(2, { plan: 'Old Gold', months: 6, expiry: addDays(t, 60), start: '', payment: 'Pending' }), row(3, { name: '=1+1' })]));
  assert.deepEqual(out.brought, { added: 3, twins: 2, odd: 1 });
  const [, a, b, x] = out.clients;
  assert.deepEqual([a.plan, a.amount, a.email, a.expiry, a.payment], ['Monthly', 450.5, 'p1@example.com', addMonths(t, 1), 'Paid']);
  assert.deepEqual([b.plan, b.months, b.expiry, b.payment, b.amount], ['Old Gold', 6, addDays(t, 60), 'Pending', 0]);
  assert.equal(x.name, '=1+1');
  delete out.brought;
  assert.deepEqual(ok(await act(cookie, 'getData')), out);
  assert.equal((await act(cookie, 'importClients', Array(101).fill(row(1)))).ok, false);
});

test('the joining form: off until switched on, signed, and turned into a member', async () => {
  await start();
  const cookie = await gym(), { code } = ok(await post('/api/links', cookie, {}));
  const ask = { code, do: 'join', name: 'New Person', phone: '90000 00009', email: 'n@example.com', plan: 'Monthly', start: t, agree: true, signed: 'New Person', contact: 'Mum', contactPhone: '9000000010' };
  assert.match((await guest(ask)).error, /switched off/);
  ok(await set(cookie, { joinForm: 'Yes', waiver: 'I train at my own risk.' }));
  const form = ok(await guest({ code, do: 'form' }));
  assert.deepEqual([form.gym, form.waiver, form.plans.length], ['Iron Pulse', 'I train at my own risk.', 4]);
  for (const bad of [{ agree: false }, { signed: '' }, { phone: '12' }, { plan: 'Gold' }, { start: addDays(t, -1) }, { email: 'nope' }]) assert.equal((await guest({ ...ask, ...bad })).ok, false, JSON.stringify(bad));
  assert.deepEqual(ok(await guest(ask)), { done: true });
  ok(await guest(ask)); // pressed twice
  const { requests } = ok(await act(cookie, 'getData'));
  assert.equal(requests.length, 1);
  assert.equal(book().JoinRequests.rows[1][12], book().Waivers.rows[1][0]); // which wording was signed
  const c = ok(await act(cookie, 'saveClient', { name: 'New Person', phone: '9000000009', plan: 'Monthly', start: t, payment: 'Pending', join: requests[0].id })).clients[0];
  assert.equal(c.waiver, t);
  assert.deepEqual(book().JoinRequests.rows[1].slice(14), ['Added', c.id]);
  assert.equal(ok(await act(cookie, 'getData')).requests, undefined);
  // A wrong or replaced code opens nothing.
  assert.equal((await guest({ code: 'aaaaaaaaaaaa', do: 'form' })).status, 404);
  const fresh = ok(await post('/api/links', cookie, { fresh: true }));
  assert.equal((await guest({ code, do: 'form' })).status, 404);
  ok(await guest({ code: fresh.code, do: 'form' }));
});

test("a member's own page shows only them, and lets them leave", async () => {
  await start();
  const cookie = await gym(undefined, UK), c = await add(cookie, { phone: '07700900001', rolling: true }), other = await add(cookie, { name: 'Bo Other', phone: '07700900002' });
  const { code, key } = ok(await post('/api/links', cookie, { member: c.id }));
  const mine = { code, member: c.id, key };
  assert.match((await guest({ ...mine, do: 'open' })).error, /switched off/);
  ok(await set(cookie, { pages: 'Yes', payLink: 'https://pay.example.com/me?a={amount}' }));
  const page = ok(await guest({ ...mine, do: 'open' }));
  assert.deepEqual([page.name, page.due, page.rolling, page.end], ['Asha Rao', 0, true, c.expiry]);
  assert.ok(!JSON.stringify(page).includes('Bo Other') && !JSON.stringify(page).includes('owner@'));
  for (const bad of [{ member: other.id }, { key: 'x' }, { key: '' }]) assert.match((await guest({ ...mine, ...bad, do: 'open' })).error, /does not work any more/);
  const gone = ok(await guest({ ...mine, do: 'leave' }));
  assert.deepEqual([gone.leaving, gone.asked], [c.expiry, today(Date.now(), 'Europe/London')]);
  assert.equal(ok(await act(cookie, 'changeMember', c.id, 'told')).clients[0].leaveTold, gone.asked);
  assert.equal(ok(await guest({ ...mine, do: 'stay' })).leaving, '');
  // The plan of the gym ended: the page says nothing about why.
  f.subscriptions.get('user-g1').trial_ends_at = '2026-01-01T00:00:00Z';
  await get('/api/me', cookie);
  assert.match((await guest({ ...mine, do: 'open' })).error, /not available right now/);
});

test('checking in from the poster never says who is a member', async () => {
  await start();
  const cookie = await gym(), c = await add(cookie), { code, key } = ok(await post('/api/links', cookie, { member: c.id }));
  ok(await set(cookie, { qrIn: 'Yes' }));
  const a = await guest({ code, do: 'in', phone: '90000 00001' }), b = await guest({ code, do: 'in', phone: '9000000077' });
  assert.deepEqual(a, b);
  const seen = ok(await post('/api/attendance', cookie, { do: 'list' }));
  assert.deepEqual(seen.visits.map((v) => [v.member, v.name]), [[c.id, 'Asha Rao']]);
  assert.equal(ok(await guest({ code, do: 'in', member: c.id, key })).name, 'Asha Rao');
  assert.equal(ok(await post('/api/attendance', cookie, { do: 'list' })).visits.length, 1); // within a minute: one visit
});

test('classes: places, a waiting list that moves up, and members booking themselves', async () => {
  await start();
  const cookie = await gym(), a = await add(cookie), b = await add(cookie, { name: 'Bo', phone: '9000000002' }), day = addDays(t, 2);
  const made = ok(await act(cookie, 'saveClass', { name: 'Spin', day: dayName(day), time: '18:00', minutes: 45, places: 1 })).classes[0];
  ok(await set(cookie, { pages: 'Yes', selfBook: 'Yes' }));
  const as = async (c) => ({ ...ok(await post('/api/links', cookie, { member: c.id })), member: c.id });
  const pa = await as(a), pb = await as(b), at = { class: made.id, date: day };
  const mine = (page) => page.classes.find((x) => x.date === day);
  assert.equal(mine(ok(await guest({ ...pa, do: 'book', ...at }))).mine, 'Booked');
  assert.deepEqual([mine(ok(await guest({ ...pb, do: 'book', ...at }))).mine, mine(ok(await guest({ ...pb, do: 'open' }))).free], ['Waiting', 0]);
  ok(await guest({ ...pb, do: 'book', ...at })); // twice is once
  ok(await guest({ ...pa, do: 'cancel', ...at }));
  const d = ok(await act(cookie, 'getData'));
  assert.deepEqual(d.bookings.map((x) => [x.name, x.status]), [['Bo', 'Booked']]);
  assert.match((await guest({ ...pa, do: 'book', class: made.id, date: addDays(day, 1) })).error, /not on that day/);
  assert.equal((await guest({ ...pa, do: 'book', class: made.id, date: addDays(day, 70) })).ok, false);
  assert.match((await act(cookie, 'saveClass', { ...made, time: '19:00' })).error, /People have booked/);
  assert.equal(ok(await act(cookie, 'saveClass', { ...made, places: 2 })).classes[0].places, 2);
  const after = ok(await act(cookie, 'stopClass', made.id));
  assert.equal(after.bookings.length, 0);
});

test("a trainer's client books and cancels within the rules", async () => {
  await start();
  const cookie = await gym(undefined, { type: 'trainer' });
  ok(await set(cookie, { pages: 'Yes', selfBook: 'Yes', bookDays: 'Mon, Tue, Wed, Thu, Fri, Sat, Sun', bookHours: '07:00 to 10:00' }));
  const day = addDays(t, 2), c = await add(cookie, { plan: '12 sessions', used: 10 }), d = await add(cookie, { name: 'Dee', phone: '9000000002', plan: '12 sessions', days: [dayName(day)], time: '08:00' });
  const page = { ...ok(await post('/api/links', cookie, { member: c.id })), member: c.id }, times = (p) => (p.times.find((x) => x.date === day) || {}).times;
  const first = ok(await guest({ ...page, do: 'open' }));
  assert.deepEqual(times(first), ['07:00', '09:00']); // Dee has eight o'clock, and is not named
  assert.ok(!JSON.stringify(first).includes('Dee'));
  const booked = ok(await guest({ ...page, do: 'book', date: day, time: '07:00' }));
  assert.deepEqual([times(booked), booked.sessions.map((s) => s.date + s.time)], [['09:00'], [day + '07:00']]);
  assert.match((await guest({ ...page, do: 'book', date: day, time: '07:00' })).error, /just gone/);
  ok(await guest({ ...page, do: 'book', date: addDays(day, 1), time: '07:00' }));
  assert.match((await guest({ ...page, do: 'book', date: addDays(day, 1), time: '09:00' })).error, /used or booked/);
  const s = booked.sessions[0];
  ok(await set(cookie, { cancelHours: 72 }));
  assert.match((await guest({ ...page, do: 'cancel', date: s.date, id: s.id })).error, /72 hours/);
  ok(await set(cookie, { cancelHours: 12 }));
  assert.equal(ok(await guest({ ...page, do: 'cancel', date: s.date, id: s.id })).sessions.length, 1);
  assert.equal(d.name, 'Dee');
});

test('staff sign in with their own Google account, and only the owner decides', async () => {
  await start();
  const cookie = await gym(), c = await add(cookie);
  const staffIn = async (email) => {
    f.nextUser = { sub: 's-' + email, email, name: 'Helper' };
    let res = await get('/auth/google?staff');
    const to = new URL(res.headers.get('location'));
    assert.equal(to.searchParams.get('scope'), 'openid email profile');
    const jar = (r) => r.headers.getSetCookie().map((x) => x.split(';')[0]).filter((x) => !x.endsWith('=')).join('; ');
    const back = new URL(f.approve(to.href));
    res = await get(back.pathname + back.search, jar(res));
    return { to: res.headers.get('location'), cookie: jar(res) };
  };
  assert.equal((await staffIn('helper@example.com')).to, '/?error=staff');
  ok(await post('/api/staff', cookie, { do: 'add', email: 'Helper@Example.com', name: 'Sam' }));
  const s = await staffIn('helper@example.com');
  assert.equal(s.to, '/app');
  assert.equal(f.profiles.size, 1); // no account was made for them
  const me = (await (await get('/api/me', s.cookie)).json()).data;
  assert.deepEqual([me.staff, me.name, me.sheetUrl, me.admin, me.gym], [true, 'Sam', null, undefined, 'Iron Pulse']);
  ok(await act(s.cookie, 'markPaid', c.id));
  for (const [action, ...args] of [['deleteClient', c.id], ['savePlans', [], []], ['saveSettings', {}], ['importClients', []], ['stopClass', 'x']]) assert.match((await act(s.cookie, action, ...args)).error, /Only the owner/);
  for (const path of ['/api/staff', '/api/setup', '/api/use-sheet', '/api/picker-token', '/api/pay/order', '/api/collect', '/api/push-key', '/api/admin/do']) assert.equal((await post(path, s.cookie, { do: 'list' })).status, 403, path);
  assert.match((await post('/api/attendance', s.cookie, { do: 'remove', serial: 'X' })).error, /Only the owner/);
  assert.equal((await get('/admin', s.cookie)).headers.get('location'), '/auth/google?next=admin');
  ok(await post('/api/staff', cookie, { do: 'remove', email: 'helper@example.com' }));
  assert.equal((await act(s.cookie, 'getData')).code, 'signed_out'); // out at once
});

test('collecting with the gym\'s own Stripe or GoCardless, only when switched on', async () => {
  await start();
  let cookie = await gym(undefined, UK);
  assert.match((await post('/api/collect', cookie, { do: 'status' })).error, /not switched on/);
  await start({ COLLECT: 'on' });
  cookie = await gym(undefined, UK);
  const from = addDays(t, -40), c = await add(cookie, { phone: '07700900001', rolling: true, start: from, amount: 30 });
  const job = (body) => post('/api/collect', cookie, body);
  assert.equal((await job({ do: 'connect', by: 'stripe', key: 'pk_live_public12345' })).ok, false);
  assert.match((await job({ do: 'connect', by: 'stripe', key: 'rk_test_wrongkey1234' })).error, /did not accept/);
  assert.deepEqual(ok(await job({ do: 'connect', by: 'stripe', key: 'rk_test_goodkey1234' })), { by: 'stripe', test: true });
  assert.equal(ok(await job({ do: 'start', member: c.id })).url, 'https://checkout.stripe.com/c/1');
  const sent = f.stripe.find(([m, p]) => m === 'POST' && p === '/v1/checkout/sessions')[2];
  assert.deepEqual([sent['line_items[0][price_data][unit_amount]'], sent['line_items[0][price_data][currency]'], sent['subscription_data[trial_end]']], ['3000', 'gbp', undefined]);
  f.stripeSays = { '/v1/checkout/sessions/cs_test_1': { status: 'complete', subscription: 'sub_1' }, '/v1/subscriptions/sub_1': { status: 'active', current_period_end: Date.parse(addDays(c.expiry, 1)) / 1000, items: { data: [{ price: { unit_amount: 3000 } }] }, latest_invoice: { status: 'paid', amount_paid: 3000, created: Math.floor(Date.now() / 1000) } } };
  await morning();
  const now = ok(await act(cookie, 'getData')).clients[0];
  assert.deepEqual([now.payment, now.autoRef, now.autoState], ['Paid', 'sub_1', 'Active']);
  // A freeze moves the next charge.
  ok(await act(cookie, 'changeMember', c.id, 'freeze', { from: t, until: addDays(t, 20) }));
  ok(await job({ do: 'check', member: c.id }));
  assert.ok(f.stripe.some(([m, p, b]) => m === 'POST' && p === '/v1/subscriptions/sub_1' && b.trial_end));
  ok(await act(cookie, 'changeMember', c.id, 'leave', { on: addDays(t, 30) }));
  ok(await job({ do: 'check', member: c.id }));
  assert.ok(f.stripe.some(([m, p]) => m === 'DELETE' && p === '/v1/subscriptions/sub_1'));
  // Direct Debit.
  const e = await add(cookie, { name: 'Ed', phone: '07700900003', rolling: true, amount: 25 });
  ok(await job({ do: 'connect', by: 'gocardless', key: 'sandbox_goodtoken1234' }));
  assert.match(ok(await job({ do: 'start', member: e.id })).url, /gocardless/);
  f.gcSays = { '/billing_requests/BRQ1': { billing_requests: { status: 'fulfilled', mandate_request: { links: { mandate: 'MD1' } } } } };
  ok(await job({ do: 'check', member: e.id }));
  const sub = f.gc.find(([, p]) => p === '/subscriptions')[2].subscriptions;
  assert.deepEqual([sub.amount, sub.currency, sub.links.mandate, sub.start_date], [2500, 'GBP', 'MD1', addDays(e.expiry, 1)]);
  assert.equal(JSON.stringify(ok(await act(cookie, 'getData'))).includes('goodtoken'), false);
});

test('reminders to members go by email only when both switches are on', async () => {
  for (const [env, own, want] of [[{}, 'Yes', 0], [{ AUTO_EMAIL: 'on' }, 'No', 0], [{ AUTO_EMAIL: 'on' }, 'Yes', 1]]) {
    await start(env);
    const cookie = await gym(), from = Array.from({ length: 10 }, (_, i) => addDays(t, i - 34)).find((d) => addMonths(d, 1) >= t);
    await add(cookie, { start: from, email: 'asha@example.com' });
    await add(cookie, { name: 'No Mail', phone: '9000000002', start: from });
    ok(await set(cookie, { autoEmail: own, payLink: 'https://pay.example.com/{amount}' }));
    await morning(); await morning();
    assert.equal(f.emails.length, want);
    if (want) assert.ok(f.emails[0].to[0] === 'asha@example.com' && f.emails[0].reply_to === 'owner@example.com' && f.emails[0].text.includes('https://pay.example.com/1000'));
  }
});

