# PepUp · Team Operations

An admin-approved, mobile-first internal app for recording **bottles finished labeling**, managing product availability, and coordinating labeling work. Built with Next.js 16, TypeScript, Supabase Auth/Postgres/Realtime, and Web Push. Designed for Vercel.

**Workflow confirmed:** an “addition” means **finishing labeling**, not receiving new bottles. Totals are labeled “bottles labeled”; they are never presented as on-hand inventory. Receipt tracking, sales deductions, and barcode scanning are outside this release. Task progress/completion never creates an addition. Availability remains admin-controlled, including after a new addition.

## What is included

- Searchable product variants, SKU, unit, notes, status filters, and an admin product catalog with archive/restore.
- Positive whole-number bottle entries, person/time, optional lot and note, local-date range totals calculated in Postgres, and recent history.
- Admin corrections with a required reason, immutable original quantity, replacement counted quantity, and an append-only correction/audit trail. Zero voids an entry.
- Normal/urgent labeling requests, per-person acknowledgment, progress notes, status changes, and actor/time history.
- Persistent notification inbox and independent unread state. Out of Stock transitions alert the team and background push names the product and reporter; same-state updates produce no duplicate alert. Labeling an Out of Stock product produces an admin review alert and does not change availability.
- Supabase Realtime subscriptions, visible connection state, refresh on reconnect/focus/reopen, and one-minute reconciliation.
- Separate background push: service worker, opt-in subscriptions, durable queue, leased workers, provider retries, expired-device cleanup, and a Supabase Cron recovery job.
- First-time name-and-PIN registration, Admin approval, returning-user name picker, per-account PIN lockout, legacy email invitation sign-in, RLS, and database-authorized write RPCs.
- Idempotent mutations, stale-edit detection, online-only saves, honest saved/failed states, and persisted unsent addition drafts.
- Read-only sample interface at `/?demo=1`. No sample products are inserted into your database.

## 1. Create the Supabase project

