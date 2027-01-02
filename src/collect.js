/**
 * Collecting from members by itself, with the gym's own Stripe account (cards) or GoCardless account (UK Direct Debit). The money never touches us.
 * Off until Cloudflare has COLLECT = on. Then an owner pastes their own key in Settings. It is kept encrypted, never shown again, and never leaves the server.
 * Nothing calls us back: each morning, and when the owner asks, we look at how each member's payments stand and mark the period as paid.
 * A member's MemberInfo line holds `autoRef` (what it is at Stripe or GoCardless) and `autoState` (what the owner sees).
 */
import { plusDays } from '../public/trainer-rules.js';
import { AppError } from './google.js';
import { logError } from './log.js';

export const canCollect = (env) => env.COLLECT === 'on';
const MONEY = { '£': 'gbp', $: 'usd', '€': 'eur' };
const KEY = { stripe: /^(sk|rk)_(live|test)_\w{10,300}$/, gocardless: /^(live|sandbox)_[\w-]{10,300}$/ };
const NAME = { stripe: 'Stripe', gocardless: 'GoCardless' };
/** How many members one morning looks at. Cloudflare allows each run a limited number of calls. */
const A_MORNING = 12;
const epoch = (day) => Date.parse(day + 'T12:00:00Z') / 1000;
const dayOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => { const n = at ? `${at}[${k}]` : k; return v && typeof v === 'object' ? flat(v, n) : [[n, String(v)]]; });
async function call(by, key, method, path, body, once) {
  const stripe = by === 'stripe', host = stripe ? 'api.stripe.com' : key.startsWith('live_') ? 'api.gocardless.com' : 'api-sandbox.gocardless.com';
  const headers = { authorization: 'Bearer ' + key, ...(stripe ? { 'stripe-version': '2024-06-20' } : { 'gocardless-version': '2015-07-06' }), ...(once ? { 'idempotency-key': once } : {}), ...(body && !stripe ? { 'content-type': 'application/json' } : {}) };
  const res = await fetch(`https://${host}${path}`, { method, signal: AbortSignal.timeout(15000), headers, body: body && (stripe ? new URLSearchParams(flat(body)) : JSON.stringify(body)) });
  const out = await res.json().catch(() => ({}));
  if (res.ok) return out;
  if (res.status === 401 || res.status === 403) throw new AppError(`${NAME[by]} did not accept the key. Connect it again in Settings.`);
  throw new AppError(`${NAME[by]} said no: ${String((out.error && out.error.message) || res.status).slice(0, 200)}`);
}

/** Tries the key before it is kept. */
export async function tryKey(by, key) {
  key = String(key || '').trim();
  if (!Object.hasOwn(KEY, by) || !KEY[by].test(key)) throw new AppError(by === 'gocardless' ? 'That is not a GoCardless access token. It starts with live_ or sandbox_.' : 'That is not a Stripe secret key. It starts with sk_ or rk_.');
  await call(by, key, 'GET', by === 'stripe' ? '/v1/subscriptions?limit=1' : '/creditors');
  return key;
}

