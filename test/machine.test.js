import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanSerial, cleanZone, readMarks, wallClock, zoneForMachine } from '../src/machine.js';
import { plusDays } from '../public/trainer-rules.js';
import { ORIGIN, act, f, gym, mf, post, signIn, start } from './helpers.js';

const SN = 'CGKK204760123', ZONE = 'Asia/Kolkata', T = wallClock(ZONE).slice(0, 10);
const call = async (path, body) => {
  const r = await mf.dispatchFetch(ORIGIN.replace('https', 'http') + '/iclock/' + path, { method: body === undefined ? 'GET' : 'POST', body });
  return { status: r.status, text: await r.text() };
};
const touch = (serial, ...lines) => call(`cdata?SN=${serial}&table=ATTLOG&Stamp=9999`, lines.map(([n, at]) => `${n}\t${at}\t0\t1\t0\t0\t0`).join('\n') + '\n');
const att = (cookie, job, more = {}) => post('/api/attendance', cookie, { do: job, ...more });
const tab = (name, n = 0) => [...f.sheets.values()][n].tabs[name];
const connect = (cookie, serial = SN) => att(cookie, 'add', { serial, name: 'Front door', zone: ZONE });

test('serial numbers, time zones and the lines a machine sends', () => {
  assert.deepEqual([' cgkk204760123 ', 'abc', 'A B C D E F', '../../etc', null, 'X'.repeat(40)].map(cleanSerial), ['CGKK204760123', '', '', '', '', '']);
  const winter = Date.UTC(2027, 0, 1, 12), summer = Date.UTC(2027, 6, 1, 12);
  assert.deepEqual([['Asia/Kolkata', winter], ['Asia/Dubai', winter], ['America/New_York', winter], ['America/New_York', summer], ['Pacific/Auckland', winter], ['Asia/Kathmandu', winter]].map((a) => zoneForMachine(...a)), [330, 4, -5, -4, 780, 345]);
  assert.equal(wallClock('Asia/Kolkata', Date.UTC(2026, 11, 31, 18, 30, 5)), '2027-01-01 00:00:05');
  assert.equal(cleanZone('Not/AZone'), 'Asia/Kolkata');
  assert.deepEqual(readMarks('7\t2027-01-01 06:42:10\t0\t1\r\n=1+1\t2027-01-01 06:42:10\n8\t2027-02-30 06:42:10\n9\t2027-01-01 25:00:00\nrubbish\n\n 10 \t2027-01-01 07:00:00'),
    [{ number: '7', at: '2027-01-01 06:42:10' }, { number: '10', at: '2027-01-01 07:00:00' }]);
});

test('a machine nobody added is refused and nothing is written', async () => {
  await start();
  await gym();
  assert.equal((await call(`cdata?SN=${SN}&options=all`)).status, 403);
  assert.equal((await touch(SN, ['7', T + ' 06:42:10'])).status, 403);
  for (const path of ['cdata', 'cdata?SN=..%2F', `other?SN=${SN}`]) assert.equal((await call(path)).status, 404);
  assert.equal(tab('CheckIns'), undefined);
  // Without signing in nobody can add one or read check-ins.
  assert.equal((await att('', 'list')).status, 401);
});

