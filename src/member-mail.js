/** The reminder a member gets by email, when the owner has switched that on. Short, in the gym's name, and replies go to the gym. */
import { owing } from '../public/member-rules.js';
import { nice } from './report.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
export function reminderEmail(s, c, payAt) {
  const due = c.rolling || c.payment !== 'Paid' ? owing(c) : c.amount, link = payAt(due), first = c.name.trim().split(/\s+/)[0], money = s.cur + due.toLocaleString(s.cc === '91' ? 'en-IN' : 'en-GB');
  const title = c.rolling ? `Your ${s.gym} membership payment` : `Your ${s.gym} plan ends on ${nice(c.expiry)}`;
  const lead = c.rolling ? `Your ${c.plan} membership started a new period on ${nice(c.start)}. ${money} is due.` : `Your ${c.plan} plan ends on ${nice(c.expiry)}. Renew before then to keep training without a break.`;
  const how = link ? 'You can pay here:' : 'Reply to this email or ask at the front desk.';
  return {
    subject: title, ...(s.ownerEmail ? { reply_to: s.ownerEmail } : {}),
    text: [`Hi ${first},`, '', lead, '', how, ...(link ? [link] : []), '', s.gym].join('\n'),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#111;font-size:16px;line-height:1.5"><p>Hi ${esc(first)},</p><p>${esc(lead)}</p><p>${esc(how)}</p>${link ? `<p style="margin:22px 0"><a href="${esc(link)}" style="background:#c93a17;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:700">Pay ${esc(money)}</a></p>` : ''}<p>${esc(s.gym)}</p><p style="color:#666;font-size:12px;margin-top:28px">You get this because you are a member of ${esc(s.gym)}. To stop these emails, reply and say so.</p></div>`,
  };
}
