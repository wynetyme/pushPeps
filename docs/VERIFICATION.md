# Verification record

Checked on December 7, 2026. This describes checks actually performed, not a claim that hosted services or physical phones have been tested.

## Completed locally

- TypeScript strict checking: passed.
- Next.js production compilation and prerendering: passed. Server API routes and the PWA manifest are included in the build.
- 15 automated tests: passed against the real migration in PGlite plus input/push URL validation. The database harness supplies Supabase-like Auth roles and switches between Admin, Labeler, and inactive identities.
- Confirmed direct writes and self-promotion are denied; labelers cannot call admin RPCs or access admin-only audit/review records.
- Confirmed Out of Stock transitions create one persistent alert, unchanged status creates no duplicate, and recording bottles leaves availability unchanged.
- Confirmed repeated request IDs save once, changed payloads/users cannot reuse IDs, independent entries accumulate, and invalid quantities fail.
- Confirmed corrections retain original quantity/actor, append correction history, change effective totals, support zero to void, and reject stale edits.
- Confirmed requests support acknowledgment/progress history and completion does not add bottles.
- Confirmed notification read state is independent for each employee, disabled employees lose access, and push-worker leases do not return already claimed jobs.
- Checked service-worker JavaScript syntax and VAPID generation/configuration with the installed push library.
- Visually inspected the rendered app in the in-app browser at desktop size and a 390 × 844 phone viewport. Checked stock filters, the Out of Stock addition warning, and the mobile bottle-entry dialog. Preview saves are visibly disabled, and sample data is clearly labeled.

- Production HTTP checks passed for the app, manifest, service worker, offline page, and icon. All four API endpoints rejected unauthenticated POST requests with HTTP 401.
- GitHub Actions completed successfully on the initial pushed commit.

## Still required after connecting Supabase and Vercel

A Supabase project link was supplied, but dashboard access is awaiting user sign-in. No project migration, hosted Auth setup, actual employee invitation, production deployment, hosted WebSocket exchange, physical-device installation, or background push delivery has been claimed as tested.

1. Run the migration in a staging Supabase project, configure environment values and invitation email delivery, and bootstrap an admin.
2. Invite and activate a Labeler using the application.
3. Set the staging Admin and Labeler `TEST_*` credentials in `.env.local`, then run `npm run test:integration`. This exercises two real authenticated sessions, real Realtime subscriptions, direct API denials, concurrent submissions, retry deduplication, and reconnect reads. It fails if setup or any check fails.
4. On two separate phones/browsers, sign in with the two accounts. Record an addition and observe it appear without refreshing. Mark a product Out of Stock; observe its labeler alert. Create a request and update its progress in the opposite direction.
5. Submit the same saved request repeatedly and distinct entries at the same time; verify the exact output totals. The automated integration script covers these with real simultaneous requests as well.
6. Disconnect a phone, enter an addition draft, reconnect, and retry. Confirm that the form remains available and only one addition is saved. Reopen the app after the other account made changes; confirm refreshed data and unread count.
7. Install from Safari on iPhone and Chrome on Android. Confirm the icon/standalone layout and numeric keypad on actual devices.
8. Configure Vault, run `supabase/push-setup.sql`, opt in, close the app, and trigger an announcement from the other account. Confirm background delivery and inbox navigation. Repeat with permission denied: the inbox must still work.
9. Disable the Labeler while their session is open; confirm subsequent reads/writes fail and push subscriptions are removed. The screen reconciles within a minute or immediately on a visible profile event/refocus.
10. Inspect Vercel logs, Supabase Cron runs, and exhausted push deliveries before rolling out to the team.

PGlite tests use one embedded database and simulated Auth context. They provide evidence about SQL permissions and transactional logic, but cannot prove hosted Realtime, actual multi-connection scheduling, SMTP deliverability, or mobile OS push behavior. Background push is at least once and may coalesce/repeat a stable notification tag after a worker failure; the persistent inbox remains authoritative.
