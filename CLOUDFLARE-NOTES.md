# The original single-gym version (retired)

GymOS no longer uses any of this. Its web app had no sign-in, so anyone with the address could read and change members.
Do not deploy it with real members, and never write a deployment address here: this repo is public.

## 1. Live backend (Google Apps Script)
- Data lives in the Google Sheet "demogymcrm" (tabs: Clients, Settings, Plans).
- Daily report: time trigger runs `sendDailyReport` every day at the "Daily report hour" (IST).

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

### API key (required)
Without a key every call is refused. The key does not protect the web page itself, which still opens for anyone with the address. In the **Settings** tab add a new row:
A: `API key`, B: a long random secret. From then on every call must send `key`.
Keep the key in a Cloudflare Worker secret, never in browser code.

## 3. Cloudflare setup (already in this repo)
- `wrangler.jsonc` – Worker "demogymcrm", static files from `public/`, `GAS_URL` variable.
- `public/index.html` – the app (same as Index.html). On Cloudflare it calls `/api`; if that fails it shows sample data and the reason.
- `src/worker.js` – serves the app and forwards `/api` to Apps Script, adding the secret key.

Cloudflare dashboard (Workers & Pages > demogymcrm):
- Build: deploy command `npx wrangler deploy`, no build command, root directory blank.
- Settings > Variables and secrets: add **Secret** `GAS_KEY` = the "API key" from the sheet's Settings tab.
- Test: open `https://<your-worker>.workers.dev/api` – it must show `{"ok":true,...}`.

When you change Index.html, copy it to `public/index.html` too (both must stay the same).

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
