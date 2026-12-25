# GymOS

Gym owners and personal trainers sign in with Google, get their own Google Sheet, and track members, payments and renewals from their phone.
7-day free trial, then ₹600 a month, ₹3,200 for 6 months or ₹7,000 a year.

- `public/` landing page, app (`app.html`), policy pages, icons
- `public/trainer.js` the personal trainer's pages, `public/trainer-rules.js` how sessions are counted (shared with the Worker)
- `src/` Cloudflare Worker: Google sign-in, sheet actions, trial and plans, morning report
- `supabase/migrations/` customer account tables. Gym members are never stored there, only in each owner's sheet
- `test/` automated tests
- `SAAS-SETUP.md` how to go live
- `APK-NOTES.md` how to build the Android APK

`Code.gs`, `Index.html`, `appsscript.json`, `SETUP.md` and `CLOUDFLARE-NOTES.md` belong to the original single-gym version.
