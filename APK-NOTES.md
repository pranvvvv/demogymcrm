# Android APK for My Gym CRM (free)

Live app: https://gymcrm.pranavdevlpr18.workers.dev

## Why PWABuilder failed before
The site had no web app manifest, no service worker and no icons. Now it has:
`/manifest.webmanifest`, `/sw.js` (offline app shell), icons in `/icons/` (192, 512, maskable), theme colour #ff5a36.

## Build the APK (PWABuilder, free, makes a signed Android app)
1. Wait for Cloudflare to finish deploying, then open the app once in Chrome to check it loads.
2. Go to https://www.pwabuilder.com, paste `https://gymcrm.pranavdevlpr18.workers.dev`, click Start.
3. Click **Package for stores → Android → Generate Package**.
   - Package ID: e.g. `dev.workers.pranavdevlpr18.gymcrm` (keep it; never change later)
   - App name: My Gym CRM, Short name: My Gym
   - Signing key: **Create new** (fill your name, org "My Gym")
4. Download the zip. Inside:
   - `*.apk` – install on phones (allow "Install unknown apps")
   - `*.aab` – only for Google Play
   - `signing.keystore` + `signing-key-info.txt` – **back these up**. You need them for every future update.
   - `assetlinks.json` – contains your package name and SHA-256 fingerprint.

## Remove the browser bar inside the APK
Without this step the app works but shows a small URL bar at the top.
Cloudflare > Workers & Pages > gymcrm > Settings > Variables and secrets > Add (type Text):
- `TWA_PACKAGE` = the package_name from assetlinks.json
- `TWA_SHA256` = the sha256_cert_fingerprints value (several allowed, comma separated)
Deploy. Check `https://gymcrm.pranavdevlpr18.workers.dev/.well-known/assetlinks.json` shows them.
Then uninstall and reinstall the APK.

## Updates
Changes to the site show in the APK automatically (it loads the live site). Rebuild the APK only to change
the icon, name or package settings, and always sign with the same keystore.
