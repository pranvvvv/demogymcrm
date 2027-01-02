/**
 * Razorpay. An owner picks a plan, pays in Razorpay's own window, and the plan opens.
 * Nothing the browser says is believed: every payment is looked up at Razorpay with our secret key before it counts.
 * The browser asks for that look-up right after paying, and Razorpay's webhook asks too in case the browser was closed.
 * Saving is keyed by the payment's ID, so asking twice opens the plan once.
 */
import { isAdmin } from './admin.js';
import { AppError } from './google.js';
import { log, logError } from './log.js';
import { dodoCheckout, dodoMode, dodoPayment, dodoSigned, isDodoPayment } from './dodo.js';
import { accessOf, marketOf, plansFor } from './plans.js';
import { readText } from './read-text.js';
import { addPayment, getAccount, saveError } from './supabase.js';

/** '' when off, 'test' with Razorpay's test keys, 'live' with real ones. Live also needs the webhook, or a closed browser could lose a payment. */
export function payMode(env) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return '';
  if (!env.RAZORPAY_KEY_ID.startsWith('rzp_live_')) return 'test';
  return env.RAZORPAY_WEBHOOK_SECRET ? 'live' : '';
}
/** Owners in the UK and the USA pay through Dodo, everybody else through Razorpay. */
const modeFor = (env, country) => (marketOf(country) === 'IN' ? payMode(env) : dodoMode(env));
export const payLive = (env, { country }) => modeFor(env, country) === 'live';
/** Test cards are free, so with test keys only the admin may pay. */
export const canPay = (env, account) => modeFor(env, account.country) === 'live' || (modeFor(env, account.country) === 'test' && isAdmin(env, account));

