# Life Plans (Step 10)

The authenticated `/plans` screen combines Purchase Wishlist entries, Big Goal planning wrappers, Task milestones, private Vision Board images, and timezone-aware Countdowns. It reuses the Finance workspace savings goals, Progress Tracker goals, Life Areas/Projects, and unified Tasks; a Wishlist status change does not create a ledger transaction. The optional "Record purchase in Finance" action only opens the existing transaction editor with editable values.

## Database and storage

Apply `supabase/migrations/202611240002_life_plans_wishlist_vision_countdowns.sql` after the existing Finance, user Tasks, and Step 6 Life Areas migrations. It adds owner-scoped plan tables, RLS and ownership checks, two task-link/order RPCs, and a private `cboard-vision` storage bucket limited to 5 MiB JPEG, PNG, or WebP files. Vision object keys begin with the authenticated user UUID. The browser requests expiring signed URLs only for that user's records.

Run `supabase/tests/life_plans.sql` only against a local or disposable isolated Supabase database after applying the migration. In that isolated project's Authentication dashboard, create and confirm two test users with emails `life-plans-a@example.com` and `life-plans-b@example.com`; the SQL test resolves their real `auth.users.id` values, sets the request identity, and checks owner isolation. The script fails before writing test rows if either fixture is missing and rolls back its plan records. Never create these fixtures or run this test against production.

## Countdown dates

Date-only entries compare calendar days in the selected IANA timezone. When a time is supplied, the saved date/time is interpreted in that timezone; non-existent daylight-saving clock times are rejected. The app does not schedule notifications.

## Recovery

Before applying the migration to any shared database, take the normal Supabase schema backup. Before considering any rollback after users have added records, export all Step 10 table rows and private bucket objects for every owner. Prefer a forward repair migration. Dropping these tables or the `cboard-vision` bucket would destroy users' plans/images and is not a safe routine rollback.
