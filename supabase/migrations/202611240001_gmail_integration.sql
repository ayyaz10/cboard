-- Gmail refresh tokens are encrypted before insert. Neither credentials nor
-- OAuth state are available to browser roles; Gmail messages are not stored.
create table if not exists public.gmail_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_email text not null check (length(account_email) between 3 and 320),
  refresh_token_ciphertext text not null check (length(refresh_token_ciphertext) <= 4096),
  reauthorization_required boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gmail_oauth_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state_hash text not null unique check (state_hash ~ '^[A-Za-z0-9_-]{40,128}$'),
  code_verifier text not null check (length(code_verifier) between 43 and 128),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.gmail_connections enable row level security;
alter table public.gmail_oauth_states enable row level security;
revoke all on table public.gmail_connections from public, anon, authenticated;
revoke all on table public.gmail_oauth_states from public, anon, authenticated;
grant all on table public.gmail_connections to service_role;
grant all on table public.gmail_oauth_states to service_role;
