import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { attention, csv, lastMonths, mrrAt, stats } from '../public/admin-rules.js';
import { accessOf } from '../src/plans.js';
import { act, f, get, gym, post, signIn, start } from './helpers.js';

beforeEach(() => start());
const ADMIN = { sub: 'boss', email: 'PranavDevlpr18@gmail.com', name: 'Pranav' };
const at = (d) => new Date(Date.now() + d * 864e5).toISOString();
const admin = async () => (await signIn(ADMIN)).cookie;
const change = (cookie, action, more = {}, id = 'user-g1') => post('/api/admin/do', cookie, { action, id, ...more });
const me = async (cookie) => (await (await get('/api/me', cookie)).json()).data;

test('only the admin gets in, and nobody else is told it exists', async () => {
  const owner = await gym();
  assert.equal((await get('/api/admin/data')).status, 401);
  assert.equal((await get('/api/admin/data', owner)).status, 404);
  for (const action of ['free', 'pay', 'remove', 'block']) assert.equal((await change(owner, action, { days: 30, email: 'owner@example.com' })).status, 404);
  assert.equal(f.subscriptions.get('user-g1').free_until, undefined);
  assert.equal((await get('/admin', owner)).headers.get('location'), '/app');
  assert.equal((await get('/admin.html', owner)).headers.get('location'), '/app');
  assert.equal((await get('/admin')).headers.get('location'), '/auth/google?next=admin');
  assert.equal((await get('/admin?demo')).status, 200); // made-up accounts only
  assert.equal((await me(owner)).admin, undefined);

  const boss = await admin();
  assert.equal((await get('/admin', boss)).status, 200);
  assert.equal((await me(boss)).admin, true);
  const out = await (await get('/api/admin/data', boss)).json();
  assert.deepEqual(out.data.users.map((u) => u.admin), [false, true]);
  assert.equal((await change(boss, 'free', { days: 3 }, 'nobody')).ok, false);
  assert.equal((await change(boss, 'constructor')).ok, false);
  assert.equal((await post('/api/admin/do', boss, { action: 'block', id: 'user-g1' }, { origin: 'https://evil.test' })).status, 403);
});

test('free days open a locked account at once, stop trial emails, and end again', async () => {
  const owner = await gym(), sub = f.subscriptions.get('user-g1');
  sub.trial_ends_at = at(-3);
  assert.equal((await me(owner)).access.status, 'trial_ended');
  assert.equal((await act(owner, 'getData')).code, 'plan_needed');
  const boss = await admin();
  for (const days of [0, -1, 1.5, '', 'x', 4000, null]) assert.equal((await change(boss, 'free', { days })).ok, false, String(days));
  assert.equal((await change(boss, 'free', { days: 45 })).ok, true);
  assert.equal((await act(owner, 'getData')).ok, true);
  const { access } = await me(owner);
  assert.deepEqual([access.status, access.daysLeft], ['free', 45]);
  assert.match(f.adminLog.at(-1).detail, /^45 free days, until /);
  assert.equal((await change(boss, 'endFree')).ok, true);
  assert.equal((await act(owner, 'getData')).code, 'plan_needed');
});

test('which access counts when an account has several', () => {
  const s = (o) => { const a = accessOf(Object.fromEntries(Object.entries(o).map(([k, d]) => [k, k === 'plan' ? d : at(d)]))); return [a.status, a.daysLeft]; };
  assert.deepEqual(s({ trial_ends_at: 5, free_until: 3 }), ['trial', 5]);
  assert.deepEqual(s({ trial_ends_at: 5, free_until: 30 }), ['free', 30]);
  assert.deepEqual(s({ trial_ends_at: -5, free_until: 30, paid_until: 10 }), ['paid', 10]);
  assert.deepEqual(s({ trial_ends_at: -5, free_until: 30, paid_until: -1 }), ['free', 30]);
  assert.deepEqual(s({ trial_ends_at: -5, free_until: -1 }), ['free_ended', 0]);
  assert.deepEqual(s({ paid_until: 10, free_until: 30, blocked_at: -1 }), ['blocked', 0]);
});

test('pausing locks an account at once and opening it gives everything back', async () => {
  const owner = await gym(), boss = await admin();
  await act(owner, 'getData');
  await change(boss, 'block');
  assert.equal((await act(owner, 'getData')).code, 'plan_needed');
  assert.equal((await me(owner)).access.status, 'blocked');
  await change(boss, 'unblock');
  assert.equal((await act(owner, 'getData')).ok, true);
  for (const action of ['block', 'remove']) assert.equal((await change(boss, action, { email: ADMIN.email }, 'user-boss')).ok, false);
});

