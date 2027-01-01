/**
 * GymOS  ·  Google Sheets + Apps Script web app (no login)
 * Flow: Add form -> Google Sheet -> Dashboard -> WhatsApp reminders -> Daily morning report
 *
 * First time: run setup() once from the editor (it creates the tabs and the daily trigger).
 * Then: Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone.
 */

var SHEET_CLIENTS = 'Clients';
var SHEET_SETTINGS = 'Settings';
var SHEET_PLANS = 'Plans';

var HEADERS = ['ID', 'Name', 'Phone', 'Plan', 'Months', 'Amount', 'Start Date', 'Valid Till',
  'Payment', 'Paid On', 'Notes', 'Created At', 'Last Reminder'];

var DEFAULT_SETTINGS = [
  ['Gym name', 'My Gym'],
  ['Owner name', 'Owner'],
  ['Owner WhatsApp (with country code)', '91XXXXXXXXXX'],
  ['Owner email (daily report)', ''],
  ['Country code', '91'],
  ['Currency symbol', '₹'],
  ['Remind days before expiry', 3],
  ['Daily report hour (0-23)', 7],
  ['API key', '']
];

var SETTING_KEYS = {
  'Gym name': 'gym',
  'Owner name': 'owner',
  'Owner WhatsApp (with country code)': 'ownerPhone',
  'Owner email (daily report)': 'ownerEmail',
  'Country code': 'cc',
  'Currency symbol': 'cur',
  'Remind days before expiry': 'remindDays',
  'Daily report hour (0-23)': 'reportHour',
  'API key': 'apiKey'
};

var DEFAULT_PLANS = [
  ['Monthly', 1, 1000],
  ['Quarterly', 3, 2700],
  ['Half-yearly', 6, 5000],
  ['Yearly', 12, 9000]
];

/* ---------------- Web app ---------------- */

function doGet(e) {
  // JSON API for external apps (e.g. Cloudflare): GET ?api=getData&key=YOUR_KEY
  if (e && e.parameter && e.parameter.api) return apiRun_(e.parameter.api, [], e.parameter.key);
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('GymOS')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ---------------- JSON API (for Cloudflare or any other front end) ----------------
 * POST to the /exec URL with header Content-Type: text/plain and body:
 *   {"action":"saveClient","args":[{...}],"key":"YOUR_KEY"}
 * Allowed actions: getData, saveClient, markPaid, renewClient, deleteClient, markReminded, sendReportNow
 * Every call must send the "API key" from the Settings tab. While that is empty, every call is refused.
 */
var API_ACTIONS = { getData: getData, saveClient: saveClient, markPaid: markPaid, renewClient: renewClient,
  deleteClient: deleteClient, markReminded: markReminded, sendReportNow: sendReportNow };

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) {}
  return apiRun_(body.action, body.args || [], body.key);
}

