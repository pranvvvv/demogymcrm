/** What gym owners pay. Change prices here only; every screen reads them from this list. */
export const TRIAL_DAYS = 7;

export const PLANS = [
  { id: 'monthly', name: 'Monthly', months: 1, price: 600 },
  { id: 'half_yearly', name: '6 months', months: 6, price: 3200 },
  { id: 'yearly', name: 'Yearly', months: 12, price: 7000 },
];

/** Can this owner use the app right now, and why? */
export function accessOf(sub, now = Date.now()) {
  const trialEnds = sub && sub.trial_ends_at ? Date.parse(sub.trial_ends_at) : 0;
  const paidUntil = sub && sub.paid_until ? Date.parse(sub.paid_until) : 0;
  const daysLeft = (t) => Math.max(0, Math.ceil((t - now) / 864e5));
  if (paidUntil > now) return { ok: true, status: 'paid', plan: sub.plan, until: sub.paid_until, daysLeft: daysLeft(paidUntil) };
  if (trialEnds > now) return { ok: true, status: 'trial', plan: null, until: sub.trial_ends_at, daysLeft: daysLeft(trialEnds) };
  return { ok: false, status: paidUntil ? 'plan_ended' : 'trial_ended', plan: (sub && sub.plan) || null, until: null, daysLeft: 0 };
}