async function razorpay(env, method, path, body) {
  const res = await fetch('https://api.razorpay.com/v1' + path, {
    method, signal: AbortSignal.timeout(15000), body: body && JSON.stringify(body),
    headers: { authorization: 'Basic ' + btoa(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET), ...(body ? { 'content-type': 'application/json' } : {}) },
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Razorpay answered ${res.status} to ${method} ${path.replace(/_\w+/g, '_…')}: ${(out.error && out.error.description) || ''}`);
  return out;
}

/** The price comes from our own list, and the order remembers who it is for. */
export async function newOrder(env, uid, planId, appUrl) {
  const account = await getAccount(env, uid);
  if (!account || !canPay(env, account)) throw new AppError('Online payment is not open yet.');
  if (accessOf(account.sub).status === 'blocked') throw new AppError('Your account is paused. Please contact us.');
  const plan = plansFor(account.kind, account.country).find((p) => p.id === planId), market = marketOf(account.country);
  if (!plan) throw new AppError('Please pick a plan.');
  if (market !== 'IN') {
    const url = await dodoCheckout(env, account, market, plan, appUrl + '/app?paid');
    if (!url) throw new AppError('Online payment is not open for this plan yet.');
    return { url };
  }
  const order = await razorpay(env, 'POST', '/orders', {
    amount: plan.price * 100, currency: 'INR', notes: { app: 'gymos', user: uid, plan: plan.id, months: String(plan.months) },
  });
  return { order: order.id, key: env.RAZORPAY_KEY_ID, amount: order.amount, plan: plan.name };
}

const isOrder = (id) => /^order_\w{6,40}$/.test(String(id));

/** Opens the plan if this order is paid. Answers the user's ID, or null when there is nothing to open. `uid` is set when an owner asks. */
export async function settle(env, orderId, uid) {
  if (isDodoPayment(orderId) && dodoMode(env)) return settleDodo(env, orderId, uid);
  if (!payMode(env) || !isOrder(orderId)) throw new AppError('Payment not found.');
  const order = await razorpay(env, 'GET', '/orders/' + orderId);
  const { app, user, plan, months } = order.notes || {};
  if (app !== 'gymos') return null; // the same Razorpay account may sell other things
  if (uid && user !== uid) throw new AppError('Payment not found.');
  const find = async () => (await razorpay(env, 'GET', `/orders/${orderId}/payments`)).items.find((p) => p.status === 'captured' || p.status === 'authorized');
  let paid = await find();
  if (paid && paid.status === 'authorized') {
    // Money that is only held goes back to the payer by itself, so take it now. Razorpay may be doing the same at this moment.
    try { paid = await razorpay(env, 'POST', `/payments/${paid.id}/capture`, { amount: paid.amount, currency: paid.currency }); } catch (err) {
      paid = await find();
      if (paid && paid.status === 'authorized') throw err;
    }
  }
  if (!paid || paid.status !== 'captured' || paid.currency !== 'INR' || paid.amount < order.amount) return null;
  const account = await getAccount(env, user);
  if (!account) {
    await saveError(env, 'payment', new Error(`${paid.id} was paid for an account that no longer exists. Refund it in Razorpay.`));
    return null;
  }
  if (!canPay(env, account)) return null;
  const test = payMode(env) === 'test';
  await addPayment(env, { user, plan, months: Number(months), paise: order.amount, via: test ? 'Razorpay test' : 'Razorpay', ref: paid.id, note: paid.id });
  log('payment_saved', { plan, test });
  return user;
}

/** The same for a payment at Dodo, which already says who it is for. */
async function settleDodo(env, id, uid) {
  const paid = await dodoPayment(env, id);
  if (!paid) return null;
  if (uid && paid.user !== uid) throw new AppError('Payment not found.');
  const account = await getAccount(env, paid.user);
  if (!account) {
    await saveError(env, 'payment', new Error(`${id} was paid for an account that no longer exists. Refund it in Dodo.`));
    return null;
  }
  const test = dodoMode(env) === 'test';
  if (test && !isAdmin(env, account)) return null;
  await addPayment(env, { user: paid.user, plan: paid.plan, months: paid.months, paise: paid.minor, currency: paid.currency, via: test ? 'Dodo test' : 'Dodo', ref: paid.ref, note: paid.ref });
  log('payment_saved', { plan: paid.plan, test });
  return paid.user;
}
/** Dodo calling us. Like Razorpay, it tries again until it gets a 200. */
export async function dodoWebhook(env, request, opened) {
  if (!dodoMode(env)) return 404;
  const text = await readText(request, 200_000);
  if (text === null) return 413;
  if (!await dodoSigned(env, request.headers, text)) return 400;
  const { type, data = {} } = JSON.parse(text);
  if (type !== 'payment.succeeded' || !isDodoPayment(data.payment_id)) return 200;
  try {
    const user = await settleDodo(env, data.payment_id);
    if (user) await opened(user);
    return 200;
  } catch (err) {
    logError('payment_webhook_failed', err);
    await saveError(env, 'payment', err);
    return 500;
  }
}

async function signed(secret, text, signature) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(signature.match(/../g), (h) => parseInt(h, 16)), enc.encode(text));
}

/** Razorpay calling us. Answers the HTTP status: anything but 200 makes Razorpay try again for a day. `opened` runs after a plan opens. */
export async function webhook(env, request, opened) {
  if (!payMode(env) || !env.RAZORPAY_WEBHOOK_SECRET) return 404;
  const text = await readText(request, 200_000);
  if (text === null) return 413;
  if (!await signed(env.RAZORPAY_WEBHOOK_SECRET, text, request.headers.get('x-razorpay-signature') || '')) return 400;
  const { payload = {} } = JSON.parse(text);
  const orderId = payload.payment?.entity?.order_id || payload.order?.entity?.id;
  if (!isOrder(orderId)) return 200; // not from our checkout
  try {
    const user = await settle(env, orderId);
    if (user) await opened(user);
    return 200;
  } catch (err) {
    logError('payment_webhook_failed', err);
    await saveError(env, 'payment', err);
    return 500;
  }
}
