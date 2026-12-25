/**
 * Automatic renewal reminders through WhatsApp's official Cloud API. TEST ONLY for now:
 * it is off until the three WHATSAPP_ settings exist, and it writes only to the numbers in WHATSAPP_TEST_NUMBERS,
 * so real gym members are never messaged. Setup is in SAAS-SETUP.md.
 */
const API = 'https://graph.facebook.com/v26.0/';
const digits = (v) => String(v || '').replace(/\D/g, '');

export const testNumbers = (env) => (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID
  ? String(env.WHATSAPP_TEST_NUMBERS || '').split(',').map(digits).filter((n) => n.length >= 10) : []);

/** The template holds the wording and has four blanks: first name, plan, gym, end date. */
export async function sendReminder(env, member, gym, endDate) {
  const text = (v) => ({ type: 'text', text: String(v).replace(/\s+/g, ' ').trim().slice(0, 100) || '-' });
  const res = await fetch(API + encodeURIComponent(env.WHATSAPP_PHONE_ID) + '/messages', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { authorization: 'Bearer ' + env.WHATSAPP_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: '+' + digits(member.phone), type: 'template',
      template: { name: env.WHATSAPP_TEMPLATE || 'membership_ending', language: { code: 'en' },
        components: [{ type: 'body', parameters: [text(member.name.trim().split(/\s+/)[0]), text(member.plan), text(gym), text(endDate)] }] },
    }),
  });
  if (!res.ok) {
    const out = await res.json().catch(() => ({}));
    throw new Error('WhatsApp answered ' + res.status + ', code ' + ((out.error && out.error.code) || 'none'));
  }
}