function apiRun_(action, args, key) {
  var out;
  try {
    var need = String(getSettings_().apiKey || '').trim();
    // No key set means closed, not open: this address needs no sign-in.
    if (!need || String(key || '') !== need) throw new Error('Invalid API key');
    var fn = API_ACTIONS[action];
    if (!fn) throw new Error('Unknown action: ' + action);
    out = { ok: true, data: fn.apply(null, args) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- One-time setup ---------------- */

function setup() {
  var ss = SpreadsheetApp.getActive();

  var sh = ss.getSheetByName(SHEET_CLIENTS) || ss.insertSheet(SHEET_CLIENTS, 0);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setFontWeight('bold').setBackground('#ff5a36').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  sh.getRange('C:C').setNumberFormat('@');
  sh.getRange('G:H').setNumberFormat('dd mmm yyyy');
  sh.getRange('J:J').setNumberFormat('dd mmm yyyy');
  sh.getRange('L:M').setNumberFormat('dd mmm yyyy');
  sh.setColumnWidth(2, 180);

  var st = ss.getSheetByName(SHEET_SETTINGS);
  if (!st) {
    st = ss.insertSheet(SHEET_SETTINGS);
    st.getRange(1, 1, 1, 2).setValues([['Setting', 'Value']]).setFontWeight('bold');
    st.getRange(2, 1, DEFAULT_SETTINGS.length, 2).setValues(DEFAULT_SETTINGS);
    st.getRange('B:B').setNumberFormat('@');
    st.setColumnWidth(1, 280);
    st.setColumnWidth(2, 260);
  }

  var pl = ss.getSheetByName(SHEET_PLANS);
  if (!pl) {
    pl = ss.insertSheet(SHEET_PLANS);
    pl.getRange(1, 1, 1, 3).setValues([['Plan name', 'Months', 'Price']]).setFontWeight('bold');
    pl.getRange(2, 1, DEFAULT_PLANS.length, 3).setValues(DEFAULT_PLANS);
  }

  installDailyTrigger();
}

/** Re-run this after changing "Daily report hour" in Settings. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDailyReport') ScriptApp.deleteTrigger(t);
  });
  var hour = Number(getSettings_().reportHour);
  if (isNaN(hour) || hour < 0 || hour > 23) hour = 7;
  ScriptApp.newTrigger('sendDailyReport').timeBased().everyDays(1).atHour(hour).create();
}

/* ---------------- API used by the app ---------------- */

function getData() {
  return {
    settings: publicSettings_(getSettings_()),
    plans: getPlans_(),
    clients: getClients_(),
    today: fmt_(new Date())
  };
}

/** Add a new client (no id) or update an existing one (with id). */
function saveClient(f) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var s = getSettings_();
    var name = String(f.name || '').trim();
    var phone = cleanPhone_(f.phone, s.cc);
    if (!name) throw new Error('Please enter the client name.');
    if (phone.length < 10) throw new Error('Please enter a valid phone number.');
    var plan = findPlan_(f.plan);
    var start = parseDate_(f.start) || today_();
    var expiry = addMonths_(start, plan.months);
    var amount = (f.amount === '' || f.amount == null) ? plan.price : Number(f.amount) || 0;
    var paid = f.payment === 'Paid';
    var sh = sheet_();

    if (f.id) {
      var row = findRow_(f.id);
      if (!row) throw new Error('Client not found. Refresh and try again.');
      var old = sh.getRange(row, 1, 1, HEADERS.length).getValues()[0];
      var paidOn = paid ? (old[9] || new Date()) : '';
      sh.getRange(row, 2, 1, 10).setValues([[name, phone, plan.name, plan.months, amount, start, expiry,
        paid ? 'Paid' : 'Pending', paidOn, String(f.notes || '')]]);
    } else {
      var id = 'M' + Utilities.formatDate(new Date(), tz_(), 'yyMMdd') + '-' + Math.floor(100 + Math.random() * 900);
      sh.appendRow([id, name, phone, plan.name, plan.months, amount, start, expiry,
        paid ? 'Paid' : 'Pending', paid ? new Date() : '', String(f.notes || ''), new Date(), '']);
    }
    return getData();
  } finally {
    lock.releaseLock();
  }
}

function markPaid(id) {
  var row = findRow_(id);
  if (!row) throw new Error('Client not found.');
  sheet_().getRange(row, 9, 1, 2).setValues([['Paid', new Date()]]);
  return getData();
}

/** Renew: new period starts the day after the old one ends (or today if already expired). */
function renewClient(id, planName, startStr, payment) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var row = findRow_(id);
    if (!row) throw new Error('Client not found.');
    var sh = sheet_();
    var r = sh.getRange(row, 1, 1, HEADERS.length).getValues()[0];
    var plan = findPlan_(planName || r[3]);
    var start = parseDate_(startStr);
    if (!start) {
      var next = new Date(r[7]); next.setDate(next.getDate() + 1);
      start = next > today_() ? next : today_();
    }
    var paid = payment === 'Paid';
    var note = String(r[10] || '');
    note = (note ? note + ' | ' : '') + 'Renewed ' + fmt_(new Date()) + ' (' + plan.name + ')';
    sh.getRange(row, 4, 1, 8).setValues([[plan.name, plan.months, plan.price, start, addMonths_(start, plan.months),
      paid ? 'Paid' : 'Pending', paid ? new Date() : '', note]]);
    return getData();
  } finally {
    lock.releaseLock();
  }
}

