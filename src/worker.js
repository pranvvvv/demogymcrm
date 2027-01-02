/**
 * GymOS SaaS on Cloudflare.
 *   /               landing page, or the app if already signed in
 *   /app            the gym app (public/app.html)
 *   /admin          dashboard for the GymOS admin only (src/admin.js)
 *   /auth/google    sign in with Google and allow Sheets, in one step
 *   /api/*          account, sheet setup and gym actions
 *   /api/razorpay   Razorpay tells us about payments (src/pay.js)
 *   /iclock/*       fingerprint and face machines bring check-ins (src/machine.js)
 *   /api/health     used after each deploy to decide whether to roll back
 *   cron            morning alerts, trial emails and WhatsApp test reminders
 * Settings are listed in SAAS-SETUP.md.
 */
import { change, dashboard, isAdmin } from './admin.js';
import { canCollect } from './collect.js';
import { staffName } from './gym-object.js';
import { isCode } from './guest.js';
import { cleanZone } from './clock.js';
import { COUNTRIES } from '../public/countries.js';
import { b64url, hex, open, randomToken, seal, sha256 } from './crypto.js';
import { AppError, authUrl, exchangeCode, hasSheetAccess } from './google.js';
import { hourNow, today } from './gym.js';
import { log, logError } from './log.js';
import { isMachineCall, machineCall } from './machine.js';
import { MONEY, PLANS, TRIAL_DAYS, TRIAL_WARN_DAYS, accessOf, marketOf, plansFor, priceText } from './plans.js';
import { openOffer } from './offer.js';
import { readText } from './read-text.js';
import { canPay, dodoWebhook, newOrder, payLive, settle, webhook } from './pay.js';
import { canEmail, sendEmail, trialEmail } from './report.js';
import { dueReports, ensureAccount, getAccount, logUse, markTrialMail, saveError, signInWithGoogle, trialsToMail, updateGoogle } from './supabase.js';

export { Gym } from './gym-object.js';

const SESSION_DAYS = 30;
const MAX_BODY = 20_000;
/** For answers made here. Files in public/ get theirs from public/_headers. */
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'strict-transport-security': 'max-age=31536000',
  'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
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
/** Who is signed in: { uid, staff }. `staff` is their email when they help in somebody else's gym. */
async function session(request, env, url) {
  const raw = readCookie(request, url, 'session');
  const text = raw && await open(env.APP_SECRET, 'session', raw);
  const s = text ? JSON.parse(text) : null;
  return s && s.exp > Date.now() ? { uid: s.uid, staff: s.staff || '' } : null;
}
const sessionUser = async (...a) => { const s = await session(...a); return s && !s.staff ? s.uid : null; };
const go = (location, cookies = []) => {
  const h = new Headers({ location, 'cache-control': 'no-store', ...SAFE });
  cookies.forEach((c) => h.append('set-cookie', c));
  return new Response(null, { status: 302, headers: h });
};

/* ---------------- Google sign-in ---------------- */
const ready = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SUPABASE_URL && env.SUPABASE_SECRET_KEY && env.APP_SECRET);

async function startSignIn(env, url, consent, hint, next = url.searchParams.get('next') === 'admin' ? '/admin' : '/app', staff = false) {
  if (!ready(env)) return go('/?error=setup');
  const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(48), consent, next, staff };
  const to = authUrl(env, {
    redirectUri: url.origin + '/auth/callback', state: flow.state, consent, hint, staff,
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
    if (flow.staff) return await staffSignIn(env, url, t.id_token, flow, clear);
    const user = await signInWithGoogle(env, { idToken: t.id_token, accessToken: t.access_token, nonce: flow.nonce });
    await ensureAccount(env, user, COUNTRIES.some((c) => c.id === request.cf?.country) ? request.cf.country : '');
    if (hasSheetAccess(t.scope)) {
      if (t.refresh_token) {
        await updateGoogle(env, user.id, { refresh_token_enc: await seal(env.APP_SECRET, 'google', t.refresh_token, user.id) });
      } else if (!flow.consent) {
        // Google only hands out the long-lived key on the permission screen, so show it if we have none.
        const account = await getAccount(env, user.id);
        if (!account.google.refresh_token_enc) return startSignIn(env, url, true, user.email, flow.next);
      }
    }
    await gymOf(env, user.id).refresh(user.id); // the gym may still remember the account from before this sign-in
    const pass = await seal(env.APP_SECRET, 'session', JSON.stringify({ uid: user.id, exp: Date.now() + SESSION_DAYS * 864e5 }));
    return go(flow.next || '/app', [clear, cookie(url, 'session', pass, SESSION_DAYS * 86400)]);
  } catch (err) {
    logError('sign_in_failed', err);
    await saveError(env, 'sign-in', err);
    return go('/?error=failed', [clear]);
  }
}

