/**
 * GymOS SaaS on Cloudflare.
 *   /               landing page, or the app if already signed in
 *   /app            the gym app (public/app.html)
 *   /auth/google    sign in with Google and allow Sheets, in one step
 *   /api/*          account, sheet setup and gym actions
 *   /api/health     used after each deploy to decide whether to roll back
 *   cron            morning alerts, trial emails, report emails and WhatsApp test reminders
 * Settings are listed in SAAS-SETUP.md.
 */
import { b64url, hex, open, randomToken, seal, sha256 } from './crypto.js';
import { authUrl, exchangeCode, hasSheetAccess } from './google.js';
import { hourNow, today } from './gym.js';
import { log, logError } from './log.js';
import { PLANS, TRIAL_DAYS, TRIAL_WARN_DAYS, accessOf, plansFor } from './plans.js';
import { canEmail, sendEmail, trialEmail } from './report.js';
import { dueReports, ensureAccount, getAccount, markTrialMail, signInWithGoogle, trialsToMail, updateGoogle } from './supabase.js';

export { Gym } from './gym-object.js';

const SESSION_DAYS = 30;
const MAX_BODY = 20_000;
/** For answers made here. Files in public/ get theirs from public/_headers. */
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=31536000' };
const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SAFE, ...headers } });
const fail = (error, status, code) => json({ ok: false, error, code }, status);

/** Rough per-minute limit, counted by Cloudflare. `limiter` is a binding from wrangler.jsonc. */
const tooMany = async (limiter, key) => !!limiter && !(await limiter.limit({ key })).success;
const ip = (request) => request.headers.get('cf-connecting-ip') || 'unknown';