function deleteClient(id) {
  var row = findRow_(id);
  if (row) sheet_().deleteRow(row);
  return getData();
}

/** Stamps "Last Reminder" when the owner taps a WhatsApp reminder. */
function markReminded(id) {
  var row = findRow_(id);
  if (row) sheet_().getRange(row, 13).setValue(new Date());
  return getData();
}

/* ---------------- Daily report (runs every morning) ---------------- */

function sendDailyReport() {
  var s = getSettings_();
  var t = fmt_(new Date());
  var cs = getClients_().map(function (c) { return enrich_(c, t, s); });
  var active = cs.filter(function (c) { return c.days >= 0; });
  var soon = cs.filter(function (c) { return c.days >= 0 && c.days <= s.remindDays; })
    .sort(function (a, b) { return a.days - b.days; });
  var expired = cs.filter(function (c) { return c.days < 0; });
  var recent = expired.filter(function (c) { return c.days >= -7; });
  var pending = cs.filter(function (c) { return c.payment !== 'Paid'; });
  var due = pending.reduce(function (a, c) { return a + c.amount; }, 0);

  var text = reportText_(s, t, active.length, soon, expired.length, pending, due);
  var ownerLink = s.ownerPhone ? waLink_(s.ownerPhone, text) : '';

  var hot = '#ff5a36';
  var html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:620px;margin:auto;color:#111">' +
    '<div style="background:' + hot + ';color:#fff;padding:22px 24px;border-radius:16px">' +
    '<div style="font-size:14px;opacity:.9">' + esc_(s.gym) + ' · Daily report</div>' +
    '<div style="font-size:26px;font-weight:800;margin-top:4px">' + esc_(niceDate_(t)) + '</div>' +
    '<table style="width:100%;margin-top:14px;color:#fff;font-size:13px"><tr>' +
    statCell_('Active', active.length) + statCell_('Ending in ' + s.remindDays + ' days', soon.length) +
    statCell_('Expired', expired.length) + statCell_('Payment pending', pending.length) +
    '</tr></table></div>' +
    (ownerLink ? '<p style="margin:18px 0"><a href="' + ownerLink + '" style="background:#25d366;color:#08331c;padding:12px 18px;border-radius:999px;text-decoration:none;font-weight:700">Send this report to my WhatsApp</a></p>' : '') +
    section_('Renew reminders due', soon, function (c) { return msgSoon_(s, c); }, function (c) { return whenLong_(c.days) + ' · ' + niceDate_(c.expiry); }) +
    section_('Expired in the last 7 days', recent, function (c) { return msgExpired_(s, c); }, function (c) { return 'Ended ' + niceDate_(c.expiry); }) +
    section_('Payment pending (' + s.cur + money_(due) + ')', pending, function (c) { return msgPay_(s, c); }, function (c) { return s.cur + money_(c.amount) + ' · ' + c.plan; }) +
    '<p style="color:#666;font-size:12px;margin-top:24px">All client details stay in your Google Sheet. Tap a WhatsApp button to open a ready-to-send message.</p></div>';

  if (s.ownerEmail) {
    MailApp.sendEmail({
      to: s.ownerEmail,
      subject: s.gym + ' · ' + niceDate_(t) + ' · ' + active.length + ' active, ' + soon.length + ' ending soon, ' + pending.length + ' unpaid',
      body: text + (ownerLink ? '\n\nSend to WhatsApp: ' + ownerLink : ''),
      htmlBody: html
    });
  }
  return 'Report sent to ' + (s.ownerEmail || '(no email set)');
}

