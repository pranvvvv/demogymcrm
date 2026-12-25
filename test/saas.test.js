import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import vm from 'node:vm';
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from 'miniflare';
import { HEADERS, addDays, addMonths, cleanPhone, fromCell, hourNow, newSheetDoc, toSerial, today } from '../src/gym.js';
import { PLANS, accessOf } from '../src/plans.js';
import { fakeServices } from './fake-services.js';

const ORIGIN = 'https://gym.test';
let mf, script, f;

before(() => {
  const out = mkdtempSync(join(tmpdir(), 'gymcrm-'));
  execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', out], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: 'pipe' });
  script = readFileSync(join(out, 'worker.js'), 'utf8');
});
beforeEach(() => start());
async function start(extra = {}) {
  await mf?.dispose();
  f = fakeServices();
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, compatibilityDate: '2026-12-01',
    durableObjects: { GYM: { className: 'Gym', useSQLite: true } },
    serviceBindings: { ASSETS: () => new MfResponse('asset') },
    ratelimits: { USER_LIMIT: { namespace_id: '1', simple: { limit: 60, period: 60 } }, IP_LIMIT: { namespace_id: '2', simple: { limit: 25, period: 60 } } },
    bindings: { ...extra, APP_SECRET: 'x'.repeat(40), GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs', SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_test', RESEND_API_KEY: 're', EMAIL_FROM: 'Gym <a@b.c>', APP_URL: ORIGIN },
    outboundService: async (req) => {
      const r = await f.fetch(req);
      return new MfResponse(r.status === 204 || r.status === 201 ? null : await r.text(), { status: r.status, headers: { 'content-type': 'application/json' } });
    },
  }));
}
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
  await get('/api/me', b);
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
  await get('/api/me', cookie); // opening the app always looks at the account afresh
  assert.equal((await act(cookie, 'getData')).status, 401);
});