test('a new name waits for the owner, then reaches the sheet and the account', async () => {
  const owner = await gym(), boss = await admin(), profile = f.profiles.get('user-g1');
  assert.equal((await change(boss, 'edit', { gym: ' ', owner: 'A', ownerPhone: '9876543210' })).ok, false);
  assert.equal((await change(boss, 'edit', { gym: 'Iron Pulse', owner: 'Asha Rao', ownerPhone: '+91 98765 43210' })).error, 'Nothing has changed yet.');
  const calls = () => f.calls.filter((c) => c.includes('sheets.googleapis')).length, before = calls();
  assert.equal((await change(boss, 'edit', { gym: 'Steel House', owner: 'Asha Rao', ownerPhone: '91234 56789' })).ok, true);
  assert.equal(calls(), before); // the admin never opens an owner's sheet
  assert.deepEqual([profile.gym_name, profile.pending_edit], ['Iron Pulse', { gym: 'Steel House', ownerPhone: '919123456789' }]);
  const { settings } = (await act(owner, 'getData')).data;
  assert.deepEqual([settings.gym, settings.ownerPhone, settings.owner], ['Steel House', '919123456789', 'Asha Rao']);
  assert.deepEqual([profile.gym_name, profile.whatsapp, profile.pending_edit], ['Steel House', '919123456789', null]);
  // The owner can still change it afterwards.
  assert.equal((await act(owner, 'saveSettings', { gym: { from: 'Steel House', to: 'Mine' } })).data.settings.gym, 'Mine');
  // Without a sheet there is nothing to wait for.
  await signIn({ sub: 'new', email: 'new@example.com', name: 'New' });
  await change(boss, 'edit', { gym: 'Fresh Gym', owner: 'New', ownerPhone: '9000000000' }, 'user-new');
  assert.equal(f.profiles.get('user-new').gym_name, 'Fresh Gym');
});

test('payments are checked before they are saved', async () => {
  await gym();
  const boss = await admin(), ok = { plan: 'quarterly', amount: 1999, via: 'UPI', ref: 'a'.repeat(24), note: '' };
  for (const bad of [{ plan: 'half_yearly' }, { amount: 0 }, { amount: 10.5 }, { amount: '' }, { via: 'Gold' }, { ref: 'x' }]) assert.equal((await change(boss, 'pay', { ...ok, ...bad })).ok, false, JSON.stringify(bad));
  assert.ok(!f.rpc.some(([n]) => n === 'add_payment'));
  assert.equal((await change(boss, 'pay', ok)).ok, true);
  const sent = f.rpc.find(([n]) => n === 'add_payment')[1];
  assert.deepEqual([sent.p_months, sent.p_amount_paise, sent.p_ref], [3, 199900, 'hand-' + ok.ref]);
  assert.match((await change(boss, 'undoPay', { payment: 7 })).error, /newest payment/);
});

test('deleting needs the exact email and signs the owner out', async () => {
  const owner = await gym(), boss = await admin();
  assert.equal((await change(boss, 'remove', { email: 'other@example.com' })).ok, false);
  assert.ok(f.profiles.has('user-g1'));
  assert.equal((await change(boss, 'remove', { email: 'owner@example.com' })).ok, true);
  assert.ok(!f.profiles.has('user-g1'));
  assert.equal((await act(owner, 'getData')).status, 401);
  assert.equal(f.sheets.size, 1); // their sheet is theirs
});

test('visits and saves are counted, without what was saved', async () => {
  const owner = await gym();
  await me(owner);
  await act(owner, 'getData');
  await act(owner, 'saveClient', { name: 'Zeenat Unique', phone: '9111111111' });
  await new Promise((r) => setTimeout(r, 50));
  const use = f.rpc.filter(([n]) => n === 'log_use').map(([, a]) => [a.p_opens, a.p_saves]);
  assert.deepEqual(use, [[1, 0], [0, 1]]);
  assert.ok(!/Zeenat|9111111111/.test(JSON.stringify(f.rpc)));
});