test('from connecting to a named check-in in the owner\'s sheet', async () => {
  await start();
  const cookie = await gym();
  const { data } = await act(cookie, 'saveClient', { newId: 'M270101-100001', name: 'Rahul Verma', phone: '9123456789', plan: 'Monthly', payment: 'Paid' });
  const id = data.clients[0].id;
  assert.deepEqual((await att(cookie, 'list')).data.machines, []);
  const added = await connect(cookie, ' cgkk204760123 ');
  assert.equal(added.ok, true, added.error);
  assert.deepEqual([added.data.machines.length, added.data.machines[0].serial, added.data.machines[0].seen, added.data.today], [1, SN, 0, T]);

  const hello = await call(`cdata?SN=${SN}&options=all&pushver=2.4.1`);
  assert.equal(hello.status, 200);
  assert.match(hello.text, new RegExp(`^GET OPTION FROM: ${SN}\n`));
  assert.match(hello.text, /\nTimeZone=330\n/);
  assert.match(hello.text, /\nTransFlag=TransData AttLog\n/); // no fingerprints, faces or photos
  assert.equal((await call(`getrequest.aspx?SN=${SN}`)).text, 'OK');
  assert.ok((await att(cookie, 'status')).data.machines[0].seen > 0);

  assert.equal((await touch(SN, ['7', T + ' 06:42:10'])).text, 'OK: 1');
  let out = (await att(cookie, 'list')).data;
  assert.deepEqual(out.visits, [{ date: T, time: '06:42:10', number: '7', member: '', name: '' }]);
  assert.ok(out.machines[0].touched > 0);

  out = (await att(cookie, 'link', { number: '7', member: id })).data;
  assert.deepEqual(out.numbers, [{ number: '7', member: id }]);
  assert.equal(out.visits[0].name, 'Rahul Verma'); // also the visit from before
  assert.equal((await touch(SN, ['7', T + ' 06:42:10'], ['7', T + ' 06:42:40'], ['7', T + ' 08:00:00'])).text, 'OK: 3'); // sent again, a second touch, and a real one
  assert.deepEqual(tab('CheckIns').rows.slice(0, 3).map((r) => r.slice(1)), [['Time', 'Machine No', 'Member ID', 'Member', 'Machine'], ['08:00:00', '7', id, 'Rahul Verma', 'Front door'], ['06:42:10', '7', id, 'Rahul Verma', 'Front door']]);
  assert.equal(tab('CheckIns').rows.length, 3);

  // A new number for the same member replaces the old one, and it can be taken away.
  assert.deepEqual((await att(cookie, 'link', { number: '12', member: id })).data.numbers, [{ number: '12', member: id }]);
  assert.deepEqual((await att(cookie, 'link', { number: '12', member: '' })).data.numbers, []);
  assert.equal((await att(cookie, 'link', { number: '12', member: 'nobody' })).ok, false);
  assert.equal((await att(cookie, 'link', { number: '=1+1', member: id })).ok, false);
  // The members themselves are untouched, and nothing about them reached our own database.
  assert.equal((await act(cookie, 'getData')).data.clients.length, 1);
  assert.ok(!JSON.stringify([...f.profiles.values(), ...f.rpc]).includes('Rahul'));
});

test('the past of a machine, a wrong clock, and fingerprints are not saved', async () => {
  await start();
  const cookie = await gym();
  await connect(cookie);
  assert.equal((await touch(SN, ['1', '2023-05-05 10:00:00'], ['2', plusDays(T, -1) + ' 10:00:00'], ['3', plusDays(T, 3) + ' 10:00:00'])).text, 'OK: 3');
  assert.equal(tab('CheckIns'), undefined);
  assert.equal((await att(cookie, 'status')).data.machines[0].odd, plusDays(T, 3) + ' 10:00:00');
  assert.equal((await call(`cdata?SN=${SN}&table=OPERLOG&Stamp=1`, 'FP PIN=1\tFID=0\tSize=4\tValid=1\tTMP=AAAA')).text, 'OK');
  assert.equal(tab('CheckIns'), undefined);
  assert.equal((await call(`cdata?SN=${SN}&table=ATTLOG`, 'x'.repeat(300_000))).status, 413);
  await touch(SN, ['1', T + ' 10:00:00']);
  assert.equal((await att(cookie, 'status')).data.machines[0].odd, '');
});

