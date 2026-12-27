# Android App Packaging (TWA / Google Play)

Your portal is already a Progressive Web App (PWA) with maskable icons, offline fallback, and a web manifest. To list it on Google Play as a Trusted Web Activity (TWA):

## Option A — PWABuilder (No CLI required)
1. Deploy your school portal over HTTPS on its final custom domain.
2. Visit [pwabuilder.com](https://www.pwabuilder.com) and enter your live URL.
3. Confirm the manifest, service worker, and icons score green.
4. Click **Package for stores → Android** and download the `.aab` bundle + signing key.

## Option B — Bubblewrap CLI
```bash
npm install -g @bubblewrap/cli
bubblewrap init --manifest=https://portal.myschool.edu.ng/manifest.webmanifest
bubblewrap build
```

## Verify Domain Ownership (`assetlinks.json`)
To hide the browser address bar inside the Android app:
1. Upload the `.aab` to Google Play Console and copy the **App signing key SHA-256 fingerprint** (under *Setup → App integrity*).
2. Open [`public/.well-known/assetlinks.json`](public/.well-known/assetlinks.json) and replace:
   - `package_name` with your Android package ID (e.g. `ng.edu.myschool.portal`).
   - `sha256_cert_fingerprints` with your Play Console SHA-256 fingerprint.
3. Redeploy so `https://portal.myschool.edu.ng/.well-known/assetlinks.json` returns `200 OK` with `application/json`.