1. Create a project at [Supabase](https://supabase.com/dashboard). Save the database password in your password manager.
2. Open **SQL Editor → New query**. Run [`supabase/migrations/202612070001_core.sql`](supabase/migrations/202612070001_core.sql) and then [`supabase/migrations/202612080001_pin_accounts.sql`](supabase/migrations/202612080001_pin_accounts.sql), in that order, once in a new project. They create the schema, access policies, PIN lockouts, audit records, and Realtime publication membership.
3. Under **Authentication → Sign In / Providers**, enable email/password and **turn off “Allow new users to sign up.”** Leave anonymous sign-in off. The server creates PIN accounts, and their profiles start inactive until an Admin approves them. User metadata is never trusted for roles.
4. Configure a [custom SMTP provider](https://supabase.com/docs/guides/auth/auth-smtp) before inviting employees. Supabase’s default email service has restricted recipients/rate limits and is not suitable for a real team.
5. Under **Project Settings → API Keys**, obtain the project URL, browser publishable key, and **server-only secret key**. The secret key bypasses RLS: never expose it in a browser, commit it, or put it in any `NEXT_PUBLIC_` variable.
6. Keep the API’s default 1,000-row maximum or increase it. The app pages product/employee catalogs; history windows are bounded deliberately, and totals are calculated in SQL without a row cap.

CLI alternative for repeatable development (requires the Supabase CLI and a logged-in account):

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Run the migration on an empty dedicated project. Do not reset an existing business database.

## 2. Run locally and create push keys

Use Node.js 24 and npm. From the repository root:

```sh
npm ci
cp .env.example .env.local
npm run push:keys
openssl rand -hex 32
```

Copy the generated VAPID keys and random dispatcher secret into `.env.local` with the Supabase values:

| Variable                        | Location / meaning                                                        |
| ------------------------------- | ------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Your project URL                                                          |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publishable or legacy anon key, **never** service role                    |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`  | Public VAPID key from `npm run push:keys`                                 |
| `SUPABASE_SERVICE_ROLE_KEY`     | Supabase secret key (`sb_secret_…`); server only                          |
| `VAPID_PRIVATE_KEY`             | Private VAPID key; server only                                            |
| `VAPID_SUBJECT`                 | `mailto:you@yourcompany.com` or an HTTPS contact URL                      |
| `APP_URL`                       | `http://localhost:3000` locally; the final HTTPS Vercel URL in production |
| `PUSH_DISPATCH_SECRET`          | The random value from `openssl rand -hex 32`; server only                 |

Keep one VAPID pair for the deployment. Rotating it requires users to re-enable notifications. Public environment variables are embedded during the build; changing them requires a new Vercel deployment.

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000). Without configured Supabase values, the app shows a setup screen and an explicitly labeled read-only preview. It does not pretend shared data is connected.

## 3. Connect Vercel to this repository

1. In [Vercel](https://vercel.com/new), choose **Add New → Project → Import Git Repository** and select **wynetyme/pushPeps**.
2. Keep the root directory as the repository root. Select the **Next.js** framework preset. Use Node.js **24.x**, install command `npm ci`, and build command `npm run build`. Leave the output directory at the framework default.
3. Add the eight application variables above under Environment Variables. Use a production URL such as `https://your-project.vercel.app` for `APP_URL`. If you do not know the assigned URL yet, deploy once, copy the URL, update `APP_URL`, and redeploy before inviting anyone.
4. Deploy. If you initially deployed without variables, add them and **redeploy**, since the public Supabase and VAPID variables are compiled into the client.
5. Use a dedicated staging Supabase project for Preview deployments. Do not point untrusted preview branches at your production service-role key.
6. In Supabase **Authentication → URL Configuration**, set **Site URL** to the production HTTPS URL. Add these explicit Redirect URLs:
   - `https://your-project.vercel.app/**`
   - `http://localhost:3000/**` if you develop locally.
     Replace with your actual hostname; do not add a wildcard permitting arbitrary sites.
7. Visit the production URL. A sign-in screen means public configuration is loaded. If you see the setup screen, fix the public environment variables and redeploy.

Vercel hosts the UI and server endpoints. Supabase stores all shared business data. The frontend is public code, but business data requires an active authenticated employee and is protected by database policies. No production records or secrets belong in this public GitHub repository.

## 4. Create the first admin

Set `APP_URL` in your local `.env.local` to the production URL if the first invitation should open production. Then run:

```sh
npm run bootstrap:admin -- you@company.com "Your Name"
```

This is a one-time privileged setup command: it invites the address, activates the profile as admin, and records the bootstrap in the audit log. It refuses if an active admin already exists. Run it once; do not run several bootstrap processes simultaneously. No password is printed or stored by the script.

Open the invitation email, choose a password of at least 12 characters, and sign in. In **Admin**, add your actual products and invite employees. Every invitation lets the admin choose Labeler or Admin. Invited employees follow the email link and set their own password. Admins cannot change their own access; another admin must do that.

The sign-in screen also offers **First time here? Create a PIN**. A teammate enters a first name, last-name initial, and the same four-digit PIN twice. Their account appears in **Admin → Team access** as disabled; an Admin enables it before they can see inventory. Once approved, the teammate selects their name from the sign-in list and enters their PIN. A name can be used only once, so an Admin should resolve duplicates before approval. Existing invited users can sign in with email, then click their profile button to set up PIN sign-in; this keeps their email recovery method. Repeating that setup while signed in replaces their PIN. Five incorrect PIN attempts lock the account for 15 minutes. New account creation is limited to five attempts per network address per hour. PIN hashes and synthetic account emails are never readable by browser database clients.

If an invitation email was sent but activation failed, the profile remains visible under Admin → Team access. Enable it there. If the first bootstrap was interrupted after sending the invitation, use the Supabase SQL Editor to finish the bootstrap for the exact email:

```sql
update public.profiles
set role = 'admin', active = true
where id = (select id from auth.users where email = 'you@company.com')
  and not exists (select 1 from public.profiles where role = 'admin' and active);
```

Only a trusted project owner should run that recovery query. After bootstrap, use the in-app access controls for audited role changes. If an employee’s email link expires, use **Forgot your password?** on the sign-in screen or resend an invite through the Supabase Auth dashboard.

## 5. Enable background push delivery

**Realtime is not background push.** Realtime updates connected screens. The following additional setup sends notifications when the PWA is closed.

1. Confirm the VAPID variables and `PUSH_DISPATCH_SECRET` are configured in Vercel and redeploy.
2. In Supabase **Vault**, create two secrets using its secret-entry UI (avoid committing values to SQL):
   - `pepup_app_url` = `https://your-project.vercel.app`
   - `pepup_push_secret` = the exact value of `PUSH_DISPATCH_SECRET` in Vercel.
3. Run [`supabase/push-setup.sql`](supabase/push-setup.sql) in the Supabase SQL Editor. It enables `pg_net` and `pg_cron`, adds an immediate dispatch trigger, and schedules a one-minute retry job. Rerunning it updates the named schedule and trigger.
4. The production `/api/push/dispatch` URL must be reachable by Supabase. If Vercel Deployment Protection intercepts requests, configure a permitted automation path or use the production domain intended for your employees. Do not point the queue at a protected preview deployment.
5. Each employee opens **Help & installation → Enable notifications** and accepts the browser prompt. On iPhone, do this inside the installed Home Screen app.
6. With the app closed, have another admin mark a product Out of Stock. Verify the push names the product and reporting admin, then opens the private inbox. Other update types use a generic push message.

The database creates per-device deliveries alongside each notification. Workers claim a maximum of 30 with row locks and a two-minute lease. Transient failures retry with backoff for up to eight attempts. Expired subscriptions are removed. Successful deliveries are recorded. Delivery is **at least once**; a worker crash after sending can redeliver, so notifications use a stable tag to coalesce duplicates on supported devices. Push delivery timing ultimately depends on the browser/OS. The database inbox does not depend on push permission or provider availability.

Operational checks in Supabase SQL Editor:

```sql
-- Investigate queue failures without exposing subscription URLs or keys.
select id, attempts, next_attempt_at, last_error
from public.push_deliveries
where delivered_at is null
order by next_attempt_at;

-- View the retry schedule.
select jobname, schedule, active from cron.job where jobname = 'pepup-push-retry';

-- After fixing a configuration outage, reset exhausted jobs to retry.
update public.push_deliveries
set attempts = 0, next_attempt_at = now(), last_error = null
where delivered_at is null and attempts >= 8;
```

The app allows the standard Chrome/Android FCM, Firefox Mozilla, and Apple Web Push endpoints. Unsupported push providers still have full inbox/realtime functionality. Notifications contain generic text rather than product information on the lock screen. Disabling an employee’s access removes their push subscriptions; turning off notifications in the app removes the current device subscription.

## Phone installation

**iPhone / iPad:** open the HTTPS URL in Safari → Share → Add to Home Screen → Add. Launch PepUp from the new icon, sign in, and enable notifications from Help & installation. Background Web Push requires iOS/iPadOS 16.4 or later and a Home Screen web app.

**Android:** open the HTTPS URL in Chrome → three-dot menu → Install app (or Add to Home screen). Launch it, sign in, and enable notifications.

If permission is denied, change it in the browser/OS settings and try again. If push is unsupported, continue using the inbox. Install on each employee’s own phone/account. Sign out before sharing a device. A locally preserved addition draft is scoped to the employee ID and is removed on successful save; clear browser site data to remove a discarded draft from the device.

An offline screen replaces failed navigation. Shared business responses are **not** cached by the service worker. An already open screen may display its last loaded data while offline and shows a warning. Reconnect to save; an unconfirmed save retains its request ID so retrying cannot double-count it.

## Daily workflow

1. An admin creates products and sets availability independently of labeling output.
2. An employee finishes labeling, taps **Add bottles**, selects the variant, enters the whole number, and optionally supplies a lot/note.
3. If the product is Out of Stock, the addition is saved but availability stays Out of Stock; admins receive a review notification with an action to update status.
4. Labelers acknowledge requests and update progress. **Completing a request does not record bottles**. Use Add bottles once for that finished run.
5. For an incorrect entry, an admin chooses **Correct**, enters the replacement total for that one entry, and records the reason. Use zero to void; no hard delete is exposed.
6. Date totals apply corrections to the original labeling date. They are output totals for the selected local-date period, not remaining stock. Day boundaries use the viewing phone’s local timezone.

## Security and concurrency

Browser sessions use the public key plus each employee’s access token. All tables have RLS. Authenticated clients receive SELECT privileges only; direct table inserts/updates/deletes are denied. The `mutate` RPC checks active membership and the role for every operation. A database trigger creates inactive Labeler profiles for new auth accounts; editable auth metadata cannot grant privileges.

Each mutation uses a UUID with a saved actor/command/payload/result receipt. Advisory transaction locks serialize retries; different payloads/users cannot reuse the receipt. Product and task edits use row locks and version checks, so stale changes are rejected for review. Additions are individual records rather than read/modify/write totals. Corrections preserve original quantity and actor.

Service-role access exists only in server routes and the one-time bootstrap script. The invitation route validates the caller’s token and active Admin profile before using privileged Auth APIs. The dispatcher requires a separate constant-time-checked secret and validates push endpoints against supported provider domains. Push keys and subscription URLs are not exposed through browser database queries. The service worker does not cache authenticated API responses.

PIN sign-in verifies a salted and peppered PIN hash server-side, then exchanges a one-time Supabase Auth token for an ordinary user session. The pepper uses `PUSH_DISPATCH_SECRET` with a separate derivation context. Keep that secret stable: rotating it invalidates PIN verification until affected users enroll new PINs through a signed-in email account or an owner-managed recovery process. Four-digit PINs are weaker than full passwords; Admin approval and attempt lockout are required safeguards.

Privileged Supabase project owners can modify the database directly; the application cannot enforce its audit invariant against database administrators. Configure backups, restrict dashboard access, and review failed queue jobs as part of normal operation.

## Verification

```sh
npm run typecheck
npm test
npm run build
```

`npm test` executes the real schema/functions/policies in PGlite (embedded Postgres) with simulated Supabase Auth roles and `auth.uid()`. It checks RLS and direct-write denials, roles, inactive access, integer validation, duplicate receipts, distinct additions, stock alerts, audited corrections, stale edits, task separation, per-user reads, revocation, and push leases. PGlite serializes work in one embedded database; it **does not prove real multi-connection races, hosted Auth/Realtime, HTTP routing, or phone push**.

For actual two-session verification after connecting a **staging** Supabase project, create and activate an Admin and a Labeler, set the four `TEST_*` values in `.env.local`, then:

```sh
npm run test:integration
```

This script signs in two independent Supabase clients and verifies:

- A labeler’s addition reaches the admin over a real Realtime subscription.
- Out of Stock notifications reach the labeler.
- Requests reach the labeler; progress reaches the admin.
- Direct API writes, admin RPCs, and self-promotion are denied for labelers.
- Concurrent submissions from both accounts and repeated request IDs produce exact totals.
- A fresh session retrieves a notification created while disconnected.

It creates `QA-…` products/records, archives the test product, and retains the audit trail. Do not run it casually against production. Test secrets never go into GitHub. The script reports an error and exits nonzero if a requirement fails; it never skips unconfigured tests and reports success.

For the actual test record and remaining device checks, see [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

## Intentional first-release limits

- One company/team per Supabase project; no tenant switching.
- Products and employees are paged from the database. The UI shows 100 recent additions, 500 latest tasks, 1,000 recent task events/acknowledgments, and 100 audit actions. Full records stay in Supabase. Totals and unread counts are calculated in SQL and do not truncate. Inbox pages can be loaded incrementally.
- Online-only changes; unsent addition drafts persist locally, other open forms remain mounted on errors. No automatic offline replay.
- Task completion and additions are separate; no “complete and count” shortcut that risks double counting.
- The unit field is catalog metadata; the first-release count workflows specifically measure bottles.
- Push retries stop after eight attempts and require operational attention if exhausted. No email/SMS notification fallback.
- Invite sending crosses Auth and database APIs. If a response is lost at that boundary, verify the employee’s profile before resending; activation can be recovered from Admin. The audited bottle ledger is fully transactional.

## Official references

- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Postgres Changes and Realtime](https://supabase.com/docs/guides/realtime/postgres-changes)
- [Supabase invitations](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail)
- [Supabase database webhooks](https://supabase.com/docs/guides/database/webhooks), [Vault](https://supabase.com/docs/guides/database/vault), and [Cron](https://supabase.com/docs/guides/cron)
- [Next.js PWA guidance](https://nextjs.org/docs/app/guides/progressive-web-apps)
- [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs)
