# The original single-gym version (retired)

**Do not use this with real members.** It has no sign-in: anyone with the web app address can read, change and delete them. Use GymOS instead.

Flow: **Add form → Google Sheet → Dashboard → WhatsApp reminder → Morning report**

## 1. Create the sheet
1. Open sheets.google.com and create a blank spreadsheet. Name it "GymOS".
2. Menu **Extensions → Apps Script**.

## 2. Paste the code
1. In Apps Script, replace everything in `Code.gs` with the contents of **Code.gs**.
2. Click **+ (Add a file) → HTML**, name it exactly `Index`, and paste the contents of **Index.html**.
3. Optional: Project Settings (gear) → set time zone to *(GMT+05:30) India Standard Time* (or yours).
4. Click **Save**.

## 3. Run setup once
1. In the function dropdown pick **setup** and click **Run**.
2. Google asks for permission (Sheets, Gmail send, triggers). Choose your account → Advanced → Go to project → Allow.
3. Your sheet now has 3 tabs: **Clients**, **Settings**, **Plans**, and a daily report trigger.

## 4. Fill in Settings (tab in the sheet)
| Setting | Example |
|---|---|
| Gym name | Iron Pulse Fitness |
| Owner WhatsApp (with country code) | 919876543210 |
| Owner email (daily report) | leave blank to use your Google email |
| Remind days before expiry | 3 |
| Daily report hour (0-23) | 7 (= 7 AM) |

Edit plan names, months and prices in the **Plans** tab.
If you change the report hour, run **installDailyTrigger** once again.

## 5. Publish the app (no login)
1. **Deploy → New deployment → Select type: Web app**.
2. Execute as: **Me**. Who has access: **Anyone**.
3. Click Deploy and copy the **Web app URL**.
4. Open it on your phone → browser menu → **Add to Home screen**. It now opens like an app.

After any code change: **Deploy → Manage deployments → Edit → Version: New version → Deploy** (the URL stays the same).

## How it works day to day
- **+ button**: add a member (name, phone, plan, start date, paid / not paid). It is written to the Clients tab instantly and "Valid till" is calculated.
- **Home**: active count, members ending in the next 3 days with a WhatsApp **Remind** button, unpaid total.
- **WhatsApp buttons** open WhatsApp with the message already typed. You only press Send. The app stamps "Last Reminder" in the sheet so you don't remind twice.
- **Every morning** you get an email: active, ending soon, expired, payment pending, each with WhatsApp buttons, plus a "Send this report to my WhatsApp" button.
- All history stays in the sheet. Nothing is deleted unless you tap Delete twice.

## Good to know
- "No login" means anyone with the web app link can open it. Don't share the link outside the gym desk.
- WhatsApp messages are not sent automatically (that needs the paid WhatsApp Business API). The app prepares them; you tap send.
- Gmail free accounts can send 100 report emails a day, far above the 1 a day needed.
