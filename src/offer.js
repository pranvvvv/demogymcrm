/** The launch offer: the first new accounts get months free. The database gives the places out (migration 0004); this only reads the count and works the switch. */
import { logError } from './log.js';
import { readOffer, writeOffer } from './supabase.js';

const KEEP = 30_000; // the home page asks on every visit, so the answer is kept for half a minute
let kept = { at: 0, data: null };

/** What the home page may show, or null when the offer is off, full or cannot be read. */
export async function openOffer(env) {
  if (Date.now() - kept.at > KEEP) {
    let data = null;
    try {
      const o = env.SUPABASE_URL && await readOffer(env);
      if (o && o.active && o.taken < o.spots) data = { left: o.spots - o.taken, spots: o.spots, months: o.months };
    } catch (err) { logError('offer_failed', err); } // the page then shows the normal trial
    kept = { at: Date.now(), data };
  }
  return kept.data;
}

export async function switchOffer(env, active) {
  await writeOffer(env, { active });
  kept.at = 0;
}