/** Staff only show Google who they are. They get no account here and no access to any Drive. Google gave us this token itself, over its own connection, so it is not checked again. */
async function staffSignIn(env, url, idToken, flow, clear) {
  const who = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
  if (who.aud !== env.GOOGLE_CLIENT_ID || who.nonce !== hex(await sha256(flow.nonce)) || who.email_verified !== true) return go('/?error=failed', [clear]);
  const email = String(who.email).toLowerCase();
  for (const uid of await gymOf(env, await staffName(email)).staffGyms()) {
    if (!await gymOf(env, uid).hasStaff(email)) continue;
    const pass = await seal(env.APP_SECRET, 'session', JSON.stringify({ uid, staff: email, exp: Date.now() + SESSION_DAYS * 864e5 }));
    return go('/app', [clear, cookie(url, 'session', pass, SESSION_DAYS * 86400)]);
  }
  return go('/?error=staff', [clear]);
}

/* ---------------- API ---------------- */
const gymOf = (env, uid) => env.GYM.get(env.GYM.idFromName(uid));
/** From the pages for members. What is wrong with the gym's account is not their business, so it is never said. */
async function guestApi(request, env, url, note) {
  if (await tooMany(env.IP_LIMIT, 'guest:' + ip(request))) return busy();
  const { body, refused } = await readBody(request);
  if (refused) return refused;
  const gone = () => fail('This link does not work any more. Please ask for a new one.', 404);
  if (!isCode(body.code)) return gone();
  const uid = await gymOf(env, 'link:' + body.code).linkWhose();
  if (!uid) return gone();
  note.action = 'guest:' + String(body.do).slice(0, 10);
  const out = await gymOf(env, uid).run(uid, 'guest', [String(body.do), body]);
  if (out.ok) return json(out);
  note.code = out.code;
  return fail(out.code || /went wrong|Google/.test(out.error) ? 'This page is not available right now. Please ask at the front desk.' : out.error, 400);
}