test('when it cannot be saved the machine keeps the check-in and sends it again', async () => {
  await start();
  const cookie = await gym();
  await connect(cookie);
  f.batchDown = true;
  assert.equal((await touch(SN, ['7', T + ' 06:42:10'])).status, 503);
  assert.equal((await att(cookie, 'status')).data.machines[0].touched, 0);
  f.batchDown = false;
  assert.equal((await touch(SN, ['7', T + ' 06:42:10'])).text, 'OK: 1');
  // A plan that ended: refused, but not lost. Opening the app looks at the account afresh.
  const look = () => mf.dispatchFetch(ORIGIN + '/api/me', { headers: { cookie } });
  f.subscriptions.get('user-g1').trial_ends_at = '2020-01-01T00:00:00Z';
  await look();
  assert.equal((await touch(SN, ['7', T + ' 09:00:00'])).status, 503);
  f.subscriptions.get('user-g1').trial_ends_at = new Date(Date.now() + 864e5).toISOString();
  await look();
  assert.equal((await touch(SN, ['7', T + ' 09:00:00'])).text, 'OK: 1');
  assert.equal(tab('CheckIns').rows.length, 3);
});

test('one gym never sees or takes the machine of another', async () => {
  await start();
  const a = await gym(), b = await gym({ sub: 'g2', email: 'two@example.com', name: 'Two' });
  await connect(a);
  const taken = await connect(b);
  assert.deepEqual([taken.ok, /another GymOS account/.test(taken.error)], [false, true]);
  await att(b, 'remove', { serial: SN }); // does nothing
  await touch(SN, ['7', T + ' 06:42:10']);
  assert.equal(tab('CheckIns', 0).rows.length, 2);
  assert.equal(tab('CheckIns', 1), undefined);
  assert.deepEqual((await att(b, 'list')).data.machines, []);
  // Let go by its owner, it is refused at once and free for the next one.
  assert.deepEqual((await att(a, 'remove', { serial: SN })).data.machines, []);
  assert.equal((await touch(SN, ['7', T + ' 07:42:10'])).status, 403);
  assert.equal((await connect(b)).ok, true);
  await touch(SN, ['7', T + ' 08:42:10']);
  assert.equal(tab('CheckIns', 1).rows.length, 2);
  assert.equal(tab('CheckIns', 0).rows.length, 2);
});

test('a tab of the owner\'s own with the same name is left alone, and a flood is stopped', async () => {
  await start();
  const cookie = await gym();
  await connect(cookie);
  [...f.sheets.values()][0].tabs.CheckIns = { id: 77, rows: [['My own list'], ['x']] };
  assert.equal((await touch(SN, ['7', T + ' 06:42:10'])).status, 503);
  assert.match((await att(cookie, 'list')).error, /tab called CheckIns/);
  assert.deepEqual(tab('CheckIns').rows, [['My own list'], ['x']]);
  const many = await Promise.all(Array.from({ length: 70 }, () => call(`getrequest?SN=${SN}`)));
  assert.ok(many.some((r) => r.status === 429));
});

test('a trainer can connect one too, and deleting the account lets the machine go', async () => {
  await start({ ADMIN_EMAIL: 'admin@example.com' });
  const { cookie } = await signIn();
  await post('/api/setup', cookie, { gym: 'Arjun Fitness', whatsapp: '9876543210', type: 'trainer' });
  await connect(cookie);
  await touch(SN, ['3', T + ' 06:00:00']);
  assert.equal((await att(cookie, 'list')).data.visits.length, 1);
  const admin = (await signIn({ sub: 'adm', email: 'admin@example.com', name: 'P' })).cookie;
  const gone = await post('/api/admin/do', admin, { action: 'remove', id: 'user-g1', email: 'owner@example.com' });
  assert.equal(gone.ok, true, gone.error);
  assert.equal((await call(`getrequest?SN=${SN}`)).status, 403);
});

test('no fingerprint machines in the UK and the USA', async () => {
  await start();
  const cookie = await gym(undefined, { country: 'GB', whatsapp: '07700 900123', zone: 'Europe/London' });
  const out = await connect(cookie, SN);
  assert.equal(out.ok, false);
  assert.deepEqual((await att(cookie, 'list')).data.machines, []);
});
