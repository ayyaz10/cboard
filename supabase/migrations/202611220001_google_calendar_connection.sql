-- Google Calendar credentials are only read by the authenticated Edge Function.
-- Refresh tokens are application-encrypted before they reach this table. There
-- are deliberately no client-facing policies for either table.
create table if not exists public.google_calendar_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_identifier text not null,
  refresh_token_ciphertext text not null,
  selected_calendar_ids jsonb not null default '[]'::jsonb
    check (jsonb_typeof(selected_calendar_ids) = 'array' and jsonb_array_length(selected_calendar_ids) <= 5),
  reauthorization_required boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(account_identifier) <= 320),
  check (length(refresh_token_ciphertext) <= 4096)
);

create table if not exists public.google_calendar_oauth_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state_hash text not null unique check (state_hash ~ '^[A-Za-z0-9_-]{40,128}$'),
  code_verifier text not null check (length(code_verifier) between 43 and 128),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.google_calendar_connections enable row level security;
alter table public.google_calendar_oauth_states enable row level security;

revoke all on table public.google_calendar_connections from public, anon, authenticated;
revoke all on table public.google_calendar_oauth_states from public, anon, authenticated;
grant all on table public.google_calendar_connections to service_role;
grant all on table public.google_calendar_oauth_states to service_role;