/** `note` collects what happened, for the log line. */
async function api(request, env, url, note, ctx) {
  const path = url.pathname;
  if (path === '/api/health' && request.method === 'GET') return json({ ok: ready(env) }, ready(env) ? 200 : 503);
  if (path === '/api/plans' && request.method === 'GET') return json({ ok: true, data: { plans: PLANS, trialDays: TRIAL_DAYS } });
  if (path === '/api/offer' && request.method === 'GET') return json({ ok: true, data: await openOffer(env) });

  if (path === '/api/razorpay' && request.method === 'POST') { // signed by Razorpay, so it needs no sign-in
    const status = await webhook(env, request, (user) => gymOf(env, user).refresh(user));
    return json({ ok: status === 200 }, status);
  }

  if (path === '/api/dodo' && request.method === 'POST') { // signed by Dodo
    const status = await dodoWebhook(env, request, (user) => gymOf(env, user).refresh(user));
    return json({ ok: status === 200 }, status);
  }

  if (request.method !== 'GET') {
    // Only our own pages may change anything.
    if (request.headers.get('origin') !== url.origin) return fail('Not allowed', 403);
    if (!/^application\/json/.test(request.headers.get('content-type') || '')) return fail('Not allowed', 415);
  }
  if (path === '/api/logout' && request.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie(url, 'session', '', 0) });

  if (path === '/api/member' && request.method === 'POST') return guestApi(request, env, url, note);

  const who = await session(request, env, url), uid = who && who.uid, staff = who ? who.staff : '';
  if (!uid) return await tooMany(env.IP_LIMIT, 'api:' + ip(request)) ? busy() : fail('Please sign in.', 401, 'signed_out');
  if (await tooMany(env.USER_LIMIT, staff ? uid + staff : uid)) return busy();
  if (staff && !['/api', '/api/me', '/api/attendance', '/api/links'].includes(path)) return fail('Only the owner can do this.', 403);

  if (path.startsWith('/api/admin/')) return adminApi(request, env, path, uid, note);
  if (path === '/api/me' && request.method === 'GET') {
    const a = await gymOf(env, uid).refresh(uid);
    if (!a) return json({ ok: false, error: 'Please sign in again.', code: 'signed_out' }, 401, { 'set-cookie': cookie(url, 'session', '', 0) });
    const id = a.google.spreadsheet_id;
    if (staff) {
      const me = await gymOf(env, uid).hasStaff(staff);
      if (!me) return json({ ok: false, error: 'Please sign in again.', code: 'signed_out' }, 401, { 'set-cookie': cookie(url, 'session', '', 0) });
      return json({ ok: true, data: { staff: true, name: me.name || staff, email: staff, gym: a.gym, kind: a.kind, whatsapp: '', googleOk: !!a.google.refresh_token_enc, sheetUrl: null, hasSheet: !!id,
        access: { ok: accessOf(a.sub).ok, status: 'staff', daysLeft: 99 }, plans: [], money: MONEY.IN, country: a.country } });
    }
    ctx.waitUntil(logUse(env, uid, today(), 1, 0));
    return json({ ok: true, data: {
      name: a.name, email: a.email, gym: a.gym, kind: a.kind, whatsapp: a.whatsapp,
      googleOk: !!a.google.refresh_token_enc, sheetUrl: id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : null,
      access: accessOf(a.sub), plans: plansFor(a.kind, a.country), money: MONEY[marketOf(a.country)], country: a.country, warnDays: TRIAL_WARN_DAYS,
      admin: isAdmin(env, a) || undefined,
      billing: canPay(env, a), collect: canCollect(env) || undefined, autoEmail: env.AUTO_EMAIL === 'on' && canEmail(env) || undefined,
      picker: env.GOOGLE_API_KEY && env.GOOGLE_APP_ID ? { key: env.GOOGLE_API_KEY, appId: env.GOOGLE_APP_ID } : null,
    } });
  }
  if (request.method !== 'POST') return fail('Not found', 404);

  const { body, refused } = await readBody(request);
  if (refused) return refused;
  const gym = gymOf(env, uid);
  // Not through the gym's queue: that one is closed to owners whose plan has ended.
  if (path === '/api/pay/order' || path === '/api/pay/check') {
    try {
      if (path === '/api/pay/order') return json({ ok: true, data: await newOrder(env, uid, body.plan, url.origin) });
      const paid = !!await settle(env, body.order, uid);
      if (paid) await gym.refresh(uid);
      return json({ ok: true, data: { paid } });
    } catch (err) {
      if (err instanceof AppError) return fail(err.message, 400);
      logError('payment_failed', err);
      ctx.waitUntil(saveError(env, 'payment', err, uid));
      return fail('Could not reach the payment service. Please try again in a minute.', 502);
    }
  }
  const run = async (job, ...args) => {
    const out = await gym.run(uid, job, args, staff);
    note.code = out.code;
    if (out.ok && job === 'action' && args[0] !== 'getData') ctx.waitUntil(logUse(env, uid, today(), 0, 1));
    return json(out, out.ok ? 200 : out.code === 'signed_out' ? 401 : out.code === 'plan_needed' ? 402 : 400);
  };
  if (path === '/api/setup') return run('setup', { gym: body.gym, whatsapp: body.whatsapp, type: body.type === 'trainer' ? 'trainer' : 'gym', country: body.country, zone: String(body.zone || ''), replace: body.replace === true });
  if (path === '/api/use-sheet') return run('useSheet', body.id);
  if (path === '/api/picker-token') return run('pickerToken');
  if (path === '/api/push-key') return run('pushKey');
  if (path === '/api/push-on') return run('pushOn', body.endpoint);
  if (path === '/api/push-off') return run('pushOff', body.endpoint);
  if (path === '/api/links') return run('links', { member: body.member, fresh: !staff && body.fresh === true });
  if (path === '/api/staff') return run('staff', String(body.do), { email: body.email, name: body.name });
  if (path === '/api/collect') return run('collect', String(body.do), { by: body.by, key: body.key, member: body.member });
  if (path === '/api/attendance') {
    note.action = 'attendance:' + String(body.do).slice(0, 10);
    return run('attendance', String(body.do), { serial: body.serial, name: body.name, zone: body.zone, number: body.number, member: body.member });
  }
  if (path === '/api') {
    note.action = String(body.action).slice(0, 30);
    const once = request.headers.get('idempotency-key') || '';
    return run('action', String(body.action), Array.isArray(body.args) ? body.args : [], /^[\w-]{16,64}$/.test(once) ? once : undefined);
  }
  return fail('Not found', 404);
}

