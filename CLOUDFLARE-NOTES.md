# Gym CRM: everything you need for the Cloudflare app

## 1. Live backend (Google Apps Script)
- Web app URL: https://script.google.com/macros/s/AKfycbxEidxPvLvBjPA6jQgpiLnh-7npai1BQI5zoTEaI5Tftu8HDI8e8JPT0w5Q9da8ZP2t/exec
- Deployment ID: AKfycbxEidxPvLvBjPA6jQgpiLnh-7npai1BQI5zoTEaI5Tftu8HDI8e8JPT0w5Q9da8ZP2t
- Data lives in the Google Sheet "demogymcrm" (tabs: Clients, Settings, Plans).
- Daily report: time trigger runs `sendDailyReport` every day at the "Daily report hour" (IST).

**Status checked 16 Dec 2026, 8:42 PM IST:** opening the URL while signed out goes to the Google sign-in page.
Cloudflare can't call it until this is fixed:
Deploy > Manage deployments > Edit (pencil) > Who has access: **Anyone** (not "Anyone with Google account") > Version: New version > Deploy.
Test: `curl -L "<URL>?api=getData"` must return JSON, not a sign-in page.

After pasting a new Code.gs: Deploy > Manage deployments > Edit > Version: **New version** > Deploy. The URL and ID stay the same.

## 2. JSON API (added to Code.gs)
Every response: `{"ok":true,"data":...}` or `{"ok":false,"error":"..."}`.
Most actions return the full `getData` object, so the UI can just re-render.

Read (GET):
```
GET <URL>?api=getData&key=YOUR_KEY
```

Write (POST). Use `Content-Type: text/plain` (avoids a CORS preflight that Apps Script can't answer):
```
POST <URL>
{"action":"saveClient","args":[{...}],"key":"YOUR_KEY"}
```
Always follow redirects (Apps Script answers with a 302 to googleusercontent.com).

| action | args | what it does |
|---|---|---|
| getData | [] | settings, plans, clients, today |
| saveClient | [{id?, name, phone, plan, start:"YYYY-MM-DD", amount?, payment:"Paid"/"Pending", notes?}] | adds (no id) or edits (with id) |
| markPaid | ["M261216-123"] | Payment=Paid, Paid On=now |
| renewClient | [id, planName, start "YYYY-MM-DD" or "", "Paid"/"Pending"] | new period; blank start = day after old expiry (or today) |
| deleteClient | [id] | deletes the row |
| markReminded | [id] | stamps Last Reminder = now |
| sendReportNow | [] | emails the daily report now |

getData shape:
```json
{"settings":{"gym":"","owner":"","ownerPhone":"91XXXXXXXXXX","cc":"91","cur":"₹","remindDays":3,"reportHour":7,"hasEmail":true,"live":true},
 "plans":[{"name":"Monthly","months":1,"price":1000}],
 "clients":[{"id":"M261216-123","name":"","phone":"919876543210","plan":"Monthly","months":1,"amount":1000,
   "start":"2026-12-16","expiry":"2027-01-15","payment":"Paid","paidOn":"2026-12-16","notes":"","created":"2026-12-16","reminded":""}],
 "today":"2026-12-16"}
```

### API key (recommended)
Without a key, anyone who finds the URL can read and change members. In the **Settings** tab add a new row:
A: `API key`, B: a long random secret. From then on every call must send `key`.
Keep the key in a Cloudflare Worker secret, never in browser code.

## 3. Recommended Cloudflare setup
Cloudflare Pages (the UI) + one Worker route `/api` that forwards to Apps Script and adds the key.

```js
// worker: env.GAS_URL = web app URL, env.GAS_KEY = API key (wrangler secret put GAS_KEY)
export default {
  async fetch(req, env) {
    if (req.method === 'GET') {
      const r = await fetch(env.GAS_URL + '?api=getData&key=' + encodeURIComponent(env.GAS_KEY), { redirect: 'follow' });
      return new Response(await r.text(), { headers: { 'content-type': 'application/json' } });
    }
    const body = await req.json();               // {action, args}
    body.key = env.GAS_KEY;
    const r = await fetch(env.GAS_URL, { method: 'POST', redirect: 'follow',
      headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) });
    return new Response(await r.text(), { headers: { 'content-type': 'application/json' } });
  }
};
```
The UI then calls `fetch('/api')` and `fetch('/api',{method:'POST',body:JSON.stringify({action,args})})`.
To reuse Index.html: replace its `call()` function with that fetch, and read `.data` from the reply.

## 4. Sheet structure
**Clients** (row 1 = headers):
ID | Name | Phone | Plan | Months | Amount | Start Date | Valid Till | Payment | Paid On | Notes | Created At | Last Reminder
- Phone is stored with the country code, digits only (919876543210).
- Valid Till = Start + months - 1 day (16 Dec + 1 month = 15 Jan).
- Status is worked out, not stored: days = Valid Till - today; <0 Expired, 0..remindDays Ending soon, else Active.

**Settings** (A = name, B = value): Gym name, Owner name, Owner WhatsApp (with country code), Owner email (daily report; blank = your Google email), Country code (91), Currency symbol (₹), Remind days before expiry (3), Daily report hour (0-23) (7), API key (add by hand).

**Plans**: Plan name | Months | Price (Monthly 1 1000, Quarterly 3 2700, Half-yearly 6 5000, Yearly 12 9000).

## 5. WhatsApp
Links are `https://wa.me/<phone digits>?text=<encodeURIComponent(message)>`. Nothing is sent automatically; the owner taps Send.
Templates (renewal, expired, payment, welcome) are in Index.html (`MSG`) and Code.gs (`msgSoon_`, `msgExpired_`, `msgPay_`).

## 6. Limits (free Google account)
Email: 100/day. Script runtime: 6 min per call. Trigger runtime: 90 min/day. Fine for a single gym.
