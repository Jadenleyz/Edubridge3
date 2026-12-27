# Subscriptions & Platform Owner Guide

Edubridge enforces per-school subscriptions and a 30-day free trial **in PostgreSQL** via Row Level Security (RLS) policies and server-side Edge Functions. The frontend reflects the server status, while the database is the real access gate.

- **Suspension only blocks access.** No school data is ever deleted or altered.
- **Public school websites stay online** in every status (`trial`, `trial_ending`, `active`, `due_soon`, `grace`, `suspended`).

## Status Lifecycle

| Status | Access | Meaning |
| --- | --- | --- |
| `trial` | Full read & write | Free trial active (> 7 days left) |
| `trial_ending` | Full read & write | Free trial has 7 days or fewer left |
| `active` | Full read & write | Paid plan active (> 7 days left) or manual `active` override |
| `due_soon` | Full read & write | Paid plan expires within 7 days |
| `grace` | **Read-only** | Trial or paid period ended; within `grace_days` (default 7) |
| `suspended` | **Blocked** | Grace ended or manual `suspended` override |

`manual_override` (`active` or `suspended`) always wins over dates.

## 1. First-Time Setup (Automatic Platform Owner)

No passwords are ever written in code, SQL, or docs. You set one secret and receive an email link to pick your own password.

1. Run `supabase/migrations/0001_complete_setup.sql` (idempotent, safe to re-run).
2. Set `PLATFORM_OWNER_EMAIL` as a Supabase Edge Function secret:
   ```bash
   supabase secrets set --project-ref YOUR_PROJECT_REF PLATFORM_OWNER_EMAIL=you@yourdomain.com
   ```
   *(Also make sure `ALLOWED_ORIGINS` includes your site origin, e.g. `https://YOUR_DOMAIN`.)*
3. Deploy the Edge Functions (this deploys `bootstrap-platform-owner` with `--no-verify-jwt` and `record-subscription-payment`):
   ```bash
   ./scripts/deploy-functions.sh YOUR_PROJECT_REF https://YOUR_DOMAIN
   ```
4. In **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**, add:
   - `https://YOUR_DOMAIN/platform`
   - (and your preview/local URL + `/platform` if testing before launch)
5. Open `/platform` while signed out, enter your email, and click **Send me a setup link**.
   - You will always see the neutral confirmation: *"If this email is the platform owner, a link has been sent."*
6. Open the email link, set your password on the reset-password screen, and you will land signed in on `/platform`.
7. Tap **Settings** in `/platform` to configure:
   - Default `trial_days` (default `30`)
   - `support_whatsapp` number
   - `bank_details` shown to school admins on renewal modals
   - `renewal_message` used for the WhatsApp button
   - **Platform admins**: add additional owners by email or remove others with confirmation (you cannot remove yourself or the last remaining admin).

### Troubleshooting