test('monthly revenue counts only money that covers the day', () => {
  const now = Date.parse('2026-12-26T06:00:00Z'), d = (s) => s + 'T06:00:00Z';
  const pay = (user, plan, rupees, from, to, status = 'paid') => ({ user, plan, paise: rupees * 100, status, from: d(from), to: d(to), at: d(from) });
  const payments = [pay('a', 'monthly', 670, '2026-12-10', '2027-01-10'), pay('a', 'monthly', 670, '2027-01-10', '2027-02-10'), // paid ahead: not twice
    pay('b', 'yearly', 7999, '2026-02-01', '2027-02-01'), pay('c', 'quarterly', 1999, '2026-08-01', '2026-11-30'), pay('a', 'monthly', 670, '2026-12-01', '2027-01-01', 'undone'), pay(null, 'monthly', 370, '2026-11-15', '2026-11-20')];
  assert.equal(Math.round(mrrAt(payments, now) * 100), Math.round((670 + 7999 / 12) * 100));
  const user = (id, access, more = {}) => ({ id, access, joined: d('2026-12-25'), trial_ends_at: d('2026-12-20'), sheet: true, seen: d('2026-12-26'), ...more });
  const paid = { ok: true, status: 'paid', until: d('2027-02-10') };
  const s = stats({ payments, usage: [], users: [user('a', paid, { paid_until: d('2027-02-10') }), user('b', paid, { paid_until: d('2027-02-01') }), user('c', { ok: false, status: 'plan_ended' }, { paid_until: d('2026-11-30') }),
    user('d', { ok: true, status: 'trial', until: d('2026-12-28') }, { trial_ends_at: d('2026-12-28') }), user('e', { ok: true, status: 'free', until: d('2027-03-01') })] }, now);
  assert.deepEqual(s.count, { paid: 2, trial: 1, free: 1, locked: 1 });
  assert.deepEqual([s.converted, s.lost, s.collected, s.months.length, s.months.at(-1).key], [{ paid: 3, of: 4 }, 1, 670 * 2 + 7999 + 1999 + 370, 12, '2026-12']);
  assert.equal(Math.round(s.months.at(-1).mrr), Math.round(s.mrr));
  assert.equal(s.steps[3][1], 3);
  // Months turn over at midnight in India.
  assert.equal(lastMonths(2, Date.parse('2026-12-31T19:00:00Z')).at(-1).key, '2027-01');
  assert.deepEqual(attention([user('x', { ok: true, status: 'trial', until: d('2026-12-28') }), user('y', { ok: true, status: 'free', until: d('2027-12-28') })], now).map((a) => a.why), ['ends']);
  assert.equal(csv([['=1+1', 'a,"b"'], ['-5', null]]), "'=1+1,\"a,\"\"b\"\"\"\r\n'-5,");
});

test('the home page shows the launch offer only while places are left, and only the admin can switch it', async () => {
  const offer = async () => (await (await get('/api/offer')).json()).data;
  assert.deepEqual(await offer(), { left: 2, spots: 30, months: 3 });
  const owner = await gym(), boss = await admin();
  assert.equal((await post('/api/admin/do', owner, { action: 'offer', on: false })).status, 404);
  assert.equal(f.offer.active, true);
  assert.equal((await post('/api/admin/do', boss, { action: 'offer', on: false })).data.offer.active, false);
  assert.equal(await offer(), null);
  await post('/api/admin/do', boss, { action: 'offer', on: true });
  assert.equal((await offer()).left, 2);
  assert.deepEqual(f.adminLog.map((l) => l.detail), ['Turned off', 'Turned on']);
  for (const o of [{ ...f.offer, taken: 30 }, null]) { // full, or the table cannot be read
    await start(); f.offer = o;
    assert.equal(await offer(), null);
  }
});

test('the database gives the launch offer to the first new accounts, once each', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create table auth.users (id uuid primary key, last_sign_in_at timestamptz);`);
  const files = readdirSync('supabase/migrations').sort(), run = (file) => db.exec(readFileSync('supabase/migrations/' + file, 'utf8'));
  const join = async (n) => {
    const id = '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
    await db.query('insert into auth.users values ($1, now()) on conflict do nothing', [id]);
    await db.query("insert into profiles (id, email) values ($1, 'a@example.com') on conflict do nothing", [id]);
    await db.query('insert into subscriptions (user_id) values ($1) on conflict do nothing', [id]); // the same as every sign-in
    return (await db.query("select free_until, free_until = now() + interval '3 months' as right_length from subscriptions where user_id = $1", [id])).rows[0];
  };
  const taken = async () => (await db.query('select taken from launch_offer')).rows[0].taken;
  for (const file of files.filter((x) => x < '0004')) await run(file);
  await join(900);
  await run('0004_launch_offer.sql');
  await run('0004_launch_offer.sql'); // running it twice is safe
  await db.exec('grant usage on schema public to service_role; grant select, insert on auth.users to service_role; grant usage on schema auth to service_role; set role service_role'); // as the app does
  assert.equal((await join(900)).free_until, null); // an older account stays as it was
  await db.exec('begin');
  assert.equal((await join(1)).right_length, true);
  await db.exec('commit');
  await join(1);
  assert.equal(await taken(), 1); // signing in again takes no second place
  await db.query('update launch_offer set active = false');
  assert.equal((await join(2)).free_until, null);
  await db.query('update launch_offer set active = true');
  for (let n = 3; n <= 31; n++) assert.ok((await join(n)).free_until, String(n));
  assert.equal((await join(32)).free_until, null); // number 31 of the offer
  assert.equal(await taken(), 30);
  await db.exec('reset role; set role anon');
  await assert.rejects(db.query('select * from launch_offer'), /permission denied/);
  await db.close();
});

test('new tables and functions start closed to the public keys', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users (id uuid primary key, last_sign_in_at timestamptz);
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create function public.rls_auto_enable() returns void language sql as 'select';`); // as Supabase sets a project up
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'));
  await db.exec("create table later (id int); create function later_fn() returns int language sql as 'select 1';");
  const may = async (role) => (await db.query(`select has_table_privilege($1, 'later', 'select') as t, has_function_privilege($1, 'later_fn()', 'execute') as f, has_function_privilege($1, 'rls_auto_enable()', 'execute') as h,
    (select bool_or(has_table_privilege($1, c.oid, 'select')) from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' and relname <> 'later') as any_old`, [role])).rows[0];
  for (const role of ['anon', 'authenticated']) assert.deepEqual(await may(role), { t: false, f: false, h: false, any_old: false }, role);
  const app = await may('service_role');
  assert.deepEqual([app.t, app.f, app.any_old], [true, true, true]);
  await db.close();
});

