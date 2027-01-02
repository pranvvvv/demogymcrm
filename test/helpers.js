/** Runs the real Worker against stand-ins for Google, Supabase and Resend. Shared by the test files. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from 'miniflare';
import { fakeServices } from './fake-services.js';

export const ORIGIN = 'https://gym.test';
let script;
export let mf, f;

before(() => {
  const out = mkdtempSync(join(tmpdir(), 'gymcrm-'));
  execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', out], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: 'pipe' });
  script = readFileSync(join(out, 'worker.js'), 'utf8');
});
export async function start(extra = {}) {
  await mf?.dispose();
  f = fakeServices();
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, compatibilityDate: '2026-12-01',
    durableObjects: { GYM: { className: 'Gym', useSQLite: true } },
    serviceBindings: { ASSETS: (req) => { const p = new URL(req.url).pathname; return p === '/' || p === '/terms' ? new MfResponse(readFileSync(p === '/' ? 'public/index.html' : 'public/terms.html', 'utf8'), { headers: { 'content-type': 'text/html', etag: 'x' } }) : new MfResponse('asset'); } },
    ratelimits: { USER_LIMIT: { namespace_id: '1', simple: { limit: 60, period: 60 } }, IP_LIMIT: { namespace_id: '2', simple: { limit: 25, period: 60 } }, MACHINE_LIMIT: { namespace_id: '3', simple: { limit: 60, period: 60 } } },
    bindings: { ...extra, APP_SECRET: 'x'.repeat(40), GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs', SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_test', RESEND_API_KEY: 're', EMAIL_FROM: 'Gym <a@b.c>', APP_URL: ORIGIN },
    outboundService: async (req) => {
      const r = await f.fetch(req);
      return new MfResponse(r.status === 204 || r.status === 201 ? null : await r.text(), { status: r.status, headers: { 'content-type': 'application/json' } });
    },
  }));
}
after(() => mf?.dispose());

export const get = (path, cookie = '', opts = {}) => mf.dispatchFetch(ORIGIN + path, { redirect: 'manual', headers: { cookie }, cf: { country: 'IN' }, ...opts });
export const post = async (path, cookie, body, headers = {}) => {
  const r = await mf.dispatchFetch(ORIGIN + path, { method: 'POST', headers: { cookie, origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const jar = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');
export async function signIn(user) {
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
export const act = (cookie, action, ...args) => post('/api', cookie, { action, args });
export async function gym(user, more = {}) {
  const { cookie } = await signIn(user);
  const out = await post('/api/setup', cookie, { gym: 'Iron Pulse', whatsapp: '9876543210', ...more });
  assert.equal(out.ok, true, out.error);
  return cookie;
}
