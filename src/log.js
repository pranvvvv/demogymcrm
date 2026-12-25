/** One JSON line per event, so Cloudflare's log search can filter and chart them. Never pass member details here. */
export const log = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));
export const logError = (event, err, fields = {}) =>
  console.error(JSON.stringify({ event, level: 'error', message: String((err && err.message) || err), stack: err && err.stack, ...fields }));