test('the database functions: payments, use, totals and who may call them', async () => {
  const db = new PGlite(), one = async (sql, args) => Object.values((await db.query(sql, args)).rows[0])[0];
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users (id uuid primary key, last_sign_in_at timestamptz);`);
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'));
  const id = '00000000-0000-0000-0000-000000000001', sub = () => db.query('select plan, paid_until from subscriptions where user_id = $1', [id]).then((r) => r.rows[0]);
  await db.query('insert into auth.users values ($1, now())', [id]);
  await db.query("insert into profiles (id, email) values ($1, 'a@example.com')", [id]);
  await db.query('insert into subscriptions (user_id) values ($1)', [id]);
  const pay = (plan, months, ref) => one('select add_payment($1, $2, $3, 67000, $4, $5, $6)', [id, plan, months, 'UPI', ref, '']);
  const trialEnd = await one('select trial_ends_at from subscriptions where user_id = $1', [id]);
  const first = await pay('monthly', 1, 'r1');
  assert.ok(first - trialEnd > 27 * 864e5); // paying during the trial keeps the trial's days
  assert.deepEqual(await pay('monthly', 1, 'r1'), first); // a double tap pays once
  const second = await pay('quarterly', 3, 'r2'); // starts when the first ends
  assert.equal(second.getUTCMonth(), (first.getUTCMonth() + 3) % 12);
  assert.deepEqual(await sub(), { plan: 'quarterly', paid_until: second });
  await assert.rejects(one('select add_payment($1, $2, 1, 1, $3, $4, $5)', ['00000000-0000-0000-0000-000000000009', 'monthly', 'UPI', 'r3', '']));
  const [p1, p2] = (await db.query('select id from payments order by period_end')).rows.map((r) => r.id);
  assert.equal(await one('select undo_payment($1, $2)', [id, p1]), false);
  assert.equal(await one('select undo_payment($1, $2)', [id, p2]), true);
  assert.deepEqual(await sub(), { plan: 'monthly', paid_until: first });
  assert.equal(await one('select undo_payment($1, $2)', [id, p1]), true);
  assert.deepEqual(await sub(), { plan: null, paid_until: null });

  await db.query("select log_use($1, '2026-12-26', 1, 0)", [id]); await db.query("select log_use($1, '2026-12-26', 1, 2)", [id]);
  await db.query("select log_error('x', 'y', null)");
  const d = await one("select admin_data('2026-12-26')");
  assert.deepEqual([d.users.length, d.users[0].days, d.users[0].opens, d.users[0].saves, d.usage, d.payments.length, d.errors.length], [1, 1, 2, 2, [{ day: '2026-12-26', active: 1, opens: 2, saves: 2 }], 2, 1]);
  assert.ok(!JSON.stringify(d).includes('token'));
  // Deleting the account keeps its payments, without a name.
  await db.query('delete from profiles');
  assert.deepEqual((await one("select admin_data('2026-12-26')")).payments.map((p) => p.user), [null, null]);

  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    for (const q of ["select admin_data('2026-12-26')", "select log_error('a', 'b', null)", 'select * from admin_log', 'select * from app_errors', 'select * from usage_days', `select undo_payment('${id}', 1)`])
      await assert.rejects(db.query(q), /permission denied/, role + ': ' + q);
    await db.exec('reset role');
  }
  await db.close();
});
