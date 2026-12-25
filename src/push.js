/**
 * Morning phone alert through the browser's own free push service. No outside account or key is needed:
 * each gym makes its own key pair the first time an owner turns alerts on.
 * The alert is sent without any content, so no member detail leaves the app. public/sw.js holds its wording.
 */
import { b64url } from './crypto.js';
import { AppError } from './google.js';

/** Only real browser push services, so a made-up address cannot make the server call somewhere else. */
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function checkEndpoint(value) {
  let u;
  try { u = new URL(String(value)); } catch { u = null; }
  if (!u || u.protocol !== 'https:' || u.port || u.username || String(value).length > 1000 || !HOSTS.some((h) => h.test(u.hostname)))
    throw new AppError('This browser cannot receive alerts.');
  return u.href;
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
export async function newPushKeys() {
  const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  return { publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey) };
}

/** Returns false when the phone no longer wants alerts, so its address can be forgotten. */
export async function sendPush(keys, endpoint, contact) {
  const part = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const claim = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact });
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, ALG, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(claim));
  const res = await fetch(endpoint, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { authorization: `vapid t=${claim}.${b64url(sig)}, k=${keys.publicKey}`, ttl: '43200', urgency: 'normal' },
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error('push service answered ' + res.status);
  return res.ok;
}
