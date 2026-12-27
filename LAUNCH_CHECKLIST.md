# Launch Checklist

Run through this list once before announcing the portal to parents.

## 1. Environment & Security
- [ ] Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (plus optional `VITE_VAPID_PUBLIC_KEY` / `VITE_SENTRY_DSN`) are set on Vercel.
- [ ] No `service_role`, `FLWSECK`, or webhook hash appears in client code or `VITE_*` vars.
- [ ] `/setup` shows all checks green (tables, storage buckets, Edge Functions, first school).
- [ ] Supabase Auth **Site URL** and **Redirect URLs** match the final HTTPS domain.
- [ ] `npm run verify` passes (`typecheck`, `vitest`, `build`).

## 2. Test Each Role on a Real Phone (360–412px wide)
- [ ] **Admin:** 3-step wizard completed, logo & colours show on public site, student CSV imported, fee assigned, report card previewed.
- [ ] **Teacher:** Sign in on phone, mark attendance (mark all present + toggle absent), enter CA1/CA2/Exam scores, save draft & submit.
- [ ] **Parent:** Sign in via `/portal`, view child attendance, published result, and fee balance, download/share a receipt.

## 3. Payment Test (if online payments are enabled)
- [ ] Enable online payments in **Settings → Payments** with Flutterwave **test keys** first.
- [ ] Complete a small test payment from a parent account and verify:
  - Flutterwave redirects back cleanly.
  - `verify-flutterwave-payment` marks the payment verified.
  - `flutterwave-webhook` succeeds without 401/500 errors.
  - Receipt number is generated and invoice balance updates.
- [ ] Swap to **live keys** before handing over.

## 4. Performance & Offline Check
- [ ] Run **Chrome DevTools → Lighthouse (Mobile)** on `/` and `/portal` — target **Performance >= 90**, **Accessibility >= 90**, **Best Practices >= 90**, **SEO >= 90**.
- [ ] Turn on Airplane Mode and reload: confirm the friendly offline screen appears (never a blank white page).
- [ ] Visit twice on Android Chrome to verify the install banner appears on the **second visit** (not the first).

## 5. Backup & Recovery
- [ ] Verify automated daily database backups are enabled in **Supabase → Database → Backups**.
- [ ] Save a copy of the school's logo, initial CSV roster, and the **Go-live checklist** owner contact.
- [ ] Store the generated `PAYMENT_KEYS_ENCRYPTION_SECRET` in your team password manager (losing it prevents decrypting stored payment keys).
