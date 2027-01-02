/** What changes for gyms outside India: their own clock, their own prices, and how they pay. */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { zoneFor } from '../public/countries.js';
import { dayStart, hourNow, today } from '../src/clock.js';
import { plansFor, priceText } from '../src/plans.js';
import { trialEmail } from '../src/report.js';
import { ORIGIN, act, f, get, gym, mf, post, signIn, start } from './helpers.js';

const UK = { country: 'GB', whatsapp: '07700 900123', zone: 'Europe/London' };
const US = { country: 'US', whatsapp: '(212) 555-0123', zone: 'America/Los_Angeles' };
const DODO = { DODO_API_KEY: 'dodo_k', DODO_WEBHOOK_SECRET: 'whsec_' + Buffer.from('secret').toString('base64'), DODO_LIVE: 'on', DODO_PRODUCTS: '{"GB-gym-monthly":"pdt_gbm"}' };
const ADMIN = { sub: 'boss', email: 'pranavdevlpr18@gmail.com', name: 'Pranav' };
const me = async (cookie) => (await (await get('/api/me', cookie)).json()).data;

test('clocks: the day and hour at the gym, also when the clocks change', () => {
  const t = Date.parse('2027-01-01T03:00:00Z');
  assert.deepEqual([today(t, 'America/New_York'), today(t, 'Europe/London'), today(t)], ['2026-12-31', '2027-01-01', '2027-01-01']);
  assert.deepEqual([hourNow(t, 'America/Los_Angeles'), hourNow(t, 'Europe/London'), hourNow(t)], [19, 3, 8]);
  assert.equal(new Date(dayStart('2027-03-28', 'Europe/London')).toISOString(), '2027-03-28T00:00:00.000Z');
  assert.equal(new Date(dayStart('2027-03-29', 'Europe/London')).toISOString(), '2027-03-28T23:00:00.000Z');
  assert.equal(new Date(dayStart('2027-11-08', 'America/New_York')).toISOString(), '2027-11-08T05:00:00.000Z');
  assert.deepEqual([zoneFor('US', 'America/Chicago'), zoneFor('US', 'Asia/Kolkata'), zoneFor('GB', 'America/Chicago'), zoneFor('XX')], ['America/Chicago', 'America/New_York', 'Europe/London', 'Asia/Kolkata']);
});

test('a gym in Los Angeles runs on its own day', async () => {
  await start();
  const cookie = await gym(undefined, US), g = f.google_connections.get('user-g1'), s = [...f.sheets.values()][0];
  assert.deepEqual([g.zone, f.profiles.get('user-g1').country, s.doc.properties.timeZone, s.doc.properties.locale], ['America/Los_Angeles', 'US', 'America/Los_Angeles', 'en_US']);
  const { data } = await act(cookie, 'getData');
  assert.equal(data.today, today(Date.now(), 'America/Los_Angeles'));
  assert.deepEqual([data.settings.cur, data.settings.sendBy, data.settings.unit], ['$', 'Text', 'lb']);
  // Changing the time zone in the app changes the morning too. Only real names are taken.
  const out = await act(cookie, 'saveSettings', { zone: { from: 'America/Los_Angeles', to: 'America/New_York' } });
  assert.equal(out.data.settings.zone, 'America/New_York');
  assert.equal(g.zone, 'America/New_York');
  assert.equal((await act(cookie, 'saveSettings', { zone: { from: 'America/New_York', to: 'Mars/Base' } })).ok, false);
  // The morning: due by the clock there, and done for that day.
  Object.assign(g, { report_hour: hourNow(Date.now(), g.zone), last_report_date: '2026-01-01' });
  s.tabs.Settings.rows.find((r) => r[0].startsWith('Daily'))[1] = String(g.report_hour);
  await (await mf.getWorker()).scheduled({ cron: '*/10 * * * *' });
  assert.equal(g.last_report_date, today(Date.now(), 'America/New_York'));
});

test('an Indian sheet from before stays on India time and WhatsApp', async () => {
  await start();
  const cookie = await gym(), rows = [...f.sheets.values()][0].tabs.Settings.rows;
  rows.splice(rows.findIndex((r) => r[0] === 'Time zone'), 1);
  const { data } = await act(cookie, 'getData');
  assert.deepEqual([data.settings.zone, data.settings.sendBy, data.settings.unit, data.today], ['Asia/Kolkata', 'WhatsApp', 'kg', today()]);
});

