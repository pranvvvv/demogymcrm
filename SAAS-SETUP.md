# Going live with the SaaS version

Merging to `main` makes Cloudflare replace the current live app, so finish steps 1 to 4 first.
`APP` below means the final address, for example `https://yourdomain.com` (no slash at the end).
Never put secrets in GitHub or in chat.

## 1. Supabase
1. SQL Editor > New query > paste `supabase/migrations/0001_saas.sql` > Run.
2. Project Settings > API Keys: copy a **secret** key (starts with `sb_secret_`).
3. After step 2 below: Authentication > Sign In / Providers > Google > turn on, paste the Google client ID, save. The secret is not needed there.

## 2. Google Cloud (free)
1. console.cloud.google.com > create a project, for example "My Gym CRM".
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
| `APP_URL` | Text | `APP`, used in the morning email |
| `RESEND_API_KEY` | Secret | For morning emails. Needs your own domain verified in Resend |
| `EMAIL_FROM` | Text | For example `My Gym CRM <reports@yourdomain.com>` |

`GAS_URL` and `GAS_KEY` belong to the old version and can be deleted after launch.

## 4. Fill in the policy pages
Filled in. Razorpay also asks for a physical address on the contact page: add it to `public/contact.html` and `privacy.html` before connecting payments.

## 5. Your own gym
Sign in and choose **Use my existing sheet** (needs the optional picker settings), then pick your current Gym CRM sheet.
Afterwards, delete the daily trigger in the old Apps Script so you do not get two reports.

## 6. Payments (later)
Razorpay is not connected. Until it is, an account locks when its 7 days end. To open one by hand, set `plan` and
`paid_until` for that user in the Supabase `subscriptions` table. Prices live in `src/plans.js` (and on the landing and terms pages; a test checks they match).

## For developers
- `npm install`, `npm test` (uses fake Google, Supabase and Resend), `npm run dev` (put the settings in `.dev.vars`).
- `src/worker.js` routes, sign-in, cron. `src/gym-object.js` one queue per gym. `src/gym.js` the sheet actions moved from `Code.gs`.
- `Code.gs` and the root `Index.html` are the original single-gym version, kept for reference. The app is now `public/app.html`.
