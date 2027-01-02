/** Clocks. Every gym runs on its own: due dates, "today" and the morning alert follow the time zone of the gym, not ours. */
export const HOME_ZONE = 'Asia/Kolkata';
const makers = new Map(); // making a formatter is slow, using one is quick
const maker = (zone) => {
  if (!makers.has(zone)) makers.set(zone, new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' }));
  return makers.get(zone);
};
export function cleanZone(v) {
  try { const z = new Intl.DateTimeFormat('en', { timeZone: String(v || HOME_ZONE) }).resolvedOptions().timeZone; return z === 'Asia/Calcutta' ? HOME_ZONE : z; } catch { return HOME_ZONE; }
}
/** Date and time on the wall there, as '2027-01-01 18:05:09'. */
export const wallClock = (zone, now = Date.now()) => maker(zone).format(new Date(now));
export const today = (now = Date.now(), zone = HOME_ZONE) => wallClock(zone, now).slice(0, 10);
export const hourNow = (now = Date.now(), zone = HOME_ZONE) => Number(wallClock(zone, now).slice(11, 13));
/** The moment a day begins there, in milliseconds. */
export function dayStart(date, zone = HOME_ZONE) {
  const want = Date.parse(date + 'T00:00:00Z');
  let t = want;
  // Twice, because the clocks may change between the first guess and the answer.
  for (let i = 0; i < 2; i++) t -= Date.parse(wallClock(zone, t).replace(' ', 'T') + 'Z') - want;
  return t;
}
