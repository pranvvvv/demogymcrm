/**
 * Countries an owner can pick at sign-up, and how their phone numbers are read. Used by both the app and the server.
 * [code, name, calling code, currency symbol, shortest and longest number without the calling code or a leading 0, starting prices]
 * Starting prices: 1 = the Indian ones, 20 = those divided by 20. The owner changes them in Settings.
 */
const ROWS = [
  ['IN', 'India', '91', '₹', 10, 10, 1], ['AE', 'UAE', '971', 'AED ', 8, 9, 5], ['AU', 'Australia', '61', 'A$', 9, 9, 20],
  ['BD', 'Bangladesh', '880', '৳', 10, 10, 1], ['BR', 'Brazil', '55', 'R$', 10, 11, 10], ['CA', 'Canada', '1', 'C$', 10, 10, 20],
  ['FR', 'France', '33', '€', 9, 9, 20], ['DE', 'Germany', '49', '€', 10, 11, 20], ['ID', 'Indonesia', '62', 'Rp', 9, 12, 1 / 200],
  ['IE', 'Ireland', '353', '€', 9, 9, 20], ['IT', 'Italy', '39', '€', 9, 10, 20], ['KE', 'Kenya', '254', 'KSh ', 9, 9, 1],
  ['KW', 'Kuwait', '965', 'KD ', 8, 8, 50], ['MY', 'Malaysia', '60', 'RM', 9, 10, 10], ['MX', 'Mexico', '52', 'MX$', 10, 10, 2],
  ['NP', 'Nepal', '977', 'Rs ', 10, 10, 1], ['NL', 'Netherlands', '31', '€', 9, 9, 20], ['NZ', 'New Zealand', '64', 'NZ$', 8, 10, 20],
  ['NG', 'Nigeria', '234', '₦', 10, 10, 1 / 20], ['OM', 'Oman', '968', 'OMR ', 8, 8, 50], ['PK', 'Pakistan', '92', 'Rs ', 10, 10, 1 / 3],
  ['PH', 'Philippines', '63', '₱', 10, 10, 1], ['QA', 'Qatar', '974', 'QAR ', 8, 8, 5], ['SA', 'Saudi Arabia', '966', 'SAR ', 9, 9, 5],
  ['SG', 'Singapore', '65', 'S$', 8, 8, 10], ['ZA', 'South Africa', '27', 'R', 9, 9, 2], ['ES', 'Spain', '34', '€', 9, 9, 20],
  ['LK', 'Sri Lanka', '94', 'Rs ', 9, 9, 1 / 4], ['GB', 'United Kingdom', '44', '£', 10, 10, 20], ['US', 'United States', '1', '$', 10, 10, 20],
];
/** The time zone of each country. In a country with several, the owner's own phone says which one. */
const ZONES = {
  IN: 'Asia/Kolkata', AE: 'Asia/Dubai', AU: 'Australia/Sydney', BD: 'Asia/Dhaka', BR: 'America/Sao_Paulo', CA: 'America/Toronto', FR: 'Europe/Paris',
  DE: 'Europe/Berlin', ID: 'Asia/Jakarta', IE: 'Europe/Dublin', IT: 'Europe/Rome', KE: 'Africa/Nairobi', KW: 'Asia/Kuwait', MY: 'Asia/Kuala_Lumpur',
  MX: 'America/Mexico_City', NP: 'Asia/Kathmandu', NL: 'Europe/Amsterdam', NZ: 'Pacific/Auckland', NG: 'Africa/Lagos', OM: 'Asia/Muscat',
  PK: 'Asia/Karachi', PH: 'Asia/Manila', QA: 'Asia/Qatar', SA: 'Asia/Riyadh', SG: 'Asia/Singapore', ZA: 'Africa/Johannesburg', ES: 'Europe/Madrid',
  LK: 'Asia/Colombo', GB: 'Europe/London', US: 'America/New_York',
};
const SEVERAL = { US: /^(America|Pacific)\//, CA: /^America\//, BR: /^America\//, MX: /^America\//, AU: /^Australia\//, ID: /^Asia\//, ES: /^(Europe|Atlantic|Africa)\// };
export const zoneFor = (id, phone) => (SEVERAL[id] && SEVERAL[id].test(phone || '') ? phone : ZONES[id] || ZONES.IN);
export const COUNTRIES = ROWS.map(([id, name, cc, cur, min, max, cut]) => ({ id, name, cc, cur, min, max, cut }));
export const country = (id) => COUNTRIES.find((c) => c.id === id) || COUNTRIES[0];
/** The country a sheet was set up with. The US and Canada share a calling code, so the currency tells them apart. */
export const countryOfSheet = (s) => COUNTRIES.find((c) => c.cc === s.cc && c.cur.trim() === String(s.cur).trim()) || COUNTRIES.find((c) => c.cc === s.cc);

const lengths = (cc) => COUNTRIES.find((c) => c.cc === cc) || { min: 10, max: 10 };
const fits = (n, cc) => { const { min, max } = lengths(cc); return n >= min && n <= max; };
/** Digits with the calling code in front. "+" or "00" at the start means the calling code is already there. */
export function fullPhone(p, cc) {
  const text = String(p || '').trim(), d = text.replace(/\D/g, '').replace(/^0+/, '');
  cc = String(cc || '');
  const whole = cc !== '91' && /^(\+|00)/.test(text) || cc && d.startsWith(cc) && fits(d.length - cc.length, cc);
  return !whole && cc && fits(d.length, cc) ? cc + d : d;
}
/** What to show next to the calling code. A number from another country keeps its own code. */
export function localPhone(p, cc) {
  const d = String(p || '').replace(/\D/g, '');
  return d.startsWith(cc) && fits(d.length - cc.length, cc) ? d.slice(cc.length) : d && d.length > 10 ? '+' + d : d;
}
/** "+91 98765 43210". */
export function showPhone(p, cc) {
  const d = String(p || ''), n = cc && d.startsWith(cc) && fits(d.length - cc.length, cc) ? cc.length : d.length - 10;
  // +44 7700 900123 and +1 202 555 0123, as they are written there.
  if (cc === '44' && d.startsWith('44') && d.length === 12) return '+44 ' + d.slice(2, 6) + ' ' + d.slice(6);
  if (cc === '1' && d.startsWith('1') && d.length === 11) return '+1 ' + d.slice(1, 4) + ' ' + d.slice(4, 7) + ' ' + d.slice(7);
  return n > 0 ? '+' + d.slice(0, n) + ' ' + d.slice(n, -5) + ' ' + d.slice(-5) : d;
}
