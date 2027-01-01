# GymOS

Gym owners and personal trainers sign in with Google, get their own Google Sheet, and track members, payments and renewals from their phone.
7-day free trial. Gyms then pay ₹670 a month, ₹1,999 for 3 months or ₹7,999 a year; trainers ₹370, ₹999 or ₹3,999.

- `public/` landing page, app (`app.html`), policy pages, icons
- `public/skeleton.js` the loading shapes of every page. When a page's layout changes, change its shapes too
- `public/trainer.js` the personal trainer's pages, `public/trainer-rules.js` how sessions are counted (shared with the Worker)
- `public/admin.*` the admin dashboard at `/admin`, `public/admin-rules.js` how its numbers are counted
- `src/` Cloudflare Worker: Google sign-in, sheet actions, trial and plans, morning report
- `supabase/migrations/` customer account tables. Gym members are never stored there, only in each owner's sheet
- `test/` automated tests
- `SAAS-SETUP.md` how to go live
- `APK-NOTES.md` how to build the Android APK

`Code.gs`, `Index.html`, `appsscript.json`, `SETUP.md` and `CLOUDFLARE-NOTES.md` belong to the original single-gym version.
