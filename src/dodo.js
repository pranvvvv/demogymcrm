/**
 * Dodo Payments, for owners in the UK and the USA. Dodo sells on our behalf, so it works out and pays the VAT and sales tax there.
 * Same idea as pay.js: the browser is never believed. A payment is looked up at Dodo with our secret key, and saving it twice opens the plan once.
 * Everything here stays off until all three settings exist: DODO_API_KEY, DODO_WEBHOOK_SECRET and DODO_PRODUCTS.
 * DODO_PRODUCTS says which product at Dodo is which plan: {"GB-gym-monthly":"pdt_...", ...}
 */
import { log } from './log.js';

const products = (env) => { try { return Object(JSON.parse(env.DODO_PRODUCTS || '{}')); } catch { return {}; } };
/** '' when off, 'test' with Dodo's test key, 'live' with a real one. */
export function dodoMode(env) {
  if (!env.DODO_API_KEY || !env.DODO_WEBHOOK_SECRET || !Object.keys(products(env)).length) return '';
  return env.DODO_LIVE === 'on' ? 'live' : 'test';
}
async function dodo(env, method, path, body) {
  const res = await fetch(`https://${dodoMode(env) === 'live' ? 'live' : 'test'}.dodopayments.com` + path, {
    method, signal: AbortSignal.timeout(15000), body: body && JSON.stringify(body),
    headers: { authorization: 'Bearer ' + env.DODO_API_KEY, ...(body ? { 'content-type': 'application/json' } : {}) },
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Dodo answered ${res.status} to ${method} ${path.split('/')[1]}: ${String(out.message || out.code || '').slice(0, 120)}`);
  return out;
}

/** Answers the address of Dodo's own payment page, or null when this plan has no product there yet. */
export async function dodoCheckout(env, account, market, plan, back) {
  const product_id = products(env)[`${market}-${account.kind === 'trainer' ? 'trainer' : 'gym'}-${plan.id}`];
  if (!product_id) return null;
  const out = await dodo(env, 'POST', '/checkouts', {
    product_cart: [{ product_id, quantity: 1 }], customer: { email: account.email, name: account.name || account.gym || 'GymOS' }, return_url: back,
    metadata: { app: 'gymos', user: account.id, plan: plan.id, months: String(plan.months) },
  });
  if (!/^https:\/\/[\w.-]+\.dodopayments\.com\//.test(String(out.checkout_url))) throw new Error('Dodo gave no payment page.');
  return out.checkout_url;
}

export const isDodoPayment = (id) => /^pay_\w{6,60}$/.test(String(id));
/** What was paid, or null when it is not ours or not paid. */
export async function dodoPayment(env, id) {
  const p = await dodo(env, 'GET', '/payments/' + id), m = p.metadata || {};
  if (m.app !== 'gymos' || p.status !== 'succeeded' || !(p.total_amount > 0)) return null;
  return { ref: p.payment_id || id, user: m.user, plan: m.plan, months: Number(m.months), minor: p.total_amount, currency: String(p.currency).toUpperCase() };
}

/** Standard Webhooks: a signature over the ID, the time and the text, so an old call cannot be sent again. */
export async function dodoSigned(env, headers, text, now = Date.now()) {
  const id = headers.get('webhook-id') || '', at = headers.get('webhook-timestamp') || '', given = (headers.get('webhook-signature') || '').split(' ').map((s) => s.split(',')).filter(([v]) => v === 'v1');
  if (!id || Math.abs(now / 1000 - Number(at)) > 300 || !given.length) return false;
  let raw;
  try { raw = Uint8Array.from(atob(env.DODO_WEBHOOK_SECRET.replace(/^whsec_/, '')), (c) => c.charCodeAt(0)); } catch { log('dodo_secret_odd', { level: 'error' }); return false; }
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']), bytes = new TextEncoder().encode(`${id}.${at}.${text}`);
  for (const [, sig] of given) {
    try { if (await crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)), bytes)) return true; } catch { /* not base64 */ }
  }
  return false;
}
