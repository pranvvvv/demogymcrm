/** The only emails GymOS sends: free trial and plan notices. Nothing about daily use of the app is emailed. */
import { AppError } from './google.js';
import { log } from './log.js';
import { today } from './clock.js';
import { marketOf, plansFor, priceText } from './plans.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = (s) => { const [y, m, d] = s.split('-').map(Number); return d + ' ' + MON[m - 1] + ' ' + y; };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

/** Where replies to our emails go. The sending address has no inbox. */
const SUPPORT = 'pranavdevlpr18@gmail.com';

/** Two emails about the free trial: `soon` before it ends, `ended` once it is over. Until online payment is open they ask the owner to write to us. */
export function trialEmail(mail, { gym_name, kind, country }, endsAt, appUrl, online = false, zone = undefined) {
  const day = nice(today(Date.parse(endsAt), zone)), ended = mail === 'ended', market = marketOf(country); // by the owner's own clock
  const who = kind === 'trainer' ? 'clients' : 'members', name = gym_name || 'your account';
  const title = ended ? 'Your GymOS free trial has ended' : `Your GymOS free trial ends on ${day}`;
  const lead = ended
    ? `The free trial for ${name} ended on ${day}, so the app is locked for now. Your ${who} are safe in your own Google Sheet.`
    : `The free trial for ${name} ends on ${day}. After that the app locks until you have a plan. Your ${who} stay in your own Google Sheet.`;
  const how = online ? 'To keep using GymOS, open the app and pick a plan. ' + (market === 'IN' ? 'You can pay by UPI, card or net banking.' : 'You can pay by card.')
    : 'Online payment is not open yet. To keep using GymOS, reply to this email with the plan you want.';
  const plans = plansFor(kind, country).map((p) => [p.name, priceText(p.price, market)]), link = appUrl + '/app';
  return {
    subject: title, reply_to: SUPPORT,
    text: [title, '', lead, '', ...plans.map((p) => p.join(': ')), '', how, '', 'Open GymOS: ' + link].join('\n'),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#111;font-size:16px;line-height:1.5">
<h1 style="font-size:24px;line-height:1.25;margin:24px 0 12px">${esc(title)}</h1>
<p>${esc(lead)}</p>
<table style="width:100%;border-collapse:collapse;margin:20px 0">${plans.map(([n, p]) => `<tr><td style="padding:12px 0;border-top:1px solid #ddd">${esc(n)}</td><td style="padding:12px 0;border-top:1px solid #ddd;text-align:right;font-weight:700">${esc(p)}</td></tr>`).join('')}</table>
<p>${esc(how)}</p>
<p style="margin:22px 0"><a href="${esc(link)}" style="background:#c93a17;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:700">Open GymOS</a></p>
<p style="color:#666;font-size:12px;margin-top:28px">You get this because you started a free trial of GymOS with this address.</p></div>`,
  };
}

export const canEmail = (env) => !!(env.RESEND_API_KEY && env.EMAIL_FROM);

/** `once` names this email: Resend sends the same name only once, so a retry cannot reach the owner twice. */
export async function sendEmail(env, to, mail, once) {
  if (!canEmail(env)) throw new AppError('Email is not switched on yet.');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json', ...(once ? { 'idempotency-key': once } : {}) },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], ...mail }),
  });
  if (!res.ok) {
    log('email_failed', { level: 'error', status: res.status });
    throw new AppError('The email could not be sent. Please try again later.');
  }
}