async function readBody(request) {
  const text = await readText(request, MAX_BODY);
  if (text === null) return { refused: fail('That is too much text to save.', 413) };
  let body = null;
  try { body = JSON.parse(text); } catch { /* answered below */ }
  return body && typeof body === 'object' ? { body } : { refused: fail('Not allowed', 400) };
}

/** Everyone but the admin gets the same answer as for an address that does not exist. */
async function adminApi(request, env, path, uid, note) {
  const admin = await getAccount(env, uid);
  if (!isAdmin(env, admin)) return fail('Not found', 404);
  if (path === '/api/admin/data' && request.method === 'GET') return json({ ok: true, data: await dashboard(env) });
  if (path !== '/api/admin/do' || request.method !== 'POST') return fail('Not found', 404);
  const { body, refused } = await readBody(request);
  if (refused) return refused;
  note.action = 'admin:' + String(body.action).slice(0, 20);
  try { return json({ ok: true, data: await change(env, admin, body, (id) => gymOf(env, id)) }); } catch (err) {
    if (err instanceof AppError) return fail(err.message, 400);
    throw err;
  }
}

/** The page itself holds no accounts, but only the admin has a reason to see it. /admin?demo shows made-up ones. */
async function adminPage(request, env, url) {
  if (!url.searchParams.has('demo')) {
    const uid = env.APP_SECRET && await sessionUser(request, env, url);
    if (!uid) return go('/auth/google?next=admin');
    if (!isAdmin(env, await getAccount(env, uid))) return go('/app');
  }
  return env.ASSETS.fetch(request);
}

/** Visitors from the UK and the USA see the prices there. Any page can be looked at as if from there: /?in=GB */
async function localPage(request, env, url) {
  const res = await env.ASSETS.fetch(request), market = marketOf(url.searchParams.get('in') || request.cf?.country);
  if (market === 'IN' || !/text\/html/.test(res.headers.get('content-type') || '')) return res;
  const out = new Response(res.body, res);
  out.headers.delete('etag'); // the file is the same everywhere, this page is not
  out.headers.set('cache-control', 'private, no-store');
  return new HTMLRewriter()
    .on('[data-price]', { element(el) { const [kind, id, per] = el.getAttribute('data-price').split(' '), p = plansFor(kind, market).find((x) => x.id === id); el.setInnerContent(priceText(per ? Math.round(p.price / p.months) : p.price, market)); } })
    .on('a[href^="/app?demo"]', { element(el) { el.setAttribute('href', el.getAttribute('href') + '&in=' + market); } })
    .on('[data-only]', { element(el) { if (el.getAttribute('data-only') !== market && el.getAttribute('data-only') !== 'abroad') el.remove(); else el.removeAttribute('hidden'); } })
    .transform(out);
}

/** One page for all of them; m.js looks at the address. The address holds a member's key, so it must not travel on to other sites. */
async function memberPage(request, env, url) {
  const res = await env.ASSETS.fetch(new Request(url.origin + '/m', { headers: request.headers })), out = new Response(res.body, res);
  out.headers.set('referrer-policy', 'no-referrer');
  out.headers.set('x-robots-tag', 'noindex');
  return out;
}

const busy = () => json({ ok: false, error: 'Too many taps at once. Wait a minute and try again.', code: 'slow_down' }, 429, { 'retry-after': '60' });

