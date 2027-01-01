import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { trialEmail } from '../src/report.js';
import { ORIGIN, act, f, get, gym, mf, post, signIn, start } from './helpers.js';

const LIVE = { RAZORPAY_KEY_ID: 'rzp_live_k', RAZORPAY_KEY_SECRET: 'ks', RAZORPAY_WEBHOOK_SECRET: 'ws' };
const ADMIN = { sub: 'boss', email: 'pranavdevlpr18@gmail.com', name: 'Pranav' };
const open = async (keys) => { await start(keys); f.razorpayKeys = keys.RAZORPAY_KEY_ID + ':' + keys.RAZORPAY_KEY_SECRET; };
const me = async (cookie) => (await (await get('/api/me', cookie)).json()).data;
const order = (cookie, plan = 'quarterly') => post('/api/pay/order', cookie, { plan });
const check = (cookie, id) => post('/api/pay/check', cookie, { order: id });
const payFor = (id, status = 'captured', more = {}) => { const p = { id: 'pay_' + (f.payments.length + 1), order_id: id, status, amount: f.orders.get(id).amount, currency: 'INR', ...more }; f.payments.push(p); return p; };
const saved = () => f.rpc.filter(([n]) => n === 'add_payment').map(([, a]) => a);
const hook = (body, secret = 'ws') => { const text = JSON.stringify(body); return mf.dispatchFetch(ORIGIN + '/api/razorpay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': createHmac('sha256', secret).update(text).digest('hex') }, body: text }); };
const event = (id) => ({ event: 'payment.captured', payload: { payment: { entity: { order_id: id } } } });

test('an owner whose trial is over pays and gets back in', async () => {
  await open(LIVE);
  const cookie = await gym(), sub = f.subscriptions.get('user-g1');
  sub.trial_ends_at = new Date(Date.now() - 864e5).toISOString();
  assert.equal((await me(cookie)).billing, true);
  const o = (await order(cookie)).data;
  assert.deepEqual([o.key, o.amount, o.plan], ['rzp_live_k', 199900, '3 months']);
  assert.ok(!JSON.stringify(o).includes('ks"'));
  assert.deepEqual((await check(cookie, o.order)).data, { paid: false }); // closed the window without paying
  payFor(o.order, 'failed');
  assert.deepEqual((await check(cookie, o.order)).data, { paid: false });
  assert.equal((await act(cookie, 'getData')).status, 402);
  const p = payFor(o.order);
  sub.paid_until = new Date(Date.now() + 90 * 864e5).toISOString(); sub.plan = 'quarterly'; // what add_payment does
  assert.deepEqual((await check(cookie, o.order)).data, { paid: true });
  const a = saved()[0];
  assert.deepEqual([a.p_user, a.p_plan, a.p_months, a.p_amount_paise, a.p_provider, a.p_ref], ['user-g1', 'quarterly', 3, 199900, 'Razorpay', p.id]);
  assert.equal((await act(cookie, 'getData')).status, 200);
});

test('nobody gets a plan they did not pay for', async () => {
  await open(LIVE);
  const cookie = await gym();
  assert.equal((await order(cookie, 'forever')).status, 400);
  assert.equal((await order('', 'monthly')).status, 401);
  const o = (await order(cookie, 'monthly')).data.order;
  payFor(o, 'captured', { amount: 100 }); // too little
  assert.equal((await check(cookie, o)).data.paid, false);
  f.payments.length = 0; payFor(o, 'refunded');
  assert.equal((await check(cookie, o)).data.paid, false);
  f.payments.length = 0; payFor(o);
  const other = await gym({ sub: 'g2', email: 'two@example.com', name: 'Two' });
  assert.equal((await check(other, o)).status, 400); // someone else's order
  for (const bad of ['order_Nope000001', '../payments', undefined]) assert.equal((await check(cookie, bad)).ok, false);
  f.orders.set('order_Other00001', { id: 'order_Other00001', amount: 100, notes: [] }); // sold elsewhere with the same Razorpay account
  assert.equal((await check(cookie, 'order_Other00001')).data.paid, false);
  f.subscriptions.get('user-g1').blocked_at = new Date().toISOString();
  assert.match((await order(cookie)).error, /paused/);
  assert.equal(saved().length, 0);
});

