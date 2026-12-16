/**
 * Cloudflare Worker for Gym CRM.
 * - Serves the app from /public (static assets).
 * - /api forwards to the Google Apps Script web app and adds the secret API key.
 * Settings (Cloudflare dashboard > Worker > Settings > Variables and secrets):
 *   GAS_URL  (text)   = Apps Script web app /exec URL  (also set in wrangler.jsonc)
 *   GAS_KEY  (secret) = same value as "API key" in the sheet's Settings tab
 */
const ACTIONS = ['getData', 'saveClient', 'markPaid', 'renewClient', 'deleteClient', 'markReminded', 'sendReportNow'];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function callGas(env, action, args) {
  if (!env.GAS_URL) return { ok: false, error: 'GAS_URL is not set in Cloudflare.' };
  const res = await fetch(env.GAS_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, args, key: env.GAS_KEY || '' }),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    if (/accounts\.google\.com|Sign in/i.test(text))
      return { ok: false, error: 'Apps Script asked for a Google sign-in. Redeploy it with "Who has access: Anyone".' };
    return { ok: false, error: 'Apps Script did not return JSON (status ' + res.status + '). Redeploy with a new version.' };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Digital Asset Links for the Android app (removes the browser bar in the APK).
    // Set TWA_PACKAGE and TWA_SHA256 in Cloudflare variables after building the APK.
    if (url.pathname === '/.well-known/assetlinks.json') {
      if (!env.TWA_PACKAGE || !env.TWA_SHA256) return new Response('Not configured', { status: 404 });
      return json([{ relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: env.TWA_PACKAGE,
          sha256_cert_fingerprints: String(env.TWA_SHA256).split(',').map(s => s.trim()).filter(Boolean) } }]);
    }
    if (url.pathname === '/api') {
      try {
        if (request.method === 'GET') return json(await callGas(env, 'getData', []));
        if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);
        const body = await request.json().catch(() => ({}));
        if (!ACTIONS.includes(body.action)) return json({ ok: false, error: 'Unknown action' }, 400);
        return json(await callGas(env, body.action, Array.isArray(body.args) ? body.args : []));
      } catch (e) {
        return json({ ok: false, error: String(e && e.message || e) }, 502);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
