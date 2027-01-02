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
/** Prices in the UK and the USA. Suggested ones: nobody there can pay until Dodo is connected, see dodo.js. */
export const PLANS_ABROAD = {
  GB: { gym: plans(19, 54, 190), trainer: plans(10, 28, 100) },
  US: { gym: plans(25, 69, 250), trainer: plans(12, 33, 120) },
};
/** Everybody outside those two pays in rupees, as before. */
export const marketOf = (country) => (Object.hasOwn(PLANS_ABROAD, country || '') ? country : 'IN');
export const MONEY = { IN: { currency: 'INR', cur: '₹', lang: 'en-IN' }, GB: { currency: 'GBP', cur: '£', lang: 'en-GB' }, US: { currency: 'USD', cur: '$', lang: 'en-US' } };
export const priceText = (price, market = 'IN') => MONEY[market].cur + price.toLocaleString(MONEY[market].lang);
export const plansFor = (kind, country) => { const list = PLANS_ABROAD[marketOf(country)] || PLANS; return list[kind] || list.gym; };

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