/* ---------------- cookies ---------------- */
const cookieName = (url, name) => (url.protocol === 'https:' ? '__Host-' : '') + name;
function cookie(url, name, value, maxAge) {
  return `${cookieName(url, name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;
}
function readCookie(request, url, name) {
  const want = cookieName(url, name) + '=';
  const hit = (request.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(want));
  return hit ? hit.slice(want.length) : '';
}
async function sessionUser(request, env, url) {
  const raw = readCookie(request, url, 'session');
  const text = raw && await open(env.APP_SECRET, 'session', raw);
  const s = text ? JSON.parse(text) : null;
  return s && s.exp > Date.now() ? s.uid : null;
}
const go = (location, cookies = []) => {
  const h = new Headers({ location, 'cache-control': 'no-store', ...SAFE });
  cookies.forEach((c) => h.append('set-cookie', c));
  return new Response(null, { status: 302, headers: h });
};

/* ---------------- Google sign-in ---------------- */
const ready = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SUPABASE_URL && env.SUPABASE_SECRET_KEY && env.APP_SECRET);

async function startSignIn(env, url, consent, hint) {
  if (!ready(env)) return go('/?error=setup');
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(48), consent };
  const to = authUrl(env, {
    redirectUri: url.origin + '/auth/callback', state: flow.state, consent, hint,
    nonceHash: hex(await sha256(flow.nonce)), challenge: b64url(await sha256(flow.verifier)),
  });
  return go(to, [cookie(url, 'flow', await seal(env.APP_SECRET, 'flow', JSON.stringify(flow)), 600)]);
}

async function finishSignIn(request, env, url) {
  const clear = cookie(url, 'flow', '', 0);
  const text = await open(env.APP_SECRET, 'flow', readCookie(request, url, 'flow'));
  const flow = text && JSON.parse(text);
  if (url.searchParams.get('error')) return go('/?error=cancelled', [clear]);
  if (!flow || flow.state !== url.searchParams.get('state') || !url.searchParams.get('code')) return go('/?error=expired', [clear]);
  try {
    const t = await exchangeCode(env, url.searchParams.get('code'), flow.verifier, url.origin + '/auth/callback');
    const user = await signInWithGoogle(env, { idToken: t.id_token, accessToken: t.access_token, nonce: flow.nonce });
    await ensureAccount(env, user);
    if (hasSheetAccess(t.scope)) {
      if (t.refresh_token) {
        await updateGoogle(env, user.id, { refresh_token_enc: await seal(env.APP_SECRET, 'google', t.refresh_token, user.id) });
      } else if (!flow.consent) {
        // Google only hands out the long-lived key on the permission screen, so show it if we have none.
        const account = await getAccount(env, user.id);
        if (!account.google.refresh_token_enc) return startSignIn(env, url, true, user.email);
      }
    }
    await gymOf(env, user.id).refresh(user.id); // the gym may still remember the account from before this sign-in
    const session = await seal(env.APP_SECRET, 'session', JSON.stringify({ uid: user.id, exp: Date.now() + SESSION_DAYS * 864e5 }));
    return go('/app', [clear, cookie(url, 'session', session, SESSION_DAYS * 86400)]);
  } catch (err) {
    logError('sign_in_failed', err);
    return go('/?error=failed', [clear]);
  }
}

/* ---------------- API ---------------- */
const gymOf = (env, uid) => env.GYM.get(env.GYM.idFromName(uid));

/** `note` collects what happened, for the log line. */
async function api(request, env, url, note) {
  const path = url.pathname;
  if (path === '/api/health' && request.method === 'GET') return json({ ok: ready(env) }, ready(env) ? 200 : 503);
  if (path === '/api/plans' && request.method === 'GET') return json({ ok: true, data: { plans: PLANS, trialDays: TRIAL_DAYS } });

  if (request.method !== 'GET') {
    // Only our own pages may change anything.
    if (request.headers.get('origin') !== url.origin) return fail('Not allowed', 403);
    if (!/^application\/json/.test(request.headers.get('content-type') || '')) return fail('Not allowed', 415);
  }
  if (path === '/api/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie(url, 'session', '', 0) });

  const uid = await sessionUser(request, env, url);
  if (!uid) return await tooMany(env.IP_LIMIT, 'api:' + ip(request)) ? busy() : fail('Please sign in.', 401, 'signed_out');
  if (await tooMany(env.USER_LIMIT, uid)) return busy();

  if (path === '/api/me' && request.method === 'GET') {
    const a = await gymOf(env, uid).refresh(uid);
    if (!a) return json({ ok: false, error: 'Please sign in again.', code: 'signed_out' }, 401, { 'set-cookie': cookie(url, 'session', '', 0) });
    const id = a.google.spreadsheet_id;
    return json({ ok: true, data: {
      name: a.name, email: a.email, gym: a.gym, whatsapp: a.whatsapp,
      googleOk: !!a.google.refresh_token_enc, sheetUrl: id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : null,
      access: accessOf(a.sub), plans: plansFor(a.kind), warnDays: TRIAL_WARN_DAYS,
      billing: false, // turns on when Razorpay is connected
      email_reports: canEmail(env),
      picker: env.GOOGLE_API_KEY && env.GOOGLE_APP_ID ? { key: env.GOOGLE_API_KEY, appId: env.GOOGLE_APP_ID } : null,
    } });
  }
  if (request.method !== 'POST') return fail('Not found', 404);

  const text = await request.text();
  if (text.length > MAX_BODY) return fail('That is too much text to save.', 413);
  let body = null;
  try { body = JSON.parse(text); } catch { /* answered below */ }
  if (!body || typeof body !== 'object') return fail('Not allowed', 400);
  const gym = gymOf(env, uid);
  const run = async (job, ...args) => {
    const out = await gym.run(uid, job, args);
    note.code = out.code;
    return json(out, out.ok ? 200 : out.code === 'signed_out' ? 401 : out.code === 'plan_needed' ? 402 : 400);
  };
  if (path === '/api/setup') return run('setup', { gym: body.gym, whatsapp: body.whatsapp, type: body.type === 'trainer' ? 'trainer' : 'gym', replace: body.replace === true });
  if (path === '/api/use-sheet') return run('useSheet', body.id);
  if (path === '/api/picker-token') return run('pickerToken');
  if (path === '/api/push-key') return run('pushKey');
  if (path === '/api/push-on') return run('pushOn', body.endpoint);
  if (path === '/api/push-off') return run('pushOff', body.endpoint);
  if (path === '/api') {
    note.action = String(body.action).slice(0, 30);
    if (body.action === 'sendReportNow') return run('report', url.origin);
    const once = request.headers.get('idempotency-key') || '';
    return run('action', String(body.action), Array.isArray(body.args) ? body.args : [], /^[\w-]{16,64}$/.test(once) ? once : undefined);
  }
  return fail('Not found', 404);
}

const busy = () => json({ ok: false, error: 'Too many taps at once. Wait a minute and try again.', code: 'slow_down' }, 429, { 'retry-after': '60' });

/** One log line per call. Chart the 95th percentile of `ms` in Cloudflare; see SAAS-SETUP.md. */
async function loggedApi(request, env, url) {
  const from = Date.now(), note = {};
  let res;
  try { res = await api(request, env, url, note); } catch (err) {
    logError('api_failed', err, { path: url.pathname });
    res = fail('Something went wrong. Please try again.', 500);
  }
  log('api', { path: url.pathname, ...note, status: res.status, ms: Date.now() - from });
  return res;
}

/* ---------------- mornings ---------------- */
async function mornings(env) {
  if (!ready(env) || !env.APP_URL) return;
  const due = await dueReports(env, today(), hourNow(), 20);
  await Promise.all(due.map(async ({ user_id }) => {
    const out = await gymOf(env, user_id).run(user_id, 'morning', [env.APP_URL.replace(/\/$/, '')]);
    // Nobody to retry for: plan over, or Google must be reconnected in the app.
    if (!out.ok && out.code) await updateGoogle(env, user_id, { last_report_date: today() });
    else if (!out.ok) await updateGoogle(env, user_id, {}); // moves to the back of the queue
  }));
}

/** Tells owners by email that their free trial is ending, then that it has ended. Never at night. */
async function trialMails(env, at) {
  const hour = hourNow(at);
  if (!ready(env) || !env.APP_URL || !canEmail(env) || hour < 8 || hour >= 21) return;
  for (const t of await trialsToMail(env, TRIAL_WARN_DAYS, 20)) {
    try {
      await sendEmail(env, t.profiles.email, trialEmail(t.mail, t.profiles, t.trial_ends_at, env.APP_URL.replace(/\/$/, '')), `trial-${t.mail}-${t.user_id}`);
      await markTrialMail(env, t.user_id, t.mail);
      log('trial_email_sent', { mail: t.mail });
    } catch (err) { logError('trial_email_failed', err); } // tried again in ten minutes
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      // Digital Asset Links for the Android app (removes the browser bar in the APK).
      if (url.pathname === '/.well-known/assetlinks.json') {
        if (!env.TWA_PACKAGE || !env.TWA_SHA256) return new Response('Not configured', { status: 404 });
        return json([{ relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: env.TWA_PACKAGE,
            sha256_cert_fingerprints: String(env.TWA_SHA256).split(',').map((s) => s.trim()).filter(Boolean) } }]);
      }
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await loggedApi(request, env, url);
      if (url.pathname.startsWith('/auth/') && await tooMany(env.IP_LIMIT, 'auth:' + ip(request))) return go('/?error=busy');
      if (url.pathname === '/auth/google') return await startSignIn(env, url, url.searchParams.has('reconnect'));
      if (url.pathname === '/auth/callback') return await finishSignIn(request, env, url);
      if (url.pathname === '/' && !url.search && env.APP_SECRET && await sessionUser(request, env, url)) return go('/app');
    } catch (err) {
      logError('page_failed', err, { path: url.pathname });
      return go('/?error=failed');
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(mornings(env)); ctx.waitUntil(trialMails(env, event.scheduledTime)); },
};
