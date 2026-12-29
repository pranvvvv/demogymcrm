# Going live with the SaaS version

Merging to `main` makes Cloudflare replace the current live app, so finish steps 1 to 4 first.
`APP` below means the final address, for example `https://yourdomain.com` (no slash at the end).
Never put secrets in GitHub or in chat.

## 1. Supabase
1. SQL Editor > New query > paste `supabase/migrations/0001_saas.sql` > Run. Do the same with `0002_kind_and_trial_mail.sql`, `0003_admin.sql` and `0004_launch_offer.sql`.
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

`GAS_URL` and `GAS_KEY` belong to the old version and can be deleted after launch.

## 4. Fill in the policy pages
Filled in. Razorpay also asks for a physical address on the contact page: add it to `public/contact.html` and `privacy.html` before connecting payments.

## 5. Your own gym
Sign in and choose **Use my existing sheet** (needs the optional picker settings), then pick your current GymOS sheet.
Afterwards, delete the daily trigger in the old Apps Script so you do not get two reports.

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

## 8. Payments (later)
Razorpay is not connected. Until it is, an account locks when its 7 days end. To open one by hand, use the admin dashboard:
**Give free days**, or **Record payment** for money you received yourself. When Razorpay is added, save its payments with the
`add_payment` function too, so they count in MRR. Prices live in `src/plans.js` (and on the landing and terms pages; a test checks they match).

## 9. Admin dashboard
`APP/admin`, or **Admin dashboard** in the app's side panel. Only `pranavdevlpr18@gmail.com` gets in; set `ADMIN_EMAIL` (Text) in Cloudflare to use another Google account.
`APP/admin?demo` shows it with made-up accounts. The Launch offer box turns the free months for the first accounts on and off; the number of places and months are in the `launch_offer` table (migration `0004_launch_offer.sql`, run it before merging the version that shows it).

Run migration `0003_admin.sql` **before** merging this version, or trial emails and visit counts fail.
- **MRR** counts payments that cover today, spread over their months. Trials and free days add nothing.
- A new name or number is saved in the owner's sheet the next time they open the app, because the sheet has the last word.
- Gym members are never shown: GymOS does not have them.

## For developers
- `npm install`, `npm test` (uses fake Google, Supabase and Resend), `npm run dev` (put the settings in `.dev.vars`).
- `public/app.js` the app's screens. Changes show at once and are then saved; the sheet's answer has the last word.
- `src/worker.js` routes, sign-in, limits, cron. `src/gym-object.js` one queue per gym. `src/gym.js` the sheet actions moved from `Code.gs`.
- `Code.gs` and the root `Index.html` are the original single-gym version, kept for reference. The app is now `public/app.html`.
