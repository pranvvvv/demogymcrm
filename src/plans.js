/** What owners pay. Every screen in the app and every email reads this list; the home and terms pages are checked against it by a test. */
export const TRIAL_DAYS = 7;
/** The pop-up in the app and the first email come this many days before the trial ends. */
export const TRIAL_WARN_DAYS = 2;

const plans = (monthly, quarterly, yearly) => [
  { id: 'monthly', name: 'Monthly', months: 1, price: monthly },
  { id: 'quarterly', name: '3 months', months: 3, price: quarterly },
  { id: 'yearly', name: 'Yearly', months: 12, price: yearly },
];
export const PLANS = { gym: plans(670, 1999, 7999), trainer: plans(370, 999, 3999) };
export const plansFor = (kind) => PLANS[kind] || PLANS.gym;

/** Can this owner use the app right now, and why? */
export function accessOf(sub, now = Date.now()) {
  const trialEnds = sub && sub.trial_ends_at ? Date.parse(sub.trial_ends_at) : 0;
  const paidUntil = sub && sub.paid_until ? Date.parse(sub.paid_until) : 0;
  const freeUntil = sub && sub.free_until ? Date.parse(sub.free_until) : 0; // free days given in the admin dashboard
  const daysLeft = (t) => Math.max(0, Math.ceil((t - now) / 864e5));
  if (sub && sub.blocked_at) return { ok: false, status: 'blocked', plan: sub.plan || null, until: null, daysLeft: 0 };
  if (paidUntil > now) return { ok: true, status: 'paid', plan: sub.plan, until: sub.paid_until, daysLeft: daysLeft(paidUntil) };
  if (freeUntil > now && freeUntil >= trialEnds) return { ok: true, status: 'free', plan: null, until: sub.free_until, daysLeft: daysLeft(freeUntil) };
  if (trialEnds > now) return { ok: true, status: 'trial', plan: null, until: sub.trial_ends_at, daysLeft: daysLeft(trialEnds) };
  return { ok: false, status: paidUntil ? 'plan_ended' : freeUntil ? 'free_ended' : 'trial_ended', plan: (sub && sub.plan) || null, until: null, daysLeft: 0 };
}