test('the home page shows the prices of the country the visitor is in', async () => {
  await start();
  const home = async (country, path = '/') => (await get(path, '', { cf: { country } })).text();
  const uk = await home('GB'), us = await home('US');
  assert.ok(uk.includes('>£19<') && uk.includes('>£190<') && !uk.includes('₹'));
  assert.ok(us.includes('>$25<') && us.includes('>$120<') && !us.includes('₹'));
  assert.ok((await home('IN')).includes('>₹670<'));
  assert.ok((await home('DE')).includes('>₹670<')); // everywhere else stays as it was
  assert.ok((await home('IN', '/?in=GB')).includes('>£19<'));
  const terms = await home('GB', '/terms');
  assert.ok(terms.includes('>£54<') && /<p data-only="abroad">In the United Kingdom/.test(terms));
  assert.match(readFileSync('public/terms.html', 'utf8'), /<p data-only="abroad" hidden>/);
});

test('UK owners pay through Dodo, and only once it is set up', async () => {
  await start({ RAZORPAY_KEY_ID: 'rzp_live_k', RAZORPAY_KEY_SECRET: 'ks', RAZORPAY_WEBHOOK_SECRET: 'ws' });
  let cookie = await gym(undefined, UK), m = await me(cookie);
  assert.deepEqual([m.billing, m.money.cur, m.plans[0].price], [false, '£', 19]);
  assert.match((await post('/api/pay/order', cookie, { plan: 'monthly' })).error, /not open/);
  await start(DODO);
  cookie = await gym(undefined, UK);
  assert.equal((await me(cookie)).billing, true);
  const o = await post('/api/pay/order', cookie, { plan: 'monthly' });
  assert.match(o.data.url, /^https:\/\/test\.checkout\.dodopayments\.com\//);
  const c = f.checkouts[0];
  assert.deepEqual([c.product_cart[0].product_id, c.metadata.user, c.metadata.months, c.return_url], ['pdt_gbm', 'user-g1', '1', ORIGIN + '/app?paid']);
  assert.match((await post('/api/pay/order', cookie, { plan: 'yearly' })).error, /not open/); // no product for it yet
  const pay = (id, more) => f.dodo.set(id, { payment_id: id, status: 'succeeded', total_amount: 1900, currency: 'GBP', metadata: c.metadata, ...more });
  const check = (id, who = cookie) => post('/api/pay/check', who, { order: id }), saved = () => f.rpc.filter(([n]) => n === 'add_payment').map(([, a]) => a);
  pay('pay_waiting1', { status: 'processing' }); pay('pay_others12', { metadata: {} }); pay('pay_good1234');
  assert.equal((await check('pay_waiting1')).data.paid, false);
  assert.equal((await check('pay_others12')).data.paid, false);
  const other = await gym({ sub: 'g2', email: 'two@example.com', name: 'Two' }, UK);
  assert.equal((await check('pay_good1234', other)).ok, false);
  assert.equal(saved().length, 0);
  assert.equal((await check('pay_good1234')).data.paid, true);
  assert.deepEqual([saved()[0].p_amount_paise, saved()[0].p_currency, saved()[0].p_provider, saved()[0].p_ref], [1900, 'GBP', 'Dodo', 'pay_good1234']);
  // The webhook: signed by Dodo and fresh, or nothing happens.
  const hook = (body, { secret = 'secret', at = Math.floor(Date.now() / 1000) } = {}) => { const text = JSON.stringify(body); return mf.dispatchFetch(ORIGIN + '/api/dodo', { method: 'POST', body: text,
    headers: { 'webhook-id': 'm1', 'webhook-timestamp': String(at), 'webhook-signature': 'v1,' + createHmac('sha256', Buffer.from(secret)).update(`m1.${at}.${text}`).digest('base64') } }); };
  const event = { type: 'payment.succeeded', data: { payment_id: 'pay_good1234' } };
  assert.equal((await hook(event, { secret: 'wrong' })).status, 400);
  assert.equal((await hook(event, { at: 1000 })).status, 400);
  assert.equal(saved().length, 1);
  assert.equal((await hook(event)).status, 200);
  assert.equal(saved().length, 2); // the database keeps one of them, by its ID
});

test("Dodo's test key opens plans for the admin only", async () => {
  await start({ ...DODO, DODO_LIVE: '' });
  const cookie = await gym(undefined, UK), boss = await gym(ADMIN, UK);
  assert.deepEqual([(await me(cookie)).billing, (await me(boss)).billing], [false, true]);
  f.dodo.set('pay_test1234', { payment_id: 'pay_test1234', status: 'succeeded', total_amount: 1900, currency: 'GBP', metadata: { app: 'gymos', user: 'user-g1', plan: 'monthly', months: '1' } });
  assert.equal((await post('/api/pay/check', cookie, { order: 'pay_test1234' })).data.paid, false);
  assert.ok(!f.rpc.some(([n]) => n === 'add_payment'));
});

test('trial emails use the prices and the day of the owner', () => {
  const m = trialEmail('soon', { gym_name: 'A', kind: 'gym', country: 'US' }, '2027-01-02T03:00:00Z', 'https://x', true, 'America/New_York');
  assert.match(m.text, /ends on 1 Jan 2027/);
  assert.ok(m.text.includes('Monthly: $25') && !/₹|UPI/.test(m.text));
  assert.deepEqual([plansFor('gym', 'FR')[0].price, priceText(1999)], [670, '₹1,999']);
});

test('the database finds each gym by its own clock and keeps currencies apart', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users (id uuid primary key, last_sign_in_at timestamptz);`);
  const files = readdirSync('supabase/migrations').sort();
  for (const name of files) await db.exec(readFileSync('supabase/migrations/' + name, 'utf8'));
  await db.exec(readFileSync('supabase/migrations/' + files.at(-1), 'utf8')); // running it twice does no harm
  const id = (n) => '00000000-0000-0000-0000-00000000000' + n, zones = ['Asia/Kolkata', 'Europe/London', 'America/New_York', 'Not/AZone'];
  for (const [i, zone] of zones.entries()) {
    await db.query('insert into auth.users (id) values ($1)', [id(i)]);
    await db.query('insert into public.profiles (id, email) values ($1, $2)', [id(i), i + '@x.y']);
    await db.query('insert into public.subscriptions (user_id) values ($1)', [id(i)]);
    await db.query("insert into public.google_connections (user_id, zone, spreadsheet_id, refresh_token_enc, report_hour) values ($1, $2, 's', 'k', 7)", [id(i), zone]);
  }
  const due = async (at) => (await db.query('select user_id, day::text from public.due_reports($1, 20)', [at])).rows.map((r) => r.user_id.at(-1) + ' ' + r.day).sort();
  assert.deepEqual(await due('2027-01-02T01:40:00Z'), ['0 2027-01-02', '3 2027-01-02']); // 7:10 in India; the odd name counts as India
  assert.deepEqual(await due('2027-01-02T07:10:00Z'), ['1 2027-01-02']);
  assert.deepEqual(await due('2027-07-02T06:10:00Z'), ['1 2027-07-02']); // summer time
  assert.deepEqual(await due('2027-01-02T12:10:00Z'), ['2 2027-01-02']);
  assert.deepEqual(await due('2027-01-02T15:10:00Z'), []); // more than two hours late
  await db.query("update public.google_connections set last_report_date = '2027-01-02' where user_id = $1", [id(1)]);
  assert.deepEqual(await due('2027-01-02T07:10:00Z'), []);
  // The app from before this sends seven values, by name. The new one also sends the currency.
  await db.query("select public.add_payment(p_user => $1, p_plan => 'monthly', p_months => 1, p_amount_paise => 67000, p_provider => 'UPI', p_ref => 'a', p_note => '')", [id(0)]);
  await db.query("select public.add_payment(p_user => $1, p_plan => 'monthly', p_months => 1, p_amount_paise => 1900, p_provider => 'Dodo', p_ref => 'b', p_note => '', p_currency => 'GBP')", [id(1)]);
  const d = (await db.query("select public.admin_data('2027-01-02') as d")).rows[0].d;
  assert.deepEqual(d.payments.map((p) => p.currency), ['GBP', 'INR']);
  const { stats } = await import('../public/admin-rules.js');
  const s = stats({ ...d, users: d.users.map((u) => ({ ...u, access: { status: 'trial' } })) }, Date.now() + 100 * 864e5);
  assert.deepEqual([s.mrr, s.collected, s.abroad[0].currency, s.abroad[0].collected], [670, 670, 'GBP', 19]);
});