/** Where the member says yes: Stripe's or GoCardless's own page. Nothing is charged before that. */
export async function startCollecting(sheet, { by, key }, c, back) {
  const currency = MONEY[sheet.settings.cur.trim()], next = plusDays(c.expiry, 1), today = sheet.today();
  if (!currency || by === 'gocardless' && currency !== 'gbp') throw new AppError(by === 'gocardless' ? 'GoCardless works here for pounds only.' : 'This works for £, $ and € only.');
  if (!c.rolling) throw new AppError('Turn on "Renews by itself" for this member first.');
  if (c.leaving) throw new AppError('This member is leaving.');
  if (!(c.amount >= 1)) throw new AppError('The amount is too small.');
  if (c.owed > 1) throw new AppError('They owe more than one period. Collect that first.');
  let ref, url;
  if (by === 'stripe') {
    // Already paid: the first charge comes when the next period starts. Stripe wants that to be two days away or more.
    const later = c.payment === 'Paid' ? Math.max(epoch(next), Math.ceil(Date.now() / 1000) + 49 * 3600) : 0;
    const out = await call(by, key, 'POST', '/v1/checkout/sessions', { mode: 'subscription', success_url: back, cancel_url: back, ...(c.email ? { customer_email: c.email } : {}), client_reference_id: c.id,
      line_items: [{ quantity: 1, price_data: { currency, unit_amount: Math.round(c.amount * 100), recurring: { interval: 'month', interval_count: c.months }, product_data: { name: `${c.plan}, ${sheet.settings.gym}` } } }],
      subscription_data: { metadata: { member: c.id }, ...(later ? { trial_end: later } : {}) } });
    ref = out.id; url = out.url;
  } else {
    const ask = await call(by, key, 'POST', '/billing_requests', { billing_requests: { mandate_request: { scheme: 'bacs' }, metadata: { member: c.id } } }); ref = ask.billing_requests.id;
    const flow = await call(by, key, 'POST', '/billing_request_flows', { billing_request_flows: { redirect_uri: back, links: { billing_request: ref }, ...(c.email ? { prefilled_customer: { email: c.email } } : {}) } });
    url = flow.billing_request_flows.authorisation_url;
  }
  if (!/^https:\/\//.test(String(url))) throw new AppError(`${NAME[by]} gave no page. Please try again.`);
  await sheet.saveMore(c, { autoRef: ref, autoState: 'Waiting' });
  return url;
}

export async function stopCollecting(sheet, { by, key }, c) {
  const ref = c.autoRef;
  if (/^sub_/.test(ref)) await call(by, key, 'DELETE', '/v1/subscriptions/' + ref);
  else if (/^cs_/.test(ref)) { const s = await call(by, key, 'GET', '/v1/checkout/sessions/' + ref); if (s.subscription) await call(by, key, 'DELETE', '/v1/subscriptions/' + s.subscription); else if (s.status === 'open') await call(by, key, 'POST', `/v1/checkout/sessions/${ref}/expire`, {}); } else if (/^SB/.test(ref)) await call(by, key, 'POST', `/subscriptions/${ref}/actions/cancel`, {});
  else if (/^BRQ/.test(ref)) await call(by, key, 'POST', `/billing_requests/${ref}/actions/cancel`, {});
  await sheet.saveMore(c, { autoRef: '', autoState: '' });
}

/** What one member's payments look like now: { ref, state, paid }. `paid` is the day of the newest charge that went through. */
const LOOK = {
  async stripe(key, c, ref) {
    if (ref.startsWith('cs_')) {
      const s = await call('stripe', key, 'GET', '/v1/checkout/sessions/' + ref);
      if (!s.subscription) return { ref, state: s.status === 'expired' ? 'Link expired' : 'Waiting' };
      ref = s.subscription;
    }
    const s = await call('stripe', key, 'GET', `/v1/subscriptions/${ref}?expand[]=latest_invoice`), bill = s.latest_invoice || {}, next = plusDays(c.expiry, 1);
    if (['canceled', 'incomplete_expired'].includes(s.status)) return { ref: '', state: 'Stopped' };
    if (s.items && s.items.data && s.items.data[0].price.unit_amount !== Math.round(c.amount * 100)) return { ref, state: 'Amount differs' };
    // A freeze moved the end date, so the next charge moves with it.
    if (c.payment === 'Paid' && s.status !== 'past_due' && dayOf(s.current_period_end) < plusDays(next, -2)) await call('stripe', key, 'POST', '/v1/subscriptions/' + ref, { trial_end: epoch(next), proration_behavior: 'none' });
    return { ref, state: ['past_due', 'unpaid', 'incomplete'].includes(s.status) ? 'Failed' : 'Active', paid: bill.status === 'paid' && bill.amount_paid > 0 ? dayOf(bill.created) : '' };
  },
  async gocardless(key, c, ref, today, gym) {
    const next = plusDays(c.expiry, 1);
    const open = async (mandate, start_date) => (await call('gocardless', key, 'POST', '/subscriptions', { subscriptions: { amount: Math.round(c.amount * 100), currency: 'GBP', interval_unit: 'monthly', interval: c.months, name: `${c.plan}, ${gym}`.slice(0, 255),
      ...(start_date ? { start_date } : {}), metadata: { member: c.id }, links: { mandate } } }, `gymos-${c.id}-${mandate}-${start_date || c.start}`)).subscriptions.id;
    if (ref.startsWith('BRQ')) {
      const b = (await call('gocardless', key, 'GET', '/billing_requests/' + ref)).billing_requests;
      if (b.status === 'cancelled') return { ref: '', state: 'Stopped' };
      if (b.status !== 'fulfilled') return { ref, state: 'Waiting' };
      // Direct Debit needs a few days' notice before the first charge.
      return { ref: await open(b.mandate_request.links.mandate, c.payment === 'Paid' ? [next, plusDays(today, 7)].sort()[1] : ''), state: 'Active' };
    }
    const s = (await call('gocardless', key, 'GET', '/subscriptions/' + ref)).subscriptions;
    if (['cancelled', 'finished', 'customer_approval_denied'].includes(s.status)) return { ref: '', state: 'Stopped' };
    if (Number(s.amount) !== Math.round(c.amount * 100)) return { ref, state: 'Amount differs' };
    const coming = (s.upcoming_payments || [])[0];
    if (c.payment === 'Paid' && coming && coming.charge_date < plusDays(next, -2)) { // frozen since: GoCardless cannot move a charge, so a new one starts later
      const fresh = await open(s.links.mandate, [next, plusDays(today, 7)].sort()[1]);
      await call('gocardless', key, 'POST', `/subscriptions/${ref}/actions/cancel`, {});
      return { ref: fresh, state: 'Active' };
    }
    const p = (await call('gocardless', key, 'GET', `/payments?subscription=${ref}&limit=1`)).payments[0];
    return { ref, state: p && ['failed', 'charged_back', 'cancelled'].includes(p.status) ? 'Failed' : 'Active', paid: p && ['confirmed', 'paid_out'].includes(p.status) ? p.charge_date : '' };
  },
};

/** Brings one member up to date. Answers the newest state. */
export async function checkOne(sheet, { by, key }, c) {
  if (c.leaving) { await stopCollecting(sheet, { by, key }, c); return 'Stopped'; }
  const now = await LOOK[by](key, c, c.autoRef, sheet.today(), sheet.settings.gym);
  // The newest charge belongs to this period when it was made around its first day or after.
  if (now.paid && c.payment !== 'Paid' && (c.owed || 1) === 1 && now.paid >= plusDays(c.start, -3)) await sheet.markPaid(c.id);
  if (now.ref !== c.autoRef || now.state !== c.autoState) await sheet.saveMore(c, { autoRef: now.ref, autoState: now.state });
  return now.state;
}
/** Once a day. Members who have not paid yet come first. */
export async function checkAll(sheet, how) {
  const list = sheet.clients().filter((c) => c.autoRef).sort((a, b) => (a.payment === 'Paid') - (b.payment === 'Paid') || Math.random() - 0.5).slice(0, A_MORNING);
  for (const c of list) try { await checkOne(sheet, how, c); } catch (err) { logError('collect_failed', err); }
}
