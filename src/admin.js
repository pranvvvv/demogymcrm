/**
 * The admin dashboard at /admin: who uses GymOS, what they pay, and changes to their accounts.
 * Only the admin's own Google account gets in. Gym members are never shown here, because GymOS does not have them.
 */
import { country } from '../public/countries.js';
import { AppError } from './google.js';
import { RULES, today } from './gym.js';
import { dodoMode } from './dodo.js';
import { switchOffer } from './offer.js';
import { payMode } from './pay.js';
import { canEmail, nice } from './report.js';
import { MONEY, PLANS, PLANS_ABROAD, accessOf, marketOf, plansFor, priceText } from './plans.js';
import { addPayment, adminData, adminLog, deleteUser, endPayments, getAccount, readOffer, undoPayment, updateProfile, updateSub } from './supabase.js';

/** The address comes from Google at sign-in and cannot be typed or changed in the app. */
export const isAdmin = (env, account) => !!account && String(account.email).toLowerCase() === (env.ADMIN_EMAIL || 'pranavdevlpr18@gmail.com').toLowerCase();

export async function dashboard(env) {
  const [d, offer] = await Promise.all([adminData(env, today()), readOffer(env)]);
  return {
    ...d, offer, users: d.users.map((u) => ({ ...u, access: accessOf(u), admin: isAdmin(env, u) })),
    today: today(), prices: PLANS, abroad: PLANS_ABROAD,
    setup: { email: canEmail(env), picker: !!(env.GOOGLE_API_KEY && env.GOOGLE_APP_ID), whatsapp: !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID), payments: payMode(env), abroad: dodoMode(env) },
  };
}

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const day = (t) => nice(today(new Date(t).getTime()));
const VIA = ['UPI', 'Cash', 'Bank transfer', 'Other'];
const whole = (v, min, max, message) => {
  const n = Number(v);
  if (String(v ?? '').trim() === '' || !Number.isInteger(n) || n < min || n > max) throw new AppError(message);
  return n;
};

/** Each one makes its change and returns the line for the admin log. */
const DO = {
  async free(env, user, { days }) {
    days = whole(days, 1, 3650, 'Days must be a whole number from 1 to 3650.');
    const free_until = new Date(Date.now() + days * 864e5).toISOString();
    await updateSub(env, user.id, { free_until });
    return `${days} free ${days === 1 ? 'day' : 'days'}, until ${day(free_until)}`;
  },
  async endFree(env, user) {
    if (!user.sub.free_until) throw new AppError('This account has no free days.');
    await updateSub(env, user.id, { free_until: null });
    return 'Was until ' + day(user.sub.free_until);
  },
  async pay(env, user, { plan, amount, via, ref, note }) {
    const p = plansFor(user.kind, user.country).find((x) => x.id === plan);
    if (!p) throw new AppError('Please pick a plan.');
    amount = whole(amount, 1, 1_000_000, 'Please enter the amount as a whole number.');
    if (!VIA.includes(via)) throw new AppError('Please pick how it was paid.');
    if (!/^[\w-]{16,64}$/.test(String(ref))) throw new AppError('Please try again.');
    const until = await addPayment(env, { user: user.id, plan: p.id, months: p.months, paise: amount * 100, currency: MONEY[marketOf(user.country)].currency, via, ref: 'hand-' + ref, note: String(note || '').trim().slice(0, 200) });
    return `${priceText(amount, marketOf(user.country))} by ${via}, ${p.name}, paid until ${day(until)}`;
  },
  async undoPay(env, user, { payment }) {
    if (!await undoPayment(env, user.id, whole(payment, 1, Number.MAX_SAFE_INTEGER, 'Payment not found.'))) throw new AppError('Only the newest payment can be undone. Refresh and try again.');
    return 'Payment ' + payment;
  },
  /** The sheet decides what an owner is called, so a new name waits until they open the app and is then saved in both places. */
  async edit(env, user, { gym, owner, ownerPhone }) {
    const now = { gym: user.gym, owner: user.name, ownerPhone: user.whatsapp, ...user.pending };
    const next = { gym: RULES.gym(gym), owner: RULES.owner(owner), ownerPhone: digits(ownerPhone) === now.ownerPhone ? now.ownerPhone : RULES.ownerPhone(ownerPhone, { cc: country(user.country).cc }) };
    const changed = Object.keys(next).filter((k) => next[k] !== now[k]);
    if (!changed.length) throw new AppError('Nothing has changed yet.');
    if (user.google.spreadsheet_id) await updateProfile(env, user.id, { pending_edit: { ...user.pending, ...Object.fromEntries(changed.map((k) => [k, next[k]])) } });
    else await updateProfile(env, user.id, { gym_name: next.gym, name: next.owner, whatsapp: next.ownerPhone });
    return changed.map((k) => `${{ gym: 'Name', owner: 'Owner', ownerPhone: 'WhatsApp' }[k]}: ${now[k] || 'empty'} to ${next[k]}`).join('. ');
  },
  async note(env, user, { text }) {
    await updateProfile(env, user.id, { admin_note: String(text || '').trim().slice(0, 1000) });
    return '';
  },
  async block(env, user) {
    if (isAdmin(env, user)) throw new AppError('You cannot pause your own account.');
    await updateSub(env, user.id, { blocked_at: new Date().toISOString() });
    return '';
  },
  async unblock(env, user) { await updateSub(env, user.id, { blocked_at: null }); return ''; },
  async remove(env, user, { email }, gym) {
    if (isAdmin(env, user)) throw new AppError('You cannot delete your own account.');
    if (String(email || '').trim().toLowerCase() !== user.email.toLowerCase()) throw new AppError('Type their email address exactly to delete the account.');
    await endPayments(env, user.id);
    await deleteUser(env, user.id);
    await gym.forget();
    return '';
  },
};

/** `gymOf` gives the owner's own queue, which must look at the account again after a change. */
export async function change(env, admin, body, gymOf) {
  if (body.action === 'offer') { // not about one account
    await switchOffer(env, body.on === true);
    await adminLog(env, { admin: admin.email, action: 'offer', detail: body.on === true ? 'Turned on' : 'Turned off' });
    return dashboard(env);
  }
  const job = Object.hasOwn(DO, String(body.action)) && DO[body.action];
  if (!job) throw new AppError('Unknown action');
  const user = /^[\w-]{3,64}$/.test(String(body.id)) ? await getAccount(env, body.id) : null;
  if (!user) throw new AppError('Account not found. Refresh and try again.');
  const gym = gymOf(user.id);
  const detail = await job(env, user, body, gym);
  await adminLog(env, { admin: admin.email, action: body.action, user_id: user.id, detail });
  if (body.action !== 'remove') await gym.refresh(user.id);
  return dashboard(env);
}
