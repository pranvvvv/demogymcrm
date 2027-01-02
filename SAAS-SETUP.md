# Going live with the SaaS version

Merging to `main` makes Cloudflare replace the current live app, so finish steps 1 to 4 first.
`APP` below means the final address, for example `https://yourdomain.com` (no slash at the end).
Never put secrets in GitHub or in chat.

## 1. Supabase
1. SQL Editor > New query > paste `supabase/migrations/0001_saas.sql` > Run. Do the same with `0002_kind_and_trial_mail.sql`, `0003_admin.sql`, `0004_launch_offer.sql`, `0005_pay_early.sql` and `0006_close_defaults.sql`.
2. Project Settings > API Keys: copy a **secret** key (starts with `sb_secret_`).
3. After step 2 below: Authentication > Sign In / Providers > Google > turn on, paste the Google client ID, save. The secret is not needed there.

## 2. Google Cloud (free)
1. console.cloud.google.com > create a project, for example "GymOS".
2. APIs & Services > Library: turn on **Google Sheets API**, **Google Drive API** and **Google Picker API**.
3. Google Auth Platform > Branding: app name, support email, home page `APP`, privacy `APP/privacy`, terms `APP/terms`.
4. Data Access > add scopes: `openid`, `userinfo.email`, `userinfo.profile`, `drive.file`. Nothing else.
5. Clients > Create > **Web application**. Redirect URI: `APP/auth/callback`. Copy the client ID and secret.
6. Optional, for "Use my existing sheet": Credentials > Create API key, limited to the Picker API and to your site address.
7. Audience: add your Gmail as a test user. Press **Publish app** before real customers join, because test sign-ins stop working after 7 days.

## 3. Cloudflare settings
Workers & Pages > gymcrm > Settings > Variables and secrets.

| Name | Type | Value |
|---|---|---|
| `APP_SECRET` | Secret | Any random text of 40+ characters. Changing it signs everyone out and makes them reconnect Google |
| `SUPABASE_URL` | Text | `https://rrzvvxtghtfenvhamdux.supabase.co` |
| `SUPABASE_SECRET_KEY` | Secret | From step 1 |
| `GOOGLE_CLIENT_ID` | Text | From step 2 |
| `GOOGLE_CLIENT_SECRET` | Secret | From step 2 |
| `GOOGLE_API_KEY`, `GOOGLE_APP_ID` | Text | Optional. The API key, and the Google Cloud project **number** |
| `APP_URL` | Text | `APP`, used by the morning alert, email and WhatsApp test |
| `RESEND_API_KEY` | Secret | For free trial and plan emails only. A **Sending access** key from Resend. Nothing is emailed until this is set |
| `EMAIL_FROM` | Text | For example `GymOS <hello@yourdomain.com>`, on a domain verified in Resend. A workers.dev address cannot send email |

`GAS_URL`, `GAS_KEY`, `google-client` and `supabase-sec` are leftovers that no code reads. Delete them.
A key that was ever pasted in a chat, email or file counts as leaked: make a new one and delete the old one.

## 4. Fill in the policy pages
Filled in. Razorpay also asks for a physical address on the contact page: add it to `public/contact.html` and `privacy.html` before asking Razorpay to approve the account.

## 5. Your own gym
Sign in and choose **Use my existing sheet** (needs the optional picker settings), then pick your current GymOS sheet.
Afterwards, in the old Apps Script: **Deploy > Manage deployments > Archive**, because its address shows members to anyone without sign-in. Delete its daily trigger too, so you do not get two reports.

## 6. Automatic WhatsApp reminders (test only)
Off until these are set. Uses WhatsApp's official Cloud API with Meta's free test number, which reaches up to 5 numbers you verify.
The app itself also refuses to write to anyone outside `WHATSAPP_TEST_NUMBERS`, so real members never get a test message.
1. developers.facebook.com > Create App > **Connect with customers through WhatsApp**. In **API Setup**, add your own phone under "To".
2. WhatsApp Manager > Message templates > create `membership_ending`, language English, with four blanks:
   `Hi {{1}}, your {{2}} membership at {{3}} ends on {{4}}. Reply here or visit the front desk if you have a question.`
