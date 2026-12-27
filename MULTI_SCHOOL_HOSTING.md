# One Supabase project, many school sites on Vercel

One repo, **one Supabase project**, and **one Vercel project per school**. Every Vercel project
deploys this same repo; only its environment variables differ. Each site is locked to its own
school by `VITE_SCHOOL_SLUG`.

## How the pieces fit
| Shared by all schools | Different for each school |
|---|---|
| Supabase URL + anon key, edge functions, storage buckets | `VITE_SCHOOL_SLUG`, name, logo, brand colours, contact details |
| VAPID key (push) | Domain (e.g. `portal.fbcma.edu.ng`), admin email |

Data is separated by school inside the database (every row carries `school_id`, and row-level
security only lets a user see rows of schools they belong to). A site also ignores memberships
the same email may have at other schools, so a parent with children at two schools sees only
the school of the site they signed in on.

## One-time setup (existing project)
1. Supabase SQL editor: run `supabase/migrations/0001_complete_setup.sql` once. It is completely idempotent and safe to re-run, and already includes multi-school hostname resolution (`domain`), themes, and in-app school identity columns.
2. Set the encryption master key, then deploy ALL edge functions (`save-payment-settings`, etc.):
   ```
   supabase secrets set PAYMENT_KEYS_ENCRYPTION_SECRET="$(openssl rand -base64 32)"
   supabase functions deploy verify-flutterwave-payment save-payment-settings provision-school-user dispatch-notification record-subscription-payment
   supabase functions deploy flutterwave-webhook send-push bootstrap-platform-owner --no-verify-jwt
   ```
   Keep a safe copy of that master key. If it is lost, schools just paste their Flutterwave keys again.
   Remember `flutterwave-webhook`, `send-push`, and `bootstrap-platform-owner` must be deployed with `--no-verify-jwt`.
3. Set the allowed sites: `supabase secrets set ALLOWED_ORIGINS="https://portal.fbcma.edu.ng,https://*.vercel.app"`
   (list each custom domain; `https://*.vercel.app` covers every preview/default Vercel address).
4. Supabase Auth -> URL Configuration: add each school's domain to **Redirect URLs**
   (a wildcard such as `https://*.vercel.app/**` works for Vercel addresses).

## Your existing school
Its slug was generated automatically. Find it, and optionally give it a clean one:
```sql
select id, name, slug from public.schools;
update public.schools set slug = 'demo' where name = 'Demo School';  -- optional rename
```
Put the slug in that site's `VITE_SCHOOL_SLUG` and redeploy.

## Adding another school
1. Pick a code: 3-40 characters, lowercase letters, numbers, hyphens (e.g. `fbcma`).
2. Allow the school's admin to create the workspace (SQL editor):
   ```sql
   insert into public.bootstrap_admin_emails (email, school_slug)
   values (lower('head@fbcma.edu.ng'), 'fbcma')
   on conflict (email) do update set school_slug = excluded.school_slug;
   ```
   The email can only create the school with that exact code.
3. Vercel: **Add New -> Project**, import the same repo, then set variables:
   - Same for every school: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`
   - Per school: `VITE_SCHOOL_SLUG=fbcma`, `VITE_SCHOOL_NAME`, `VITE_SCHOOL_SHORT_NAME`, `VITE_SCHOOL_LOGO_URL`, `VITE_BRAND_PRIMARY`, `VITE_BRAND_ACCENT`, address/phone/email, `VITE_SCHOOL_LEVELS`
4. Attach the school's domain in Vercel, and add it to the two lists above (steps 3-4 of one-time setup).
5. Open the new site, sign up with the allow-listed email, confirm the email, and choose **Set up your school**.
   The workspace is created with the site's code. After that, the admin adds teachers and parents inside the app.
6. The school admin opens **Settings -> Online Fee Payments**, pastes the school's own Flutterwave keys, and follows the four on-screen steps (webhook address, secret hash, settlement bank). Until this is done, online payment is simply not offered to parents.

## Things to know
- **Always set `VITE_SCHOOL_SLUG`.** If it is empty, the site falls back to the oldest school in the project.
- One login per email across all sites. The same email and password work on every school site it has been added to.
- Auth emails (confirmation, password reset) come from one sender and one template for the whole project.
- **Each school is paid directly.** Every school connects its own Flutterwave account. Its secret key is encrypted on the server (AES-GCM, tied to that school), never shown again and never visible to other schools or in the browser. Payments are verified with that school's own key and settle to that school's own bank account. Each school also gets its own webhook address and secret hash.
- Existing demo school: to keep using your shared Flutterwave keys for it, set `ALLOW_PLATFORM_FLUTTERWAVE=true` on the edge functions and `VITE_ALLOW_PLATFORM_FLUTTERWAVE=true` plus `VITE_FLUTTERWAVE_PUBLIC_KEY` on that site only. Otherwise connect its keys in Settings like any other school.
- Backups, database size and API limits are shared, so watch usage as schools are added.
- Redeploy a school's Vercel project after changing its variables. A code update means redeploying every school project (connect them all to the same Git branch so they update together).
