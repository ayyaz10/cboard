# Isolated SQL fix acceptance - 2026-12-26

## Candidate scope

This addendum supersedes the earlier manifest statement that no migration is included for the following six verified files. It does not bundle or apply migrations automatically:

- `supabase/migrations/202612260002_notes_lifecycle_forward_fix.sql`
- `supabase/migrations/202612260003_reminder_update_delete_forward_fix.sql`
- `supabase/migrations/202612260004_revoke_api_truncate.sql`
- `supabase/tests/notes_lifecycle_forward_fix.sql`
- `supabase/tests/user_reminder_update_delete.sql`
- `supabase/tests/api_truncate_forward_fix.sql`

The application JavaScript was not changed by this addendum. Existing candidate Node, Playwright, build, and PWA results remain historical verification recorded in `RELEASE_CANDIDATE_VERIFICATION.md`; those suites were not rerun for SQL-only changes.

## Disposable database evidence

- Project: `cboard-backup-acceptance-20261226-9d2e4f7a`.
- Image: pinned Supabase Postgres 15.20.0.004.
- Pre-start headroom: 7.42 GiB free RAM and 17.20 GiB free on G:.
- The Compose network was internal. Every started container had the exact project label and no configured/effective host port binding. Only this project's `db`, `rest`, and `storage` services were started. No other container or volume was changed. The unidentified host PostgreSQL port 5432 was never contacted.
- Applied 32 repository baseline migrations through `202612260001_legacy_finance_rpc_anon_revoke.sql`, followed by the three fixes above. All target migration runs exited 0.
- A normal PostgreSQL NOTICE interrupted the first PowerShell loop; before resuming, the possibly completed migration was verified by its table, four policies, and enabled RLS postconditions. It was not rerun. All remaining baseline migrations completed successfully.
- SQL regressions: Notes `psql -v ON_ERROR_STOP=1` exit 0; reminders exit 0; TRUNCATE exit 0. Then the candidate copies of all three migrations and tests were run: 6/6 commands exited 0.
- Two synthetic Auth rows (`example.invalid`) invoked the actual enabled `on_auth_user_created_profile` trigger and created exactly two synthetic profiles. A first fixture attempt used disallowed hyphens in usernames and rolled back; corrected alphanumeric usernames passed. No application migration change was needed for that fixture error.

## Postconditions

- Notes lifecycle and pre-trash constraints are present and validated; size trigger is enabled; search index is valid and ready.
- Authenticated role can execute `search_notes`, `update_user_reminder`, and `delete_user_reminder`; anon cannot execute them.
- Auth signup trigger is attached to `auth.users` and enabled. `handle_new_user_profile()` denies anon and authenticated EXECUTE while preserving service-role EXECUTE.
- API roles have no effective TRUNCATE on any of 35 public ordinary/partitioned tables. Service role has effective TRUNCATE on 33 tables after the migration. The migration's per-table pre/post assertion passed, preserving its pre-migration effective service-role access. The TRUNCATE regression passed.
- Owner-scoped Notes and reminder behavior, stale update handling, and cross-user denial passed in the SQL regressions.

## Release checklist and rollback

1. Keep production at **NO-GO** until a fresh production migration-ledger and postcondition reconciliation confirms whether these three migrations are needed and that all preceding migration dependencies are satisfied. Never replay historical migrations blindly.
2. Obtain the missing production-only Auth signup trigger attachment/enabled metadata and exact pre-change ACL snapshot. Disposable evidence does not prove production state.
3. Apply any approved production SQL through the separately approved migration process, not the Pages artifact. Capture exact grants and function definitions first. Notes and reminder files are transactional; a failure aborts their transaction. The TRUNCATE migration is a single guarded DO statement and aborts if API restrictions or service-role preservation fail.
4. Do not blanket-regrant privileges for rollback. If a post-check fails after a successful migration, stop rollout and use a reviewed forward correction; any rollback must restore only exact ACL/function state captured before the change. No down migration is prepared or approved.
5. The candidate remains separate from the live GitHub Pages site at `main:/docs`. Publish the reviewed immutable candidate artifact only after separate approval, then verify the deployed artifact and smoke checks. Keep the four Gemini handlers disabled by default and verify no provider calls until a separately approved function rollout.
6. Keep backup/restore excluded and disabled; `CB-BKP-001` remains P0.

**Verdict: NO-GO for production release.** Local disposable SQL acceptance passed. Production compatibility, exact migration sequencing, production signup-trigger evidence, and owner-approved publication/rollout remain unresolved. No production writes, deployments, Git commits, or pushes occurred.