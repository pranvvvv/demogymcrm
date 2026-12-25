import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import vm from 'node:vm';
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from 'miniflare';
import { HEADERS, addMonths, cleanPhone, fromCell, hourNow, newSheetDoc, toSerial, today } from '../src/gym.js';
import { PLANS, accessOf } from '../src/plans.js';
import { fakeServices } from './fake-services.js';

const ORIGIN = 'https://gym.test';
let mf, script, f;

before(() => {
  const out = mkdtempSync(join(tmpdir(), 'gymcrm-'));
  execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', out], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: 'pipe' });
  script = readFileSync(join(out, 'worker.js'), 'utf8');
});
beforeEach(async () => {
  await mf?.dispose();
  f = fakeServices();
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, compatibilityDate: '2026-12-01',
    durableObjects: { GYM: { className: 'Gym', useSQLite: true } },
    serviceBindings: { ASSETS: () => new MfResponse('asset') },
    bindings: { APP_SECRET: 'x'.repeat(40), GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs', SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_test', RESEND_API_KEY: 're', EMAIL_FROM: 'Gym <a@b.c>', APP_URL: ORIGIN },
    outboundService: async (req) => {
      const r = await f.fetch(req);
      return new MfResponse(r.status === 204 || r.status === 201 ? null : await r.text(), { status: r.status, headers: { 'content-type': 'application/json' } });
    },
  }));
});
after(() => mf?.dispose());

