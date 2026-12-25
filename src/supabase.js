/** Small Supabase client: sign-in and the customer tables. Uses the secret key, so it runs only in the Worker. */
import { log } from './log.js';

async function sb(env, method, path, { body, prefer } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error('Supabase is not connected yet.');
  const headers = { apikey: env.SUPABASE_SECRET_KEY, authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (prefer) headers.prefer = prefer;
  const res = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + path, { method, headers, signal: AbortSignal.timeout(15000), body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) {
    log('supabase_failed', { level: 'error', method, path: path.split('?')[0], status: res.status });
    throw new Error('Could not reach your account. Please try again.');
  }
  return text ? JSON.parse(text) : null;
}
const q = encodeURIComponent;

/** Creates the Supabase user on first sign-in, or finds the existing one. */
export async function signInWithGoogle(env, { idToken, accessToken, nonce }) {
  const out = await sb(env, 'POST', '/auth/v1/token?grant_type=id_token', {
    body: { provider: 'google', id_token: idToken, access_token: accessToken, nonce },
  });
  return out.user;
}

/** Makes sure the account rows exist. The trial starts here, once, and is never restarted. */
export async function ensureAccount(env, user) {
  const meta = user.user_metadata || {};
  const once = { prefer: 'resolution=ignore-duplicates,return=minimal' };
  await sb(env, 'POST', '/rest/v1/profiles?on_conflict=id', { ...once, body: { id: user.id, email: user.email, name: meta.full_name || meta.name || '' } });
  await sb(env, 'POST', '/rest/v1/subscriptions?on_conflict=user_id', { ...once, body: { user_id: user.id } });
  await sb(env, 'POST', '/rest/v1/google_connections?on_conflict=user_id', { ...once, body: { user_id: user.id } });
}

export async function getAccount(env, userId) {
  const rows = await sb(env, 'GET', '/rest/v1/profiles?id=eq.' + q(userId) + '&select=*,google_connections(*),subscriptions(*)');
  const p = rows && rows[0];
  if (!p) return null;
  const one = (v) => (Array.isArray(v) ? v[0] : v) || {};
  return { id: p.id, email: p.email, name: p.name, gym: p.gym_name, whatsapp: p.whatsapp, kind: p.kind, google: one(p.google_connections), sub: one(p.subscriptions) };
}

export const updateProfile = (env, userId, patch) =>
  sb(env, 'PATCH', '/rest/v1/profiles?id=eq.' + q(userId), { body: patch, prefer: 'return=minimal' });

export const updateGoogle = (env, userId, patch) =>
  sb(env, 'PATCH', '/rest/v1/google_connections?user_id=eq.' + q(userId), { body: { ...patch, updated_at: new Date().toISOString() }, prefer: 'return=minimal' });

/** Gyms whose morning report is due. Looks back two hours so a failed send is retried, then dropped. */
export async function dueReports(env, today, hour, limit) {
  return sb(env, 'GET', '/rest/v1/google_connections?select=user_id' +
    '&spreadsheet_id=not.is.null&refresh_token_enc=not.is.null' +
    '&report_hour=lte.' + hour + '&report_hour=gte.' + Math.max(0, hour - 2) +
    '&or=(last_report_date.is.null,last_report_date.lt.' + today + ')' +
    '&order=updated_at.asc&limit=' + limit);
}

const DAY = 864e5, stamp = (t) => q(new Date(t).toISOString());
/** Unpaid accounts whose trial ends within `days` and who have not been told, or whose trial ended in the last two days. */
export async function trialsToMail(env, days, limit, now = Date.now()) {
  const list = async (mail, from, to, told) => (await sb(env, 'GET', '/rest/v1/subscriptions?select=user_id,trial_ends_at,profiles(email,gym_name,kind)&paid_until=is.null' +
    '&trial_ends_at=gt.' + stamp(from) + '&trial_ends_at=lte.' + stamp(to) + told + '&order=trial_ends_at.asc&limit=' + limit)).map((r) => ({ ...r, mail }));
  return [
    ...await list('soon', now, now + days * DAY, '&trial_mail=is.null'),
    ...await list('ended', now - 2 * DAY, now, '&or=(trial_mail.is.null,trial_mail.eq.soon)'),
  ];
}
export const markTrialMail = (env, userId, trial_mail) =>
  sb(env, 'PATCH', '/rest/v1/subscriptions?user_id=eq.' + q(userId), { body: { trial_mail }, prefer: 'return=minimal' });