3. In Cloudflare add `WHATSAPP_TOKEN` (Secret), `WHATSAPP_PHONE_ID` (Text, the test number's ID) and `WHATSAPP_TEST_NUMBERS` (Text, for example `919876543210`).
4. Add a member with that number whose plan ends within 3 days. The message goes out at the "Daily report hour" in the sheet's Settings tab.

Reaching real members needs each gym's own WhatsApp Business number, approved wording, the member's consent, and a paid rate per message.

## 7. Speed, logs and rollback
- **Speed:** Cloudflare > gymcrm > Observability > Query Builder: filter `event = api`, show **p95** of `ms`, group by `action`. Add an alert there if you want one.
- **Logs:** every line is JSON with an `event` name. They hold no member details.
- **Rollback:** Cloudflare > gymcrm > Settings > Build > Deploy command: `npm run deploy`. It tests, deploys, checks the live app and puts the previous version back if a check fails.

## 8. Payments (Razorpay)
Run `supabase/migrations/0005_pay_early.sql` **before** merging this version. Without it, paying early costs the owner their remaining free days.

Owners pay once for each period and the plan does not renew by itself. Three settings in Cloudflare switch it on:

| Name | Type | Value |
|---|---|---|
| `RAZORPAY_KEY_ID` | Text | Starts with `rzp_test_` or `rzp_live_` |
| `RAZORPAY_KEY_SECRET` | Secret | Shown once by Razorpay, together with the key ID |
| `RAZORPAY_WEBHOOK_SECRET` | Secret | Any long random text. Type the same text in Razorpay's webhook form |

1. **Test first.** In Razorpay switch to Test Mode > Account & Settings > API Keys > Generate. With test keys only the admin account sees the Pay buttons, so nobody else can get a plan with a test card.
   Pay with a test card or UPI, check **Admin > Payments**, then press **Undo payment** on your account so it does not count in MRR.
2. **Webhook**, once in Test Mode and again in Live Mode: Account & Settings > Webhooks > Add. Address `APP/api/razorpay`, the same secret as above, events `payment.authorized` and `payment.captured`.
   It opens the plan even if the owner closes the app right after paying.
3. **Go live** after Razorpay approves the account: replace the two keys with the live ones. Without the webhook secret, live payments stay off.

- Razorpay shows prices in rupees. Cards from outside India need Razorpay's separate approval for international payments.
- **Refunds:** refund in Razorpay, then press **Undo payment** in the admin dashboard. One does not do the other.
- To open an account by hand, use **Give free days** or **Record payment** in the admin dashboard.
- Prices live in `src/plans.js` (and on the landing and terms pages; a test checks they match).

## 9. Admin dashboard
`APP/admin`, or **Admin dashboard** in the app's side panel. Only `pranavdevlpr18@gmail.com` gets in; set `ADMIN_EMAIL` (Text) in Cloudflare to use another Google account.
`APP/admin?demo` shows it with made-up accounts. The Launch offer box turns the free months for the first accounts on and off; the number of places and months are in the `launch_offer` table (migration `0004_launch_offer.sql`, run it before merging the version that shows it).

Run migration `0003_admin.sql` **before** merging this version, or trial emails and visit counts fail.
- **MRR** counts payments that cover today, spread over their months. Trials and free days add nothing.
- A new name or number is saved in the owner's sheet the next time they open the app, because the sheet has the last word.
- Gym members are never shown: GymOS does not have them.

## 10. Fingerprint and face machines
Nothing to set up and no secrets. Owners connect their own machine in the app: **Attendance** in the side panel.
- Works with machines that have **Cloud Server Setting** or **ADMS** in their menu (the ZKTeco "push" protocol, also used by eSSL). Others only talk to a computer in the gym.
- A machine is known by its **serial number**, because that is all it can send. It must be added in an account first, and belongs to one account at a time. Somebody who knows a serial number could add false check-ins, but cannot read anything.
- Older machines only speak plain HTTP on port 80. On a domain of your own, **Always Use HTTPS** must not redirect `/iclock/*`, or they cannot connect.
- Check-ins go to the owner's sheet, tabs `CheckIns` and `MachineNumbers`. When saving fails or the plan has ended, the machine keeps them and sends them again.
- Each machine calls about once a minute, so 60 machines make about 90,000 calls a day. Cloudflare's free plan allows 100,000 a day for everything together.
- An owner wrote that their machine belongs to another account: check who, then ask that owner to press **Disconnect**.

## 11. UK and USA
Run `supabase/migrations/0007_abroad.sql` **before** this version goes live. Nothing below is needed for India.
- **Payments for GymOS plans (Dodo Payments)**: make 12 products there, one for each country, kind and period, at the prices in `src/plans.js`. Then add in Cloudflare:
  | Name | Value |
  |---|---|
  | `DODO_API_KEY` | secret key from Dodo |
  | `DODO_WEBHOOK_SECRET` | from Dodo's webhook page; the webhook address is `/api/dodo` |
  | `DODO_PRODUCTS` | `{"GB-gym-monthly":"pdt_...","GB-gym-quarterly":"pdt_...", ...}` |
  | `DODO_LIVE` | `on` with the live key. Leave it out with a test key: then only admins see the Pay buttons |
  Until all three are there, owners in the UK and USA see prices and a contact link, and cannot pay. Razorpay stays for India.
- **Collecting from members by itself**: `COLLECT` = `on` lets a gym connect its own Stripe or GoCardless. The money goes to the gym, never through GymOS. Try it with a test key first.
- **Reminder emails to members**: `AUTO_EMAIL` = `on` shows the switch to owners, who turn it on for their own gym. It needs Resend with your own domain. It stays off until you decide.
- **Machines** cannot be connected in the UK and USA, because of the rules on fingerprints and faces there. They have the QR poster instead.

## 12. Pages for members, and staff
Nothing to set up. Owners turn each page on under Settings, **Members online**.
- `/join/<gym>` joining form, `/in/<gym>` check-in, `/m/<gym>/<member>/<key>` one member's own page. Anybody who has a member's link can see that page. **Change all links** makes the old ones stop working.
- Staff sign in at `/auth/google?staff` with an address the owner added. GymOS does not ask them for access to any sheet.
- New tabs in the owner's sheet are made when first used: `MemberInfo`, `JoinRequests`, `Waivers`, `Classes`, `ClassBookings`.

## For developers
- `npm install`, `npm test` (uses fake Google, Supabase and Resend), `npm run dev` (put the settings in `.dev.vars`).
- `public/app.js` the app's screens. Changes show at once and are then saved; the sheet's answer has the last word.
- `src/worker.js` routes, sign-in, limits, cron. `src/gym-object.js` one queue per gym. `src/machine.js` and `src/attendance.js` the machines and their check-ins. `src/gym.js` the sheet actions moved from `Code.gs`.
- `Code.gs` and the root `Index.html` are the original single-gym version, kept for reference. The app is now `public/app.html`.