/** One log line per call. Chart the 95th percentile of `ms` in Cloudflare; see SAAS-SETUP.md. */
async function loggedApi(request, env, url, ctx) {
  const from = Date.now(), note = {};
  let res;
  try { res = await api(request, env, url, note, ctx); } catch (err) {
    logError('api_failed', err, { path: url.pathname });
    ctx.waitUntil(saveError(env, url.pathname, err));
    res = fail('Something went wrong. Please try again.', 500);
  }
  log('api', { path: url.pathname, ...note, status: res.status, ms: Date.now() - from });
  return res;
}

/* ---------------- mornings ---------------- */
/** Every gym has its own morning, by its own clock. */
async function mornings(env, at) {
  if (!ready(env) || !env.APP_URL) return;
  const due = await dueReports(env, at, 20);
  await Promise.all(due.map(async ({ user_id, day }) => {
    const out = await gymOf(env, user_id).run(user_id, 'morning', [env.APP_URL.replace(/\/$/, ''), day]);
    // Nobody to retry for: plan over, or Google must be reconnected in the app.
    if (!out.ok && out.code) await updateGoogle(env, user_id, { last_report_date: day });
    else if (!out.ok) await updateGoogle(env, user_id, {}); // moves to the back of the queue
  }));
}

/** Tells owners by email that their free trial is ending, then that it has ended. Never at night. */
async function trialMails(env, at) {
  if (!ready(env) || !env.APP_URL || !canEmail(env)) return;
  const zoneOf = (t) => { const g = t.profiles.google_connections; return cleanZone((Array.isArray(g) ? g[0] : g || {})?.zone); };
  const awake = (await trialsToMail(env, TRIAL_WARN_DAYS, 200)).filter((t) => { const h = hourNow(at, zoneOf(t)); return h >= 8 && h < 21; });
  for (const t of awake.slice(0, 20)) {
    try {
      await sendEmail(env, t.profiles.email, trialEmail(t.mail, t.profiles, t.trial_ends_at, env.APP_URL.replace(/\/$/, ''), payLive(env, t.profiles), zoneOf(t)), `trial-${t.mail}-${t.user_id}`);
      await markTrialMail(env, t.user_id, t.mail);
      log('trial_email_sent', { mail: t.mail });
    } catch (err) { logError('trial_email_failed', err); await saveError(env, 'trial email', err, t.user_id); } // tried again in ten minutes
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      // Digital Asset Links for the Android app (removes the browser bar in the APK).
      if (url.pathname === '/.well-known/assetlinks.json') {
        if (!env.TWA_PACKAGE || !env.TWA_SHA256) return new Response('Not configured', { status: 404 });
        return json([{ relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: env.TWA_PACKAGE,
            sha256_cert_fingerprints: String(env.TWA_SHA256).split(',').map((s) => s.trim()).filter(Boolean) } }]);
      }
      if (isMachineCall(url.pathname)) {
        if (await tooMany(env.MACHINE_LIMIT, ip(request))) return new Response('Too many calls', { status: 429, headers: SAFE });
        return await machineCall(request, env, url, (uid) => gymOf(env, uid)).catch((err) => { logError('machine_failed', err); return new Response('Try again later', { status: 503, headers: SAFE }); });
      }
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await loggedApi(request, env, url, ctx);
      if (url.pathname.startsWith('/auth/') && await tooMany(env.IP_LIMIT, 'auth:' + ip(request))) return go('/?error=busy');
      if (url.pathname === '/auth/google') return await startSignIn(env, url, url.searchParams.has('reconnect'), undefined, undefined, url.searchParams.has('staff'));
      if (url.pathname === '/auth/callback') return await finishSignIn(request, env, url);
      if (url.pathname === '/admin' || url.pathname === '/admin.html') return await adminPage(request, env, url);
      if (url.pathname === '/' && !url.search && env.APP_SECRET && await session(request, env, url)) return go('/app');
      if (/^\/(m|join|in)\//.test(url.pathname) || url.pathname === '/thanks') return await memberPage(request, env, url);
      if (url.pathname === '/' || url.pathname === '/terms') return await localPage(request, env, url);
    } catch (err) {
      logError('page_failed', err, { path: url.pathname });
      return go('/?error=failed');
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(mornings(env, event.scheduledTime)); ctx.waitUntil(trialMails(env, event.scheduledTime)); },
};
