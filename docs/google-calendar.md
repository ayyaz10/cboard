# Google Calendar integration

## Current behavior

Google events are read from the calendars selected in **Account settings → Google Calendar** and appear in Today, Tomorrow and Next 7 Days under the existing Today’s Agenda widget. All Tasks remains focused on CBoard tasks and reminders. Events remain external: CBoard does not copy them, edit them, complete them, or schedule duplicate alerts. Google Calendar remains responsible for event notifications. A manually created CBoard task that happens to describe the same appointment is not automatically matched or merged.

Timed events are returned as instants and shown in the device's local timezone. Google all-day dates use their calendar date; the API's exclusive end date is shown as the last included day. Recurring events are expanded into occurrences for the requested bounded range. Deleted events are excluded. Requests cover overlapping events using Google Calendar's `timeMin`/`timeMax` semantics. Only the selected calendars are queried, with a limit of five calendars and 500 events per calendar per request. A partial provider result is identified in the agenda. Calendar requests are independent from CBoard task/reminder loading and refresh on opening the board, changing a date view, returning to the app, or an explicit retry. There is no polling or background push.

## Security model

The browser sends the signed-in Supabase session to the `google-calendar` Edge Function. The function verifies the session with Supabase Auth and derives the owner ID from that verified user. OAuth uses a random, single-use state value and PKCE S256. The authorization code, refresh-token exchange, refresh calls, calendar reads and revocation all happen server-side. Only the two read-only Calendar scopes are requested: calendar list and event read.

The database stores the refresh token encrypted with AES-256-GCM using `GOOGLE_TOKEN_ENCRYPTION_KEY`. The encryption key, Google client secret and Supabase service-role key are Edge Function secrets. The connection and OAuth-state tables have RLS enabled, no client policies, and no grants for `anon` or `authenticated`; only `service_role` can access them. OAuth state is stored as a hash plus a server-side PKCE verifier and expires after five minutes. No event data or access tokens are persisted.

## Google Cloud setup

1. Create or choose a Google Cloud project, enable **Google Calendar API**, and configure the OAuth consent screen and test users.
2. Create an OAuth client with application type **Web application**. Register this exact callback URI: `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/google-calendar/callback`. Use the equivalent local Supabase Functions URL when testing locally.
3. Keep the Google client ID and secret on the server. The consent screen may require Google's app verification before general-user authorization; a test-user flow is not a substitute for production verification.
4. Generate a separate 32-byte encryption key, for example with `openssl rand -base64 32`. Keep a protected backup. Losing it makes stored refresh tokens unreadable and requires users to reconnect. Rotating it requires a deliberate server-side re-encryption operation; do not simply replace it.
5. Configure Edge Function secrets (never `VITE_` variables):

   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI` (the exact registered callback URL)
   - `GOOGLE_APP_RETURN_URL` (the exact frontend account URL, e.g. `https://<owner>.github.io/cboard/account`)
   - `GOOGLE_APP_ORIGINS` (comma-separated exact origins, e.g. `https://<owner>.github.io,http://localhost:5173`)
   - `GOOGLE_TOKEN_ENCRYPTION_KEY`

6. Apply `supabase/migrations/202611220001_google_calendar_connection.sql` to the intended environment, then deploy `google-calendar`. Production application and function deployment have not been run.

For an isolated local environment, start Supabase, apply local migrations, provide the secrets in an untracked local Edge Function environment file, then serve the function and Vite app. Configure the Google OAuth client with the local callback URL. Do not use production credentials for local tests. The automated tests mock Google and Supabase; they do not prove a real Google authorization.

## Release verification and recovery

Before production release, verify the migration on an isolated Supabase database, inspect table privileges and RLS, and run the Google Cloud test-user flow. Test connect, state replay rejection, OAuth cancellation, calendar selection, multiple calendars, event expansion, DST/timezone handling, token expiry/revocation, disconnect, and cross-account isolation. Then review the exact migration and function-secret names before requesting production approval. No production operation is authorized by this local implementation.

To recover from a frontend or Edge Function release issue, roll back the frontend/function deployment and leave the encrypted connection table intact; this preserves reconnectable credentials while the feature is disabled. A user disconnect removes the Calendar connection, pending Calendar OAuth state, and selected-calendar settings from CBoard. It does not call Google's token revocation endpoint: Google documents that revocation removes all scopes granted to a Cloud project and can invalidate tokens for all clients in that project, which could disconnect Gmail too. To revoke Google's grant, remove CBoard under Google Account security settings; this can affect other CBoard Google integrations that share the same Cloud project. Disconnect never deletes or modifies Google events or CBoard task/reminder records. If the encryption key is lost or rotated incorrectly, restore the protected key backup or ask users to reconnect. Dropping the connection table is not part of routine rollback.
