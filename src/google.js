/** Google sign-in and the Sheets calls. */
import { log } from './log.js';

const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

// A stuck Google call must not hold up the gym's other saves.
const patience = () => AbortSignal.timeout(20000);
const slow = () => { throw new AppError('Google did not answer. Please try again.'); };

/** Error the app knows how to show: code 'reconnect' or 'sheet_missing' gives a one-tap fix. */
export class AppError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export function authUrl(env, { redirectUri, state, nonceHash, challenge, consent, hint, staff }) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code',
    ...(staff ? { scope: 'openid email profile' } : { scope: 'openid email profile ' + DRIVE_FILE, access_type: 'offline', include_granted_scopes: 'true' }),
    prompt: consent ? 'consent' : 'select_account', state, nonce: nonceHash,
    code_challenge: challenge, code_challenge_method: 'S256', ...(hint ? { login_hint: hint } : {}),
  }).toString();
  return u.toString();
}

async function token(env, params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: patience(),
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }),
  }).catch(slow);
  const out = await res.json().catch(() => ({}));
  if (res.ok) return out;
  if (out.error === 'invalid_grant') throw new AppError('Google needs you to connect again.', 'reconnect');
  log('google_token_failed', { level: 'error', status: res.status, reason: out.error });
  throw new AppError('Google did not answer. Please try again.');
}

export const exchangeCode = (env, code, verifier, redirectUri) =>
  token(env, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
export const refreshAccess = (env, refreshToken) =>
  token(env, { grant_type: 'refresh_token', refresh_token: refreshToken });
/** Google lets people untick the Sheets box, so check what was really allowed. */
export const hasSheetAccess = (scope) => String(scope || '').split(' ').includes(DRIVE_FILE);

async function sheets(accessToken, method, path, body) {
  const res = await fetch(SHEETS + path, {
    method, signal: patience(),
    headers: { authorization: 'Bearer ' + accessToken, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(slow);
  if (res.ok) return res.json();
  const text = await res.text();
  if (res.status === 401) throw new AppError('Google needs you to connect again.', 'reconnect');
  if (res.status === 404 || res.status === 403) {
    if (/RATE_LIMIT|quota/i.test(text)) throw new AppError('Google is busy. Please try again in a minute.');
    if (/SERVICE_DISABLED|has not been used in project/i.test(text)) {
      log('sheets_api_switched_off', { level: 'error' });
      throw new AppError('Google Sheets is not switched on for this app yet.');
    }
    if (/insufficient.*scope/i.test(text)) throw new AppError('Google needs you to connect again.', 'reconnect');
    throw new AppError('Your Google Sheet was deleted or moved out of reach.', 'sheet_missing');
  }
  if (res.status === 429) throw new AppError('Google is busy. Please try again in a minute.');
  log('sheets_failed', { level: 'error', method, status: res.status, reason: (text.match(/"status":\s*"(\w+)"/) || [])[1] });
  throw new AppError('Google Sheets did not answer. Please try again.');
}

const RENDER = 'valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER';
const e = encodeURIComponent;

export const createSheet = (t, doc) => sheets(t, 'POST', '', doc);
export const sheetInfo = (t, id) => sheets(t, 'GET', '/' + e(id) + '?fields=' + e('properties.title,sheets.properties(sheetId,title,gridProperties.rowCount)'));
export async function readRanges(t, id, ranges) {
  const out = await sheets(t, 'GET', '/' + e(id) + '/values:batchGet?' + ranges.map((r) => 'ranges=' + e(r)).join('&') + '&' + RENDER);
  return (out.valueRanges || []).map((v) => v.values || []);
}
/** RAW keeps text as text, so a name such as "=1+1" can never run as a formula. */
export const writeRange = (t, id, range, values) =>
  sheets(t, 'PUT', '/' + e(id) + '/values/' + e(range) + '?valueInputOption=RAW', { values });
export const appendRow = (t, id, range, row) =>
  sheets(t, 'POST', '/' + e(id) + '/values/' + e(range) + ':append?valueInputOption=RAW&insertDataOption=OVERWRITE', { values: [row] });
/** Several changes in one go: Google does all of them or none. */
export const batchUpdate = (t, id, requests) => sheets(t, 'POST', '/' + e(id) + ':batchUpdate', { requests });
export const deleteRow = (t, id, sheetId, row) =>
  sheets(t, 'POST', '/' + e(id) + ':batchUpdate', { requests: [{ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } }] });
