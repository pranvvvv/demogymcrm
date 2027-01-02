/**
 * Check-ins from the gym's machine. They live in two tabs of the owner's own Google Sheet, made when first needed:
 *   CheckIns         one line for each visit, newest on top
 *   MachineNumbers   which member has which number in the machine
 */
import { plusDays } from '../public/trainer-rules.js';
import { AppError, batchUpdate, readRanges, sheetInfo } from './google.js';
import { DATE, TEXT, cells, fromCell, str, toSerial } from './gym.js';

const LOG = 'CheckIns', LOG_HEAD = ['Date', 'Time', 'Machine No', 'Member ID', 'Member', 'Machine'];
const NUMBERS = 'MachineNumbers', NUMBERS_HEAD = ['Machine No', 'Member ID', 'Member'];
/** Newest lines to read, and how far back the app shows them. */
const KEEP = 2000, KEEP_DAYS = 45;
/** Two touches by one person within a minute are one visit. This also catches a check-in that is sent twice. */
const SAME_MS = 60_000;
const at = (date, time) => Date.parse(date + 'T' + time + 'Z');

async function read(sheet) {
  const tab = (t) => sheet.info.sheets.map((s) => s.properties).find((p) => p.title === t), log = tab(LOG), numbers = tab(NUMBERS);
  const ranges = [...(log ? [`${LOG}!A1:F${Math.min(KEEP, (log.gridProperties && log.gridProperties.rowCount) || 1000)}`] : []), ...(numbers ? [NUMBERS + '!A1:C'] : [])];
  const got = ranges.length ? await readRanges(sheet.t, sheet.id, ranges) : [];
  const body = (rows, title, head) => {
    if (rows.length && head.some((h, i) => str(rows[0][i]).trim() !== h)) throw new AppError(`Your Google Sheet has a tab called ${title} with other columns. Give that tab another name, then try again.`);
    return rows.slice(1);
  };
  return { rows: log ? body(got[0], LOG, LOG_HEAD) : [], numbers: numbers ? body(got.at(-1), NUMBERS, NUMBERS_HEAD) : [] };
}
/** The list of tabs may be a few minutes old. Look again when one of ours is not on it, as the owner may have a tab of that name, and when one has gone since. */
async function openTabs(sheet) {
  if ([LOG, NUMBERS].some((t) => !sheet.info.sheets.some((s) => s.properties.title === t))) sheet.info = await sheetInfo(sheet.t, sheet.id);
  try { return await read(sheet); } catch (err) {
    if (err.code || !(err instanceof AppError)) throw err;
    sheet.info = await sheetInfo(sheet.t, sheet.id);
    return read(sheet);
  }
}
const visit = (r) => ({ date: fromCell(r[0]), time: str(r[1]).trim(), number: str(r[2]).trim(), member: str(r[3]).trim(), name: str(r[4]) });
const pairs = (rows) => rows.map((r) => ({ number: str(r[0]).trim(), member: str(r[1]).trim() })).filter((p) => p.number && p.member);

/** What the app shows: visits of the last weeks, and who has which number. */
export async function attendance(sheet, today) {
  const t = await openTabs(sheet), from = plusDays(today, -KEEP_DAYS);
  return { visits: t.rows.map(visit).filter((v) => v.number && v.date >= from && /^\d\d:\d\d/.test(v.time)), numbers: pairs(t.numbers) };
}

/** `marks` are { number, at: '2027-01-01 18:05:09' }. A check-in by QR code also says which `member` it is, and uses the member's ID as its number. All of them are saved or none. */
export async function addVisits(sheet, marks, machine) {
  const t = await openTabs(sheet), last = new Map();
  const add = (number, ms) => last.set(number, [...(last.get(number) || []), ms]);
  for (const v of t.rows.map(visit)) if (v.date) add(v.number, at(v.date, v.time));
  const fresh = [];
  for (const m of [...marks].sort((a, b) => a.at.localeCompare(b.at))) {
    const [date, time] = m.at.split(' '), ms = at(date, time);
    if ((last.get(m.number) || []).some((x) => Math.abs(x - ms) < SAME_MS)) continue;
    add(m.number, ms);
    fresh.push([date, time, m.number, m.member]);
  }
  if (!fresh.length) return 0;
  const who = new Map(pairs(t.numbers).map((p) => [p.number, p.member])), clients = new Map(sheet.clients().map((c) => [c.id, c]));
  const text = (v) => (v ? { userEnteredValue: { stringValue: v } } : {});
  const requests = [], sheetId = await sheet.tabFor(LOG, LOG_HEAD, requests);
  requests.push({ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 1 + fresh.length }, inheritFromBefore: false } }, { updateCells: {
    start: { sheetId, rowIndex: 1, columnIndex: 0 }, fields: 'userEnteredValue,userEnteredFormat.numberFormat',
    rows: fresh.reverse().map(([date, time, number, member]) => {
      const c = clients.get(member || who.get(number));
      return { values: [{ userEnteredValue: { numberValue: toSerial(date) }, userEnteredFormat: DATE }, { ...text(time), userEnteredFormat: TEXT }, { ...text(number), userEnteredFormat: TEXT },
        text(c && c.id), text(c && c.name), text(machine)] };
    }),
  } });
  await batchUpdate(sheet.t, sheet.id, requests);
  return fresh.length;
}

/** Says whose number it is, also for the visits that came in before anyone did. An empty `member` takes the number away again. */
export async function linkNumber(sheet, number, member) {
  number = str(number).trim();
  if (!/^[A-Za-z0-9]{1,24}$/.test(number)) throw new AppError('Please type the number as it is in the machine.');
  const c = member ? sheet.clients().find((x) => x.id === member) : null;
  if (member && !c) throw new AppError('Client not found. Refresh and try again.');
  const t = await openTabs(sheet), requests = [];
  const rows = t.numbers.filter((r) => str(r[0]).trim() && str(r[0]).trim() !== number && !(c && str(r[1]).trim() === c.id)).map((r) => [0, 1, 2].map((i) => str(r[i])));
  if (c) rows.push([number, c.id, c.name]);
  const blank = Array(Math.max(0, t.numbers.length - rows.length)).fill(['', '', '']);
  const all = [...rows, ...blank];
  const numbersId = await sheet.tabFor(NUMBERS, NUMBERS_HEAD, requests);
  if (all.length) requests.push(cells(numbersId, 2, 0, all));
  const log = sheet.info.sheets.find((s) => s.properties.title === LOG);
  if (c && log) t.rows.forEach((r, i) => { const v = visit(r); if (v.number === number && !v.member) requests.push(cells(log.properties.sheetId, i + 2, 3, [[c.id, c.name]])); });
  if (requests.length) await batchUpdate(sheet.t, sheet.id, requests);
}