/** Button in the app: send the report right now. */
function sendReportNow() {
  return sendDailyReport();
}

/* ---------------- Message templates ---------------- */

function first_(n) { return String(n).trim().split(/\s+/)[0]; }

function msgSoon_(s, c) {
  return 'Hi ' + first_(c.name) + ',\n\nThis is a friendly reminder from *' + s.gym + '*. Your *' + c.plan +
    '* membership ends *' + whenShort_(c.days) + '* (' + niceDate_(c.expiry) + ').\n\n' +
    'Renew before it ends to keep your training going without a break. Just reply to this message or visit the front desk.\n\nSee you at the gym! 💪';
}
function msgExpired_(s, c) {
  return 'Hi ' + first_(c.name) + ',\n\nYour *' + c.plan + '* membership at *' + s.gym + '* ended on *' + niceDate_(c.expiry) +
    '*.\n\nWe miss you at the gym! Reply to this message to renew today and get back on track. 💪';
}
function msgPay_(s, c) {
  return 'Hi ' + first_(c.name) + ',\n\nA payment of *' + s.cur + money_(c.amount) + '* for your *' + c.plan + '* membership at *' + s.gym +
    '* is pending.\n\nPlease clear it at the front desk or reply here for payment details. Thank you!';
}

function reportText_(s, t, activeN, soon, expiredN, pending, due) {
  var lines = ['*' + s.gym + ' · Daily report*', niceDate_(t), '',
    'Active members: ' + activeN,
    'Ending in ' + s.remindDays + ' days: ' + soon.length,
    'Expired: ' + expiredN,
    'Payment pending: ' + pending.length + ' (' + s.cur + money_(due) + ')'];
  if (soon.length) {
    lines.push('', '*Send renew reminders to:*');
    soon.forEach(function (c) { lines.push('• ' + c.name + ' (' + c.plan + ') ends ' + whenShort_(c.days) + ' · +' + c.phone); });
  }
  if (pending.length) {
    lines.push('', '*Collect payment from:*');
    pending.slice(0, 15).forEach(function (c) { lines.push('• ' + c.name + ' · ' + s.cur + money_(c.amount) + ' · +' + c.phone); });
  }
  return lines.join('\n');
}

/* ---------------- Helpers ---------------- */

function sheet_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET_CLIENTS);
  if (!sh) { setup(); sh = SpreadsheetApp.getActive().getSheetByName(SHEET_CLIENTS); }
  return sh;
}
function tz_() { return Session.getScriptTimeZone(); }
function today_() { return parseDate_(fmt_(new Date())); }
function fmt_(d) {
  if (!d) return '';
  if (!(d instanceof Date)) { d = new Date(d); if (isNaN(d)) return ''; }
  return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}
function parseDate_(s) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
/** Valid till = start + N months - 1 day (e.g. 16 Dec + 1 month -> 15 Jan). */
function addMonths_(d, n) {
  var r = new Date(d.getFullYear(), d.getMonth() + Number(n || 1), d.getDate());
  if (r.getDate() !== d.getDate()) { r.setDate(0); return r; }
  r.setDate(r.getDate() - 1);
  return r;
}
function cleanPhone_(p, cc) {
  var d = String(p || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 && cc) d = String(cc) + d;
  return d;
}
function findRow_(id) {
  var sh = sheet_();
  var n = sh.getLastRow();
  if (n < 2) return 0;
  var ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}
