# New School Setup — Go Live in 5 Steps

Use this sheet whenever you launch a new client school. Total time: about **10 minutes**.

## 1. Create Supabase project & run the SQL
- Create a new project in [Supabase](https://supabase.com/dashboard).
- Open **SQL Editor → New query**, paste [`supabase/migrations/0001_complete_setup.sql`](supabase/migrations/0001_complete_setup.sql), and click **Run**.
- Allowlist the school's first admin email:
  ```sql
  insert into public.bootstrap_admin_emails (email) values ('admin@school.edu.ng') on conflict do nothing;
  ```
- Optional sanity check: visit `/setup` on the deployed app to confirm every check turns green.

## 2. Deploy Edge Functions & set the 2 secrets
```bash
./scripts/deploy-functions.sh YOUR_PROJECT_REF https://portal.school.edu.ng
```
This configures:
- `ALLOWED_ORIGINS`
- `PAYMENT_KEYS_ENCRYPTION_SECRET`

And deploys all 8 functions:
`provision-school-user`, `verify-flutterwave-payment`, `flutterwave-webhook` (`--no-verify-jwt`), `save-payment-settings`, `dispatch-notification`, `send-push` (`--no-verify-jwt`), `record-subscription-payment`, and `bootstrap-platform-owner` (`--no-verify-jwt`).

## 3. Deploy to Vercel (only 2 environment variables)
[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FYOUR_ORG%2Fedubridge&env=VITE_SUPABASE_URL,VITE_SUPABASE_ANON_KEY&envDescription=Supabase%20URL%20and%20anon%20public%20key%20from%20Project%20Settings%20-%3E%20API&project-name=school-portal)

Set only:
1. `VITE_SUPABASE_URL`
2. `VITE_SUPABASE_ANON_KEY`

Do **not** put `service_role`, Flutterwave secret keys, or webhook hashes in Vercel env vars.

## 4. Open the site & finish the 3-step wizard
1. Open the live URL → tap **Portal Login**.
2. Sign in with the allowlisted admin email (create the user in Supabase Auth or sign up if enabled).
3. Complete **Step 1 (School)** → **Step 2 (Classes)** → **Step 3 (Review & Launch)**.
4. Finish remaining items from the dashboard **Go-live checklist** (teachers, students CSV, fees, parent logins, optional Flutterwave keys).

## 5. Add Auth redirect URL & custom domain
1. In **Supabase → Authentication → URL Configuration**, set **Site URL** to `https://portal.school.edu.ng` and add `https://portal.school.edu.ng/**` to **Redirect URLs**.
2. In **Vercel → Domains**, connect `portal.school.edu.ng`.
3. In the portal under **Settings**, save the domain so multi-host resolution and links match.

Hand [`CLIENT_HANDOVER.md`](CLIENT_HANDOVER.md) to the school administrator when done.
