/**
 * Fingerprint and face machines (ZKTeco, eSSL and others that have "Cloud Server" or "ADMS" in their menu).
 * The machine calls us, never the other way round. It can only be given a web address, so it says who it is by its
 * serial number, and an owner has to add that number in the app first. What a machine can do here is add check-ins:
 * nothing about the gym or its members is ever sent back to it.
 *   GET  /iclock/cdata?SN=..&options=all    hello, how should I behave?
 *   GET  /iclock/getrequest?SN=..           "still here", about once a minute
 *   POST /iclock/cdata?SN=..&table=ATTLOG   check-ins: number, time, ...
 * It keeps every check-in until it reads "OK", so when Google or the owner's plan is not ready we say no and it tries again later.
 */
import { plusDays } from '../public/trainer-rules.js';
import { parts } from './gym.js';
import { log } from './log.js';
import { readText } from './read-text.js';

const MAX_BODY = 256_000;
const TEXT = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const say = (text, status = 200) => new Response(text, { status, headers: TEXT });

export const isMachineCall = (path) => path.startsWith('/iclock/');
export const machineOf = (env, serial) => env.GYM.get(env.GYM.idFromName('machine:' + serial));
/** As printed on the machine, in capitals. Empty when it cannot be one. */
export function cleanSerial(v) {
  const s = String(v ?? '').trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9_-]{5,31}$/.test(s) ? s : '';
}

/* ---------------- the gym's own clock ---------------- */
export const HOME_ZONE = 'Asia/Kolkata';
export function cleanZone(v) {
  try { return new Intl.DateTimeFormat('en', { timeZone: String(v || HOME_ZONE) }).resolvedOptions().timeZone; } catch { return HOME_ZONE; }
}
/** Date and time on the wall there, as '2027-01-01 18:05:09'. */
export const wallClock = (zone, now = Date.now()) => new Date(now).toLocaleString('sv-SE', { timeZone: zone });
/** The machine sets its own clock with this: whole hours as hours, anything else as minutes (India is 330). */
export function zoneForMachine(zone, now = Date.now()) {
  const sec = Math.floor(now / 1000) * 1000;
  const min = Math.round((Date.parse(wallClock(zone, sec).replace(' ', 'T') + 'Z') - sec) / 6e4);
  return min % 60 === 0 && Math.abs(min) < 720 ? min / 60 : min;
}

/** Only check-ins are asked for. Fingerprints, faces and photos stay in the machine. */
const settings = (serial, zone) => ['GET OPTION FROM: ' + serial, 'ATTLOGStamp=None', 'OPERLOGStamp=9999', 'ATTPHOTOStamp=9999', 'ErrorDelay=60', 'Delay=60',
  'TransTimes=00:00;14:05', 'TransInterval=1', 'TransFlag=TransData AttLog', 'TimeZone=' + zoneForMachine(zone), 'Realtime=1', 'Encrypt=None', 'ServerVer=2.2.14', ''].join('\n');

/** Lines of "number, tab, date and time, tab, ...". Anything that is not a check-in is left out. */
export function readMarks(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const [number, at] = line.split('\t').map((s) => s.trim());
    const m = /^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.exec(at || '');
    if (m && parts(m[1]) && /^[A-Za-z0-9]{1,24}$/.test(number)) out.push({ number, at });
  }
  return out;
}

/** `gymOf` gives the owner's own queue. */
export async function machineCall(request, env, url, gymOf) {
  const what = (/^\/iclock\/(cdata|getrequest|devicecmd|ping)(\.aspx)?$/.exec(url.pathname) || [])[1];
  const serial = cleanSerial(url.searchParams.get('SN'));
  if (!what || !serial || !['GET', 'POST'].includes(request.method)) return say('Not found', 404);
  const machine = machineOf(env, serial);
  const m = await machine.machineSeen();
  if (!m) return say('This machine is not added in GymOS', 403);
  if (what !== 'cdata') return say('OK');
  if (request.method === 'GET') return say(url.searchParams.has('options') ? settings(serial, m.zone) : 'OK');
  // Anything else a machine may send, such as fingerprints, is not even read.
  if (String(url.searchParams.get('table')).toUpperCase() !== 'ATTLOG') { await request.body?.cancel().catch(() => {}); return say('OK'); }

  const text = await readText(request, MAX_BODY);
  if (text === null) return say('Too much at once', 413);
  const all = readMarks(text);
  // A machine that was in use before sends its whole past first. Only the day it was added and later counts.
  const tomorrow = plusDays(wallClock(m.zone).slice(0, 10), 1);
  const fits = (x) => x.at.slice(0, 10) >= m.since && x.at.slice(0, 10) <= tomorrow;
  const marks = all.filter(fits);
  if (marks.length) {
    const out = await gymOf(m.uid).run(m.uid, 'arrive', [serial, marks]);
    log('machine_checkins', { ok: out.ok, code: out.code, count: marks.length });
    if (!out.ok) return say('Try again later', 503);
    await machine.machineTouched();
  } else if (all.length) await machine.machineOdd(all.at(-1).at);
  return say('OK: ' + all.length);
}
