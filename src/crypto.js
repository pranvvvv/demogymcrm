/** Signed session cookies and encrypted Google keys, both derived from the APP_SECRET secret. */
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
export const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}
export const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

async function aesKey(secret, purpose) {
  if (!secret || secret.length < 32) throw new Error('APP_SECRET is missing or shorter than 32 characters.');
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode('gymcrm:' + purpose) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** `context` ties the text to one owner, so a key copied to another row cannot be opened. */
export async function seal(secret, purpose, text, context = '') {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, await aesKey(secret, purpose), enc.encode(text));
  return b64url(iv) + '.' + b64url(data);
}
export async function open(secret, purpose, sealed, context = '') {
  const key = await aesKey(secret, purpose);
  try {
    const [iv, data] = String(sealed).split('.').map(unb64url);
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, key, data));
  } catch {
    return null;
  }
}