test('the webhook opens the plan when the app was closed, and only Razorpay can call it', async () => {
  await open(LIVE);
  const cookie = await gym(), o = (await order(cookie, 'yearly')).data.order;
  const p = payFor(o, 'authorized');
  assert.equal((await hook(event(o), 'wrong')).status, 400);
  assert.equal((await mf.dispatchFetch(ORIGIN + '/api/razorpay', { method: 'POST', body: '{}' })).status, 400);
  assert.equal(saved().length, 0);
  f.razorpayDown = true;
  assert.equal((await hook(event(o))).status, 500); // Razorpay tries again later
  f.razorpayDown = false;
  assert.equal((await hook(event(o))).status, 200);
  assert.equal(p.status, 'captured'); // money that was only held is taken
  assert.equal((await hook(event(o))).status, 200);
  assert.deepEqual(saved().map((a) => [a.p_ref, a.p_months, a.p_amount_paise]), [[p.id, 12, 799900], [p.id, 12, 799900]]); // the database saves one ID once
  assert.equal((await hook({ event: 'payment.captured', payload: { payment: { entity: { order_id: null } } } })).status, 200);
  for (const t of ['profiles', 'subscriptions', 'google_connections']) f[t].delete('user-g1');
  assert.equal((await hook(event(o))).status, 200);
  assert.ok(f.rpc.some(([n, a]) => n === 'log_error' && /no longer exists/.test(a.p_message)));
});

test('a huge upload is refused before it is read', async () => {
  await open(LIVE);
  const cookie = await gym(), big = 'x'.repeat(300_000);
  assert.equal((await mf.dispatchFetch(ORIGIN + '/api/razorpay', { method: 'POST', body: big })).status, 413);
  assert.equal((await post('/api/setup', cookie, { gym: big })).status, 413);
  const chunks = new ReadableStream({ start(c) { for (let i = 0; i < 30; i++) c.enqueue(new TextEncoder().encode(big.slice(0, 10_000))); c.close(); } }); // no length given
  assert.equal((await mf.dispatchFetch(ORIGIN + '/api/razorpay', { method: 'POST', body: chunks, duplex: 'half' })).status, 413);
  const res = await get('/api/health');
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});

test('with test keys only the admin can pay, and live keys wait for the webhook', async () => {
  await open({ ...LIVE, RAZORPAY_KEY_ID: 'rzp_test_k' });
  const owner = await gym();
  assert.equal((await me(owner)).billing, false);
  assert.match((await order(owner)).error, /not open yet/);
  const boss = (await signIn(ADMIN)).cookie;
  assert.equal((await me(boss)).billing, true);
  const o = (await order(boss, 'monthly')).data.order; payFor(o);
  assert.equal((await check(boss, o)).data.paid, true);
  assert.equal(saved()[0].p_provider, 'Razorpay test');
  assert.equal((await (await get('/api/admin/data', boss)).json()).data.setup.payments, 'test');

  await open({ RAZORPAY_KEY_ID: 'rzp_live_k', RAZORPAY_KEY_SECRET: 'ks' });
  assert.equal((await me(await gym())).billing, false);
  assert.equal((await hook(event('order_Test000001'))).status, 404);
});

test('trial emails send owners to the app once online payment is open', () => {
  const text = (online) => trialEmail('soon', { gym_name: 'A', kind: 'gym' }, '2027-01-01T00:00:00Z', 'https://x', online).text;
  assert.match(text(true), /pick a plan/);
  assert.match(text(false), /not open yet/);
});