- **Link expired:** Return to `/platform`, enter the owner email, and click **Send me a setup link** again to receive a fresh link (rate-limited to 3 requests per hour per IP and per email).
- **Email not arriving:** Check your spam/junk folder and verify **Supabase Dashboard → Authentication → Rate Limits** (Supabase's built-in mailer is capped tightly for production). For reliable delivery, configure a **custom SMTP provider** (such as Resend, Postmark, or Brevo) under **Authentication → SMTP Settings**.
- **Wrong email entered:** Nothing is created and no error reveals which email is configured. Verify the exact value of your `PLATFORM_OWNER_EMAIL` secret in Supabase and retry (note that matching is case-insensitive).

### Manual Fallback (If Email Setup Is Blocked)

1. Go to **Supabase Dashboard → Authentication → Users → Add user → Create new user**, enter your email, pick a strong password, and check **Auto Confirm User**.
2. Run this SQL in the **Supabase SQL Editor** to grant platform admin access:
   ```sql
   INSERT INTO public.platform_admins (user_id, email)
   SELECT id, lower(email) FROM auth.users WHERE lower(email) = lower('you@yourdomain.com')
   ON CONFLICT (email) DO UPDATE SET user_id = EXCLUDED.user_id;
   ```


## 2. Onboarding a New School

- A school with no row in `school_subscriptions` yet counts as `trial` until its admin finishes the 3-step first-run wizard.
- When `schools.onboarding_completed` flips to `TRUE`, the trigger `trg_school_onboarding_subscription` automatically inserts a `trial` row starting `NOW()` for `trial_days`.
- Re-running the setup wizard **never restarts** the trial (`ON CONFLICT (school_id) DO NOTHING`).

## 3. Recording a Payment

1. Open `/platform` and tap the school card.
2. Fill **Amount (NGN)**, **Method** (`bank_transfer`, `cash`, or `flutterwave`), **Reference** (unique), **Months covered**, and optional note.
3. Click **Record payment** (calls the `record-subscription-payment` Edge Function).
   - Converts `trial` → `paid`.
   - Sets `expires_at = GREATEST(trial_ends_at_or_expires_at, NOW()) + N months` so paying early never loses remaining trial/paid days.
   - Clears any suspension override.
   - Idempotent by `reference` (double-submit returns `duplicate: true` safely).
   - Writes an entry to `subscription_audit`.

## 4. Suspending, Reactivating & Extending Trials

From a school's detail panel in `/platform`:
- **Suspend / Reactivate:** Requires a reason/note and explicit confirmation click. Logged to `subscription_audit`.
- **Extend trial:** Adds `N` days to `GREATEST(trial_ends_at, NOW())` and requires a note.
- **Edit expiry:** Directly sets `expires_at` on a paid plan.
- **Convert to paid:** Switches plan status without recording a payment row.

## 5. Scheduled Reminders

The SQL function `public.run_subscription_reminders()` sends concise, deduplicated in-app notifications (which also trigger Web Push automatically) to active school admins on:
- Trial: day 20, day 27, end day, and suspension
- Paid: 7 days before expiry, expiry day, and suspension

If `pg_cron` is enabled on your Supabase project, `0001_complete_setup.sql` schedules it automatically at `08:00 UTC` daily. Otherwise, run it daily via a scheduled job calling `SELECT public.run_subscription_reminders();`.

## 6. Testing Every Status on a Demo School

Find your demo school ID:
```sql
SELECT id, name FROM public.schools ORDER BY created_at LIMIT 1;
```

Replace `SCHOOL_ID` below and refresh the app to test each state:

- **`trial` (18 days left):**
  ```sql
  UPDATE public.school_subscriptions
  SET plan_status = 'trial', manual_override = NULL,
      trial_started_at = NOW() - INTERVAL '12 days',
      trial_ends_at = NOW() + INTERVAL '18 days'
  WHERE school_id = 'SCHOOL_ID';
  ```
- **`trial_ending` (3 days left):**
  ```sql
  UPDATE public.school_subscriptions
  SET plan_status = 'trial', manual_override = NULL,
      trial_ends_at = NOW() + INTERVAL '3 days'
  WHERE school_id = 'SCHOOL_ID';
  ```
- **`grace` (read-only — reads work, writes blocked):**
  ```sql
  UPDATE public.school_subscriptions
  SET plan_status = 'trial', manual_override = NULL,
      trial_ends_at = NOW() - INTERVAL '2 days', grace_days = 7
  WHERE school_id = 'SCHOOL_ID';
  ```
- **`suspended` (admins see renewal screen; teachers/parents see neutral pause screen):**
  ```sql
  UPDATE public.school_subscriptions
  SET plan_status = 'trial', manual_override = NULL,
      trial_ends_at = NOW() - INTERVAL '10 days', grace_days = 7
  WHERE school_id = 'SCHOOL_ID';
  ```
- **`due_soon` (paid, 5 days left):**
  ```sql
  UPDATE public.school_subscriptions
  SET plan_status = 'paid', manual_override = NULL,
      expires_at = NOW() + INTERVAL '5 days'
  WHERE school_id = 'SCHOOL_ID';
  ```
- **`active` (restore demo school):**
  ```sql
  UPDATE public.school_subscriptions
  SET plan_status = 'paid', manual_override = NULL,
      expires_at = NOW() + INTERVAL '365 days'
  WHERE school_id = 'SCHOOL_ID';
  ```

*(Note: sign out/in or wait 2 minutes if testing cached status in `AuthContext`.)*
