/** Morning email. Totals only: members' names and numbers stay in the sheet and the app. */
import { AppError } from './google.js';
import { reportCounts } from './gym.js';
import { log } from './log.js';
import { trainerCounts } from './trainer.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = (s) => { const [y, m, d] = s.split('-').map(Number); return d + ' ' + MON[m - 1] + ' ' + y; };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

export function reportEmail(data, access, appUrl) {
  const s = data.settings;
  const trainer = s.type === 'trainer', n = trainer ? trainerCounts(data) : reportCounts(data);
  const who = trainer ? 'client' : 'member', soon = trainer ? 'Ending soon' : `Ending in ${s.remindDays} days`;
  const due = s.cur + n.due.toLocaleString('en-IN');
  const trial = access.status === 'trial' && access.daysLeft <= 3
    ? `Your free trial ends in ${access.daysLeft} day${access.daysLeft === 1 ? '' : 's'}. Pick a plan in the app to keep going.` : '';
  const stat = (label, v) => `<td style="padding:4px 6px 0 0;vertical-align:top"><div style="font-size:26px;font-weight:800">${v}</div><div>${esc(label)}</div></td>`;
  const link = appUrl + '/app#report';
  return {
    subject: `${s.gym} · ${nice(data.today)} · ${n.active} active, ${n.soon} ending soon, ${n.pending} unpaid`.replace(/[\r\n]+/g, ' '),
    text: [`${s.gym} · Daily report`, nice(data.today), '', ...(trainer ? ['Sessions today: ' + n.today] : []), `Active ${who}s: ` + n.active, `${soon}: ${n.soon}`,
      'Expired: ' + n.expired, `Payment pending: ${n.pending} (${due})`, '', 'Full report and WhatsApp reminders: ' + link, ...(trial ? ['', trial] : [])].join('\n'),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:620px;margin:auto;color:#111">
<div style="background:#c93a17;color:#fff;padding:22px 24px;border-radius:16px"><div style="font-size:14px">${esc(s.gym)} · Daily report</div>
<div style="font-size:26px;font-weight:800;margin-top:4px">${esc(nice(data.today))}</div>
<table style="width:100%;margin-top:14px;color:#fff;font-size:13px"><tr>${stat('Active', n.active)}${stat(soon, n.soon)}${stat('Expired', n.expired)}${stat('Unpaid', n.pending)}</tr></table></div>
${trainer ? `<p style="font-size:16px">Sessions today: <b>${n.today}</b></p>` : ''}<p style="font-size:16px">Payment pending: <b>${esc(due)}</b></p>
<p style="margin:18px 0"><a href="${esc(link)}" style="background:#111;color:#fff;padding:12px 18px;border-radius:999px;text-decoration:none;font-weight:700">Open report and send reminders</a></p>
${trial ? `<p>${esc(trial)}</p>` : ''}
<p style="color:#666;font-size:12px;margin-top:24px">${trainer ? 'Client' : 'Member'} names and numbers are not in this email. They stay in your Google Sheet.</p></div>`,
  };
}

export const canEmail = (env) => !!(env.RESEND_API_KEY && env.EMAIL_FROM);

export async function sendEmail(env, to, mail) {
  if (!canEmail(env)) throw new AppError('Email reports are not switched on yet. Use "Send to my WhatsApp" for now.');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], ...mail }),
  });
  if (!res.ok) {
    log('email_failed', { level: 'error', status: res.status });
    throw new AppError('The email could not be sent. Please try again later.');
  }
}
