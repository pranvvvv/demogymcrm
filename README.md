# Gym CRM

Simple no-login gym CRM on Google Sheets + Apps Script.

Flow: **Add form → Google Sheet → Dashboard → WhatsApp reminder → Morning report**

- `Code.gs` – Apps Script backend (sheet read/write, daily report email, JSON API)
- `Index.html` – mobile app UI (also runs as a demo with sample data when opened directly)
- `appsscript.json` – Apps Script manifest
- `SETUP.md` – step-by-step setup
- `public/`, `src/worker.js`, `wrangler.jsonc` – Cloudflare Worker that hosts the app and proxies `/api`
- `APK-NOTES.md` – how to build the Android APK
- `CLOUDFLARE-NOTES.md` – API reference and Cloudflare Worker setup

Never commit your API key; keep it in the sheet's Settings tab and in a Cloudflare secret.