function getClients_() {
  var sh = sheet_();
  var n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, HEADERS.length).getValues().map(function (r) {
    return {
      id: String(r[0]), name: String(r[1]), phone: String(r[2]).replace(/\D/g, ''), plan: String(r[3]),
      months: Number(r[4]) || 0, amount: Number(r[5]) || 0, start: fmt_(r[6]), expiry: fmt_(r[7]),
      payment: String(r[8] || 'Pending'), paidOn: fmt_(r[9]), notes: String(r[10] || ''),
      created: fmt_(r[11]), reminded: fmt_(r[12])
    };
  }).filter(function (c) { return c.id && c.name; });
}
function getPlans_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SHEET_PLANS);
  var rows = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues() : DEFAULT_PLANS;
  return rows.filter(function (r) { return String(r[0]).trim(); })
    .map(function (r) { return { name: String(r[0]).trim(), months: Number(r[1]) || 1, price: Number(r[2]) || 0 }; });
}
function findPlan_(name) {
  var ps = getPlans_();
  for (var i = 0; i < ps.length; i++) if (ps[i].name === name) return ps[i];
  return ps[0] || { name: 'Monthly', months: 1, price: 0 };
}
function getSettings_() {
  var s = { gym: 'My Gym', owner: 'Owner', ownerPhone: '', ownerEmail: '', cc: '91', cur: '₹', remindDays: 3, reportHour: 7, apiKey: '' };
  var st = SpreadsheetApp.getActive().getSheetByName(SHEET_SETTINGS);
  if (st) {
    st.getDataRange().getValues().slice(1).forEach(function (r) {
      var k = SETTING_KEYS[String(r[0]).trim()];
      if (k && String(r[1]).trim() !== '') s[k] = r[1];
    });
  }
  if (!s.ownerEmail) { try { s.ownerEmail = Session.getEffectiveUser().getEmail(); } catch (e) {} }
  s.cc = String(s.cc).replace(/\D/g, '');
  s.ownerPhone = String(s.ownerPhone).replace(/\D/g, '');
  if (s.ownerPhone.length < 10) s.ownerPhone = '';
  s.remindDays = Number(s.remindDays) || 3;
  return s;
}
function publicSettings_(s) {
  return { gym: String(s.gym), owner: String(s.owner), ownerPhone: s.ownerPhone, cc: s.cc, cur: String(s.cur),
    remindDays: s.remindDays, reportHour: Number(s.reportHour) || 7, hasEmail: !!s.ownerEmail, live: true };
}
function enrich_(c, t, s) {
  var d = Math.round((parseDate_(c.expiry) - parseDate_(t)) / 864e5);
  c.days = isNaN(d) ? -9999 : d;
  return c;
}
var MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function niceDate_(s) { var d = parseDate_(s); return d ? d.getDate() + ' ' + MON_[d.getMonth()] + ' ' + d.getFullYear() : ''; }
function whenShort_(n) { return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; }
function whenLong_(n) { return n === 0 ? 'Ends today' : n === 1 ? 'Ends tomorrow' : 'Ends in ' + n + ' days'; }
function money_(n) { return Number(n || 0).toLocaleString('en-IN'); }
function waLink_(phone, text) { return 'https://wa.me/' + String(phone).replace(/\D/g, '') + '?text=' + encodeURIComponent(text); }
function esc_(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
function statCell_(label, n) {
  return '<td style="padding:4px 6px 0 0;vertical-align:top"><div style="font-size:26px;font-weight:800">' + n + '</div><div style="opacity:.9">' + esc_(label) + '</div></td>';
}
function section_(title, list, msgFn, subFn) {
  if (!list.length) return '';
  var rows = list.map(function (c) {
    return '<tr><td style="padding:10px 0;border-bottom:1px solid #eee"><b>' + esc_(c.name) + '</b><br><span style="color:#666;font-size:13px">' +
      esc_(subFn(c)) + ' · +' + esc_(c.phone) + '</span></td><td style="text-align:right;border-bottom:1px solid #eee">' +
      '<a href="' + waLink_(c.phone, msgFn(c)) + '" style="background:#25d366;color:#08331c;padding:8px 12px;border-radius:999px;text-decoration:none;font-weight:700;font-size:13px">WhatsApp</a></td></tr>';
  }).join('');
  return '<h3 style="margin:24px 0 6px;font-size:16px">' + esc_(title) + '</h3><table style="width:100%;border-collapse:collapse">' + rows + '</table>';
}