const get = (path, cookie = '', opts = {}) => mf.dispatchFetch(ORIGIN + path, { redirect: 'manual', headers: { cookie }, ...opts });
const post = async (path, cookie, body, headers = {}) => {
  const r = await mf.dispatchFetch(ORIGIN + path, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const jar = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');
async function signIn(user) {
  if (user) f.nextUser = user;
  let res = await get('/auth/google');
  let steps = 0;
  while (res.headers.get('location').startsWith('https://accounts.google.com')) {
    if (++steps > 3) throw new Error('sign-in loops');
    const back = new URL(f.approve(res.headers.get('location')));
    res = await get(back.pathname + back.search, jar(res));
  }
  return { cookie: jar(res), location: res.headers.get('location'), steps };
}
const act = (cookie, action, ...args) => post('/api', cookie, { action, args });
async function gym(user) {
  const { cookie } = await signIn(user);
  const out = await post('/api/setup', cookie, { gym: 'Iron Pulse', whatsapp: '9876543210' });
  assert.equal(out.ok, true, out.error);
  return cookie;
}
const rows = (i = 0) => [...f.sheets.values()][i].tabs.Clients.rows;

test('date and phone rules match the current app (Code.gs)', () => {
  const old = {};
  vm.runInNewContext(readFileSync('Code.gs', 'utf8') + ';this.api={addMonths_,cleanPhone_,HEADERS,DEFAULT_PLANS}', old);
  const iso = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  for (let day = 0; day < 800; day++) {
    const d = new Date(2026, 0, 1 + day);
    for (const n of [1, 3, 6, 12]) assert.equal(addMonths(iso(d), n), iso(old.api.addMonths_(d, n)), iso(d) + ' +' + n);
    assert.equal(fromCell(toSerial(iso(d))), iso(d));
  }
  for (const p of ['98765 43210', '+91 98765-43210', '09876543210', '12', '', null]) assert.equal(cleanPhone(p, '91'), old.api.cleanPhone_(p, '91'));
  assert.deepEqual(HEADERS, [...old.api.HEADERS]);
  const plans = newSheetDoc({ gym: 'x', whatsapp: '1', email: 'e' }).sheets[2].data[0].rowData.slice(1).map((r) => r.values.map((v) => v.userEnteredValue.stringValue ?? v.userEnteredValue.numberValue));
  assert.equal(JSON.stringify(plans), JSON.stringify(old.api.DEFAULT_PLANS));
});

test('prices on the public pages match src/plans.js', () => {
  for (const page of ['index', 'terms']) {
    const html = readFileSync(`public/${page}.html`, 'utf8');
    for (const p of PLANS) assert.ok(html.includes('₹' + p.price.toLocaleString('en-IN')), page + ' ' + p.name);
  }
});

test('trial and paid access', () => {
  const now = Date.parse('2026-12-25T00:00:00Z');
  const at = (d) => new Date(now + d * 864e5).toISOString();
  assert.equal(accessOf({ trial_ends_at: at(6.5) }, now).daysLeft, 7);
  assert.equal(accessOf({ trial_ends_at: at(-1) }, now).status, 'trial_ended');
  assert.equal(accessOf({ trial_ends_at: at(-9), paid_until: at(3), plan: 'monthly' }, now).status, 'paid');
  assert.equal(accessOf({ trial_ends_at: at(-9), paid_until: at(-1), plan: 'monthly' }, now).status, 'plan_ended');
  assert.equal(accessOf({}, now).ok, false);
});

test('sign in, set up a sheet, and use every action', async () => {
  const { cookie, location, steps } = await signIn();
  assert.equal(location, '/app');
  assert.equal(steps, 1);
  let me = await (await get('/api/me', cookie)).json();
  assert.deepEqual([me.data.access.status, me.data.access.daysLeft, me.data.googleOk, me.data.sheetUrl], ['trial', 7, true, null]);
  assert.equal((await act(cookie, 'getData')).code, 'setup');

  // Two quick taps still make one sheet.
  await Promise.all([1, 2].map(() => post('/api/setup', cookie, { gym: 'Iron Pulse', whatsapp: '98765 43210' })));
  assert.equal(f.sheets.size, 1);

  let d = (await act(cookie, 'getData')).data;
  assert.deepEqual([d.settings.gym, d.settings.ownerPhone, d.settings.remindDays, d.settings.live, d.clients.length, d.plans.length], ['Iron Pulse', '919876543210', 3, true, 0, 4]);

  d = (await act(cookie, 'saveClient', { name: ' Rahul Verma ', phone: '9123456789', plan: 'Quarterly', start: '2026-12-16', amount: '', payment: 'Pending', notes: '=1+1' })).data;
  const c = d.clients[0];
  assert.deepEqual([c.name, c.phone, c.months, c.amount, c.start, c.expiry, c.payment, c.paidOn, c.notes, c.created], ['Rahul Verma', '919123456789', 3, 2700, '2026-12-16', '2027-03-15', 'Pending', '', '=1+1', today()]);
  assert.equal(rows()[1][6], 46372); // a real sheet date, not text

  d = (await act(cookie, 'markPaid', c.id)).data;
  assert.deepEqual([d.clients[0].payment, d.clients[0].paidOn], ['Paid', today()]);
  d = (await act(cookie, 'saveClient', { id: c.id, name: 'Rahul V', phone: '919123456789', plan: 'Monthly', start: '2026-12-16', amount: '900', payment: 'Paid' })).data;
  assert.deepEqual([d.clients.length, d.clients[0].name, d.clients[0].amount, d.clients[0].expiry, d.clients[0].created], [1, 'Rahul V', 900, '2027-01-15', today()]);
  d = (await act(cookie, 'renewClient', c.id, 'Yearly', '2027-01-16', 'Pending')).data;
  assert.deepEqual([d.clients[0].plan, d.clients[0].amount, d.clients[0].expiry, d.clients[0].payment, d.clients[0].paidOn], ['Yearly', 9000, '2028-01-15', 'Pending', '']);
  assert.match(d.clients[0].notes, /Renewed .* \(Yearly\)/);
  d = (await act(cookie, 'renewClient', c.id, '', '', 'Paid')).data;
  assert.equal(d.clients[0].start, '2028-01-16'); // blank start = day after the old end
  d = (await act(cookie, 'markReminded', c.id)).data;
  assert.equal(d.clients[0].reminded, today());
  d = (await act(cookie, 'deleteClient', c.id)).data;
  assert.deepEqual([d.clients.length, rows().length], [0, 1]);
  assert.equal((await act(cookie, 'markPaid', c.id)).ok, false);
  assert.equal((await act(cookie, 'load')).error, 'Unknown action');
  assert.equal((await act(cookie, 'saveClient', { name: 'x', phone: '12' })).ok, false);
});

test('saves from two phones at once never collide', async () => {
  const cookie = await gym();
  await Promise.all(Array.from({ length: 8 }, (_, i) => act(cookie, 'saveClient', { name: 'M' + i, phone: '9000000000', payment: 'Paid' })));
  assert.equal(new Set(rows().slice(1).map((r) => r[1])).size, 8);
  assert.equal(new Set(rows().slice(1).map((r) => r[0])).size, 8);
  assert.equal(f.maxParallelWrites, 1);
});

test('one gym never sees another gym', async () => {
  const a = await gym({ sub: 'a', email: 'a@example.com', name: 'A' });
  const b = await gym({ sub: 'b', email: 'b@example.com', name: 'B' });
  const saved = (await act(a, 'saveClient', { name: 'Secret', phone: '9000000000' })).data.clients[0];
  assert.equal((await act(b, 'getData')).data.clients.length, 0);
  assert.equal((await act(b, 'deleteClient', saved.id)).ok, false);
  assert.equal(rows(0).length, 2);
  // B cannot point their account at A's sheet: Google refuses B's key.
  assert.equal((await post('/api/use-sheet', b, { id: [...f.sheets.keys()][0] })).ok, false);
  // An encrypted key moved to another account's row cannot be opened.
  f.google_connections.get('user-b').refresh_token_enc = f.google_connections.get('user-a').refresh_token_enc;
  assert.equal((await act(b, 'getData')).code, 'reconnect');
});

test('no member details or plain keys reach Supabase', async () => {
  const cookie = await gym();
  await act(cookie, 'saveClient', { name: 'Zeenat Unique', phone: '9111111111' });
  const stored = JSON.stringify([f.profiles, f.google_connections, f.subscriptions].map((m) => [...m.values()]));
  assert.ok(!/Zeenat|9111111111|rt-g1/.test(stored));
});

test('requests without a valid session or from another site are refused', async () => {
  const cookie = await gym();
  assert.equal((await get('/api/me')).status, 401);
  assert.equal((await act('', 'getData')).status, 401);
  assert.equal((await act('__Host-session=abc.def', 'getData')).status, 401);
  assert.equal((await post('/api', cookie, { action: 'getData' }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await post('/api', cookie, {}, { 'content-type': 'text/plain' })).status, 415);
  const raw = await get('/auth/callback?code=x&state=y', cookie);
  assert.equal(raw.headers.get('location'), '/?error=expired');
  f.profiles.clear();
  assert.equal((await act(cookie, 'getData')).status, 401);
});

test('trial end locks the app, payment opens it, signing in again never restarts the trial', async () => {
  const cookie = await gym();
  const sub = f.subscriptions.get('user-g1');
  sub.trial_ends_at = new Date(Date.now() - 1000).toISOString();
  assert.deepEqual([(await act(cookie, 'getData')).status, (await act(cookie, 'getData')).code], [402, 'plan_needed']);
  assert.equal((await post('/api/picker-token', cookie, {})).code, 'plan_needed');
  const again = await signIn();
  assert.equal((await act(again.cookie, 'getData')).code, 'plan_needed');
  Object.assign(sub, { plan: 'monthly', paid_until: new Date(Date.now() + 864e5).toISOString() });
  assert.equal((await act(cookie, 'getData')).ok, true);
});

test('Google problems lead to a one-tap fix', async () => {
  // Sheets box unticked on the permission screen
  f.scope = 'openid email profile';
  let s = await signIn();
  assert.equal((await (await get('/api/me', s.cookie)).json()).data.googleOk, false);
  // Allowed before but we hold no key: asks for consent once, then works
  f.scope += ' https://www.googleapis.com/auth/drive.file'; f.grantRefresh = false;
  s = await signIn();
  assert.equal(s.steps, 2);
  assert.equal((await post('/api/setup', s.cookie, { gym: 'G', whatsapp: '9876543210' })).ok, true);
  // Sheet deleted: says so, and only then can a replacement be made
  await post('/api/setup', s.cookie, { gym: 'G', whatsapp: '9876543210', replace: true });
  assert.equal(f.sheets.size, 1);
  f.sheets.clear();
  assert.equal((await act(s.cookie, 'getData')).code, 'sheet_missing');
  assert.equal((await post('/api/setup', s.cookie, { gym: 'G', whatsapp: '9876543210', replace: true })).ok, true);
  assert.equal((await act(s.cookie, 'getData')).ok, true);
});

test('access removed in the Google account asks to reconnect', async () => {
  const { cookie } = await signIn();
  f.revoked.add('g1');
  assert.equal((await post('/api/setup', cookie, { gym: 'G', whatsapp: '9876543210' })).code, 'reconnect');
});

test('an existing Gym CRM sheet can be used, a different one is refused', async () => {
  const { cookie } = await signIn();
  const id = 'existing_sheet_0123456789';
  const tabs = { Clients: { id: 7, rows: [HEADERS, ['M1', 'Old Member', 919000000000, 'Monthly', 1, 1000, '2026-12-01', 46387, 'Paid']] } };
  f.sheets.set(id, { owner: 'at-g1', tabs });
  assert.equal((await post('/api/use-sheet', cookie, { id })).ok, true);
  const d = (await act(cookie, 'getData')).data;
  assert.deepEqual([d.clients[0].phone, d.clients[0].start, d.clients[0].expiry, d.plans.length, d.settings.gym], ['919000000000', '2026-12-01', '2026-12-31', 4, 'My Gym']);
  tabs.Clients.rows[0] = ['Something', 'Else'];
  assert.equal((await post('/api/use-sheet', cookie, { id })).ok, false);
});

test('morning report: totals only, once a day, retried when email is down', async () => {
  const cookie = await gym();
  await act(cookie, 'saveClient', { name: 'Private Person', phone: '9222222222', start: today(), payment: 'Pending' });
  const g = f.google_connections.get('user-g1');
  assert.equal(g.last_report_date, today()); // a gym that joins today starts tomorrow
  const cron = async () => (await mf.getWorker()).scheduled({ cron: '*/10 * * * *' });
  Object.assign(g, { report_hour: hourNow(), last_report_date: '2026-01-01' });
  [...f.sheets.values()][0].tabs.Settings.rows.find((r) => r[0].startsWith('Daily'))[1] = String(hourNow());
  f.emailDown = true; await cron();
  assert.equal(g.last_report_date, '2026-01-01');
  f.emailDown = false; await cron(); await cron();
  assert.equal(f.emails.length, 1);
  assert.deepEqual(f.emails[0].to, ['owner@example.com']);
  assert.match(f.emails[0].subject, /Iron Pulse .* 1 active, 0 ending soon, 1 unpaid/);
  assert.ok(!/Private|9222222222/.test(JSON.stringify(f.emails[0])));
  // "Email me now" is limited so it cannot be used to flood an inbox.
  assert.match((await act(cookie, 'sendReportNow')).error, /already sent/);
});
