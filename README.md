# Edubridge School Portal

White-label school website, admissions tracker, attendance, gradebook, report cards, and fee portal built for Nigerian private schools (React 19, Vite, Tailwind 4, Supabase).

Every school sets up its own name, logo, colours, classes, term, bank details, and payment keys **inside the app** — no code edits or redeploys per school.

## Go live in 5 steps (~10 minutes)

### 1. Create a Supabase project and run the SQL
1. Create a new project at [supabase.com/dashboard](https://supabase.com/dashboard).
2. Open **SQL Editor → New query**, paste the full contents of [`supabase/migrations/0001_complete_setup.sql`](supabase/migrations/0001_complete_setup.sql), and click **Run** (safe to re-run anytime). Or push to `main` after setting `SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_REF` (optional `SUPABASE_DB_URL`) in GitHub Actions to run [`.github/workflows/deploy-supabase-migrations.yml`](.github/workflows/deploy-supabase-migrations.yml) automatically.
3. Add the Head Admin email to `bootstrap_admin_emails` (leave `school_slug` NULL for global setup access, or set it to lock the email to one school):
   ```sql
   insert into public.bootstrap_admin_emails (email) values ('principal@myschool.edu.ng') on conflict do nothing;
   ```

> **Multiple Vercel projects on one Supabase database:** Each deployment with its own custom link/domain (or unique `VITE_SCHOOL_SLUG`) automatically starts the setup wizard and locks its new school workspace strictly to that domain/slug so every school's data stays isolated by Row Level Security.

### 2. Deploy Edge Functions and set secrets
Run the single deploy script (it checks and sets `ALLOWED_ORIGINS` and `PAYMENT_KEYS_ENCRYPTION_SECRET`, then deploys all 10 functions including `ai-assist`):

```bash
chmod +x scripts/deploy-functions.sh
./scripts/deploy-functions.sh YOUR_PROJECT_REF https://portal.myschool.edu.ng
supabase secrets set --project-ref YOUR_PROJECT_REF GEMINI_API_KEY=your-gemini-api-key
```

### 3. Deploy to Vercel (only 2 env vars)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FYOUR_ORG%2Fedubridge&env=VITE_SUPABASE_URL,VITE_SUPABASE_ANON_KEY&envDescription=Supabase%20project%20URL%20and%20public%20anon%20key%20from%20Project%20Settings%20-%3E%20API&project-name=edubridge-school-portal)

Replace `YOUR_ORG/edubridge` in the URL with your repository fork, or import the repo in Vercel and set only:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

*(Optional: `VITE_VAPID_PUBLIC_KEY` for web push notifications, `VITE_SENTRY_DSN` for error monitoring.)*

### 4. Open the site and complete the 3-step wizard
Visit your deployed URL, open `/portal`, sign in with the Head Admin email from Step 1, and complete the 3-step wizard:
1. **School** — name, auto short name, logo (auto-picks colours), phone/WhatsApp, address
2. **Classes** — sections, arms stepper, auto-suggested session & term, CA1 20 / CA2 20 / Exam 60
3. **Review & Launch** — preview website and tap **Launch School**

Use the **Go-live checklist** on the dashboard to add teachers, import students, set fees, invite parents on WhatsApp, and connect optional online payments.

### 5. Add Auth redirect URL and custom domain
1. In **Supabase → Authentication → URL Configuration**, set **Site URL** to your live domain and add `https://YOUR_DOMAIN/**` to **Redirect URLs**.
2. In **Vercel → Project Settings → Domains**, attach your school domain (e.g. `portal.myschool.edu.ng`).
3. In the portal, open **Settings** and save the same domain under your school profile.

## Local development & verification

```bash
npm install
cp .env.example .env.local   # fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev                  # starts on http://localhost:3000
npm run verify               # runs typecheck + vitest + production build
```

## More guides
- [`NEW_SCHOOL_SETUP.md`](NEW_SCHOOL_SETUP.md) — quick operator checklist per client school
- [`CLIENT_HANDOVER.md`](CLIENT_HANDOVER.md) — one-page guide to hand to the school admin
- [`LAUNCH_CHECKLIST.md`](LAUNCH_CHECKLIST.md) — pre-launch QA (roles, payments, Lighthouse, offline, backup)
- [`TWA.md`](TWA.md) — packaging the PWA as an Android Google Play app
