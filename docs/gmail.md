# Gmail integration

## What it does

Gmail is an optional, separately connected integration. The Inbox and optional Today dashboard widget request a bounded list of up to 12 messages from the last 30 days, excluding spam, trash, promotions, social and forum categories. CBoard reads message headers and a preview of at most 400 characters. It does not fetch message bodies, send mail, change read state, label, archive, or delete messages. The mailbox content is not stored in CBoard's database; only an encrypted refresh token, Gmail account email, and OAuth connection metadata are stored server-side.

CBoard applies transparent subject/preview rules for possible bills, appointments/bookings, and follow-ups. These are suggestions, not confirmed obligations. Dismissing a suggestion only hides it in the current Inbox view. A user can explicitly turn a selected message into a CBoard task; the task has an editable title and description and includes a link back to Gmail. The original email is unchanged.

## Google OAuth setup

1. Enable the Gmail API in the Google Cloud project.
2. Configure the OAuth consent screen and add test users while developing.
3. Create a separate OAuth client of type **Web application**. Add this exact authorized redirect URI: `https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/gmail/callback` (use the local Supabase Functions callback for local testing).
4. Add these secrets to the Supabase Edge Function environment. Do not use browser/Vite environment variables for them:
   - `GMAIL_CLIENT_ID`
   - `GMAIL_CLIENT_SECRET`
   - `GMAIL_REDIRECT_URI`
   - `GMAIL_APP_RETURN_URL` (the CBoard Account Settings URL, for example `https://<site>/cboard/account`)
   - `GMAIL_APP_ORIGINS` (comma-separated exact origins, such as `https://<site>,http://localhost:5173`; no paths or wildcard)
   - `GMAIL_TOKEN_ENCRYPTION_KEY` (base64 encoding of exactly 32 random bytes)
5. The function also needs the normal server-side Supabase values: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Never expose the service-role key.
6. Apply `supabase/migrations/202611240001_gmail_integration.sql` before deploying the `gmail` Edge Function. The function verifies the caller's Supabase session itself; do not disable that check. Configure the redirect URI to match `GMAIL_REDIRECT_URI` byte for byte.

Generate an encryption key with a secure random generator, for example `openssl rand -base64 32`. Store it in a protected secret manager and keep a protected recovery copy. Losing the key makes saved refresh tokens unreadable, requiring users to reconnect. Replacing it without re-encrypting stored tokens also breaks existing connections.

## Local development and testing

Use a Google OAuth test project and test account. Add the local origin to `GMAIL_APP_ORIGINS`, the local callback URL to the Google OAuth client's authorized redirect URIs, and the local Account Settings return URL to `GMAIL_APP_RETURN_URL`. Start the local Supabase stack and Vite app, sign in, then open **Account Settings → Gmail → Connect Gmail**. Verify the account address, open `/inbox`, and create a task only from an email you choose. Disconnect from Account Settings and verify the Inbox/widget clears.

The app requests only `https://www.googleapis.com/auth/gmail.readonly`. This is a **restricted** Google OAuth scope. Google's production guidance says server-side storage or transmission of restricted-scope data can require a third-party security assessment; OAuth consent-screen verification may also be required. Google documents exceptions for personal use and development/testing, but those should not be treated as a general public-production exemption. Check the current Google verification requirements for the app's audience before release. An external OAuth app left in Testing may issue refresh tokens that expire after seven days.

## Data and recovery

The additive migration creates `gmail_connections` and `gmail_oauth_states`, with RLS enabled and no browser-role grants or policies. Only the Edge Function's service role can access them, and every query filters by the user ID derived from a verified Supabase session (OAuth callback state is single-use and bound to that user). Gmail message content is fetched on demand and held only in the browser's short-lived, user-keyed in-memory cache. Signing out or switching accounts clears the cache; disconnect removes the Gmail connection, pending Gmail OAuth state, and in-memory Gmail cache from CBoard. It deliberately does not call Google's token revocation endpoint: Google documents that revocation removes all scopes granted to a Cloud project and can invalidate tokens for all clients in that project, which could disconnect Calendar too. To revoke Google's grant, remove CBoard under Google Account security settings; this can affect other CBoard Google integrations that share the same Cloud project.

Do not apply the migration, set production secrets, or deploy without explicit production approval. A schema rollback can drop the two Gmail tables after the function is undeployed and users have disconnected; that removes connection metadata and OAuth state, so back up only if an approved recovery need exists. Token rotation requires a planned server-side re-encryption step before replacing the current key.