test('trial end locks the app, payment opens it, signing in again never restarts the trial', async () => {
  const cookie = await gym();
  const sub = f.subscriptions.get('user-g1');
  sub.trial_ends_at = new Date(Date.now() - 1000).toISOString();
  await get('/api/me', cookie);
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

test('an existing GymOS sheet can be used, a different one is refused', async () => {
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

test('the same save sent twice is done once', async () => {
  const cookie = await gym();
  const send = (key, action, ...args) => post('/api', cookie, { action, args }, { 'idempotency-key': key });
  const add = { newId: 'M261225-123456', name: 'Once Only', phone: '9333333333', plan: 'Monthly', start: '2026-12-01', payment: 'Paid' };
  await Promise.all([1, 2].map(() => send('save-0000000000001', 'saveClient', add)));
  assert.deepEqual(rows().slice(1).map((r) => r[0]), ['M261225-123456']);
  // Answer lost and typed in again: still the same member. Someone else with that ID gets a new one.
  await send('save-0000000000002', 'saveClient', add);
  assert.equal(rows().length, 2);
  await send('save-0000000000003', 'saveClient', { ...add, name: 'Other Person' });
  assert.equal(new Set(rows().map((r) => r[0])).size, 3);
  const renew = () => send('renew-000000000001', 'renewClient', add.newId, 'Monthly', '', 'Paid');
  const [a, b] = [(await renew()).data, (await renew()).data];
  assert.equal(a.clients[0].expiry, b.clients[0].expiry);
  assert.equal(b.clients[0].notes.match(/Renewed/g).length, 1);
});

test('what the app is told after a save is what the sheet holds', async () => {
  const cookie = await gym();
  let last;
  for (const [i, name] of ['A', 'B', 'C'].entries()) last = await act(cookie, 'saveClient', { newId: 'M261225-10000' + i, name, phone: '900000000' + i, plan: 'Monthly', start: '2026-12-01', payment: 'Pending' });
  const [x, y, z] = last.data.clients.map((c) => c.id);
  for (const step of [['markPaid', y], ['markReminded', z], ['renewClient', x, 'Yearly', '', 'Pending'], ['deleteClient', y], ['saveClient', { id: z, name: 'C2', phone: '9000000002', plan: 'Quarterly', start: '2026-12-02', amount: 5, payment: 'Paid', notes: 'n' }]]) {
    const told = (await act(cookie, ...step)).data;
    assert.deepEqual(told, (await act(cookie, 'getData')).data, step[0]);
  }
});

test('a repeat visit asks Google and Supabase for as little as possible', async () => {
  const cookie = await gym();
  await act(cookie, 'getData');
  f.calls.length = 0;
  await act(cookie, 'getData');
  assert.equal(f.calls.length, 1, f.calls.join());
  // A tab renamed meanwhile is noticed.
  const s = [...f.sheets.values()][0];
  s.tabs.Prices = s.tabs.Plans; delete s.tabs.Plans;
  assert.equal((await act(cookie, 'getData')).ok, true);
});

test('too many calls are slowed down', async () => {
  const cookie = await gym();
  const codes = [];
  for (let i = 0; i < 70; i++) codes.push((await act(cookie, 'getData')).status);
  assert.equal(codes[0], 200);
  assert.equal(codes.at(-1), 429);
  let last;
  for (let i = 0; i < 40; i++) last = await get('/auth/google');
  assert.equal(last.headers.get('location'), '/?error=busy');
});

test('health check and size limit', async () => {
  assert.deepEqual(await (await get('/api/health')).json(), { ok: true });
  const cookie = await gym();
  assert.equal((await act(cookie, 'saveClient', { name: 'x'.repeat(30000), phone: '9000000000' })).status, 413);
  assert.equal((await post('/api', cookie, null)).status, 400);
});

const cronAtReportHour = async () => {
  Object.assign(f.google_connections.get('user-g1'), { report_hour: hourNow(), last_report_date: '2026-01-01' });
  [...f.sheets.values()][0].tabs.Settings.rows.find((r) => r[0].startsWith('Daily'))[1] = String(hourNow());
  await (await mf.getWorker()).scheduled({ cron: '*/10 * * * *' });
};
const daysAgo = Array.from({ length: 10 }, (_, i) => addDays(today(), i - 34));
const endingSoon = (name, phone) => ({ name, phone, plan: 'Monthly', payment: 'Paid', start: daysAgo.find((d) => addMonths(d, 1) >= today()) });

test('morning alert reaches the phone, holds no member details, and stops when nobody is due', async () => {
  const cookie = await gym();
  const key = (await post('/api/push-key', cookie, {})).data;
  assert.equal(Buffer.from(key, 'base64url').length, 65);
  assert.equal((await post('/api/push-key', cookie, {})).data, key);
  for (const bad of ['https://evil.test/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8080/x', 'nope'])
    assert.equal((await post('/api/push-on', cookie, { endpoint: bad })).ok, false, bad);
  assert.equal((await post('/api/push-on', cookie, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' })).ok, true);
  await cronAtReportHour();
  assert.equal(f.pushes.length, 0); // nobody is due
  await act(cookie, 'saveClient', endingSoon('Private Person', '9222222222'));
  await cronAtReportHour();
  assert.equal(f.pushes.length, 1);
  assert.equal(f.pushes[0].body, '');
  const [, token, k] = f.pushes[0].authorization.match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(k, key);
  const [h, c, sig] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://fcm.googleapis.com');
  const pub = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(sig, 'base64url'), Buffer.from(h + '.' + c)));
  f.pushGone = true; await cronAtReportHour();
  assert.equal(f.pushes.length, 2);
  await cronAtReportHour(); // the phone said stop, so it is forgotten
  assert.equal(f.pushes.length, 2);
});

test('WhatsApp test sends go only to test numbers, once per plan period', async () => {
  await start({ WHATSAPP_TOKEN: 'wt', WHATSAPP_PHONE_ID: '123', WHATSAPP_TEST_NUMBERS: '+91 94444 44444' });
  const cookie = await gym();
  await act(cookie, 'saveClient', endingSoon('Test Phone', '9444444444'));
  await act(cookie, 'saveClient', endingSoon('Real Member', '9555555555'));
  await cronAtReportHour(); await cronAtReportHour();
  assert.equal(f.whatsapp.length, 1);
  assert.equal(f.whatsapp[0].to, '+919444444444');
  assert.deepEqual(f.whatsapp[0].template.components[0].parameters.map((p) => p.text).slice(0, 3), ['Test', 'Monthly', 'Iron Pulse']);
  const d = (await act(cookie, 'getData')).data;
  assert.deepEqual(d.clients.map((c) => c.reminded), [today(), '']);
});

test('WhatsApp sending is off without its settings', async () => {
  const cookie = await gym();
  await act(cookie, 'saveClient', endingSoon('Real Member', '9555555555'));
  await cronAtReportHour();
  assert.equal(f.whatsapp.length, 0);
});

test('details changed in the app reach the sheet, the account and the morning report hour', async () => {
  const cookie = await gym();
  const s = [...f.sheets.values()][0], profile = f.profiles.get('user-g1');
  const save = (changes) => act(cookie, 'saveSettings', changes);
  const out = await save({ gym: { from: 'Iron Pulse', to: ' Steel House ' }, owner: { from: 'Asha Rao', to: 'Asha R' }, ownerPhone: { from: '919876543210', to: '+44 7700 900123' },
    remindDays: { from: 3, to: 5 }, reportHour: { from: 7, to: 0 } });
  assert.equal(out.ok, true, out.error);
  const { gym: name, owner, ownerPhone, remindDays, reportHour } = out.data.settings;
  assert.deepEqual([name, owner, ownerPhone, remindDays, reportHour], ['Steel House', 'Asha R', '447700900123', 5, 0]);
  assert.deepEqual((await act(cookie, 'getData')).data, out.data);
  assert.equal(s.tabs.Settings.rows.find((r) => r[0] === 'Gym name')[1], 'Steel House');
  assert.equal(s.tabs.Settings.rows.length, 9);
  assert.equal(s.title, 'Steel House · GymOS');
  assert.deepEqual([profile.gym_name, profile.name, profile.whatsapp, f.google_connections.get('user-g1').report_hour], ['Steel House', 'Asha R', '447700900123', 0]);
  assert.equal((await (await get('/api/me', cookie)).json()).data.gym, 'Steel House');
  // Bad values and unknown settings change nothing.
  for (const bad of [{ gym: { from: 'Steel House', to: ' ' } }, { ownerPhone: { from: '447700900123', to: '12' } }, { remindDays: { from: 5, to: 0 } }, { remindDays: { from: 5, to: 2.5 } }, { reportHour: { from: 0, to: 24 } },
    { reportHour: { from: 0, to: '' } }, { ownerEmail: { from: 'owner@example.com', to: 'a@b.c, d@e.f' } }, { cc: { from: '91', to: '1' } }, { constructor: { from: '', to: '1' } }, {}, null])
    assert.equal((await save(bad)).ok, false, JSON.stringify(bad));
  // Changed in the sheet meanwhile: say so instead of writing over it.
  s.tabs.Settings.rows.find((r) => r[0] === 'Gym name')[1] = 'Typed In Sheet';
  assert.equal((await save({ gym: { from: 'Steel House', to: 'Mine' } })).code, 'changed');
  assert.equal((await act(cookie, 'getData')).data.settings.gym, 'Typed In Sheet');
  assert.equal(profile.gym_name, 'Typed In Sheet');
  // A name that looks like a formula stays text, and a file the owner renamed keeps its name.
  s.title = 'My own title';
  assert.equal((await save({ gym: { from: 'Typed In Sheet', to: '=1+1' } })).data.settings.gym, '=1+1');
  assert.equal(s.title, 'My own title');
});

test('plans can be changed, renamed, added and removed without touching what members pay', async () => {
  const cookie = await gym();
  const add = (name, plan) => act(cookie, 'saveClient', { name, phone: '9000000000', plan, start: '2026-12-01', payment: 'Paid' });
  await add('Old Monthly', 'Monthly');
  let d = (await add('Old Yearly', 'Yearly')).data;
  const [m, y] = d.clients.map((c) => c.id);
  const seen = d.plans, list = seen.map((p, was) => ({ ...p, was }));
  // Swap two names, change a price, drop Half-yearly, add a new one.
  const next = [{ ...list[0], name: 'Quarterly', price: 1200, months: 2 }, { ...list[1], name: 'Monthly' }, list[3], { name: 'Student', months: 1, price: 0 }];
  const out = await act(cookie, 'savePlans', next, seen);
  assert.equal(out.ok, true, out.error);
  d = out.data;
  assert.deepEqual(d.plans.map((p) => [p.name, p.months, p.price]), [['Quarterly', 2, 1200], ['Monthly', 3, 2700], ['Yearly', 12, 9000], ['Student', 1, 0]]);
  assert.deepEqual((await act(cookie, 'getData')).data, d);
  const one = (id) => d.clients.find((c) => c.id === id);
  assert.deepEqual([one(m).plan, one(m).amount, one(m).expiry, one(y).plan], ['Quarterly', 1000, '2026-12-31', 'Yearly']);
  // Editing a member keeps the end date they paid for. Renewing uses the new price and length.
  d = (await act(cookie, 'saveClient', { id: m, name: 'New Name', phone: '9000000000', plan: 'Quarterly', start: '2026-12-01', amount: 1000, payment: 'Paid' })).data;
  assert.deepEqual([one(m).months, one(m).expiry], [1, '2026-12-31']);
  d = (await act(cookie, 'renewClient', m, 'Quarterly', '2027-01-01', 'Paid')).data;
  assert.deepEqual([one(m).amount, one(m).expiry], [1200, '2027-02-28']);
  // A shorter list leaves nothing behind, and a member on a removed plan stays on it.
  d = (await act(cookie, 'savePlans', [{ ...d.plans[0], was: 0 }], d.plans)).data;
  assert.equal(d.plans.length, 1);
  assert.equal((await act(cookie, 'getData')).data.plans.length, 1);
  d = (await act(cookie, 'saveClient', { id: y, name: 'Still Yearly', phone: '9000000000', plan: 'Yearly', start: '2026-12-01', amount: 9000, payment: 'Paid' })).data;
  assert.deepEqual([one(y).plan, one(y).expiry], ['Yearly', '2027-11-30']);
  const p = d.plans[0];
  for (const bad of [[], [{ ...p, name: '' }], [{ ...p, months: 0 }], [{ ...p, months: 1.5 }], [{ ...p, price: -1 }], [{ ...p, price: '' }], [p, { ...p, name: p.name.toUpperCase() }], Array(13).fill(p), null])
    assert.equal((await act(cookie, 'savePlans', bad, d.plans)).ok, false, JSON.stringify(bad));
  assert.equal((await act(cookie, 'savePlans', [p], [])).code, 'changed');
  f.batchDown = true;
  assert.equal((await act(cookie, 'savePlans', [{ ...p, price: 5 }], d.plans)).ok, false);
  f.batchDown = false;
  assert.equal((await act(cookie, 'getData')).data.plans[0].price, 1200);
});

test('a sheet without Settings and Plans tabs gets them on the first change', async () => {
  const { cookie } = await signIn();
  const id = 'existing_sheet_0123456789';
  f.sheets.set(id, { owner: 'at-g1', tabs: { Clients: { id: 7, rows: [HEADERS] } } });
  await post('/api/use-sheet', cookie, { id });
  assert.equal((await act(cookie, 'saveSettings', { gym: { from: 'My Gym', to: 'Named' } })).data.settings.gym, 'Named');
  const { plans } = (await act(cookie, 'getData')).data;
  assert.equal((await act(cookie, 'savePlans', plans.map((p, was) => ({ ...p, was, price: p.price + 1 })), plans)).ok, true);
  const d = (await act(cookie, 'getData')).data;
  assert.deepEqual([d.settings.gym, d.plans.map((p) => p.price)], ['Named', [1001, 2701, 5001, 9001]]);
  assert.deepEqual(Object.keys(f.sheets.get(id).tabs), ['Clients', 'Settings', 'Plans']);
});
