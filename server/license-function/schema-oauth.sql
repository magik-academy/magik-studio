-- Sign in with Whop sessions (license function) and purchase log (whop-webhook function).
-- Service-role only: RLS on, no policies, grants revoked from anon/authenticated.

create table public.license_oauth_sessions (
  id text primary key,
  poll_secret_hash text not null,
  state text not null unique,
  code_verifier text not null,
  machine_id text not null,
  return_port integer,
  status text not null default 'pending',
  whop_user_id text,
  membership_id text,
  license_key text,
  error text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index license_oauth_sessions_expires_idx on public.license_oauth_sessions (expires_at);

create table public.whop_purchases (
  payment_id text primary key,
  event_type text not null,
  membership_id text,
  user_id text,
  email text,
  product_id text,
  plan_id text,
  amount numeric,
  currency text,
  status text,
  metadata jsonb not null default '{}'::jsonb,
  verified_by text not null,
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.license_oauth_sessions enable row level security;
alter table public.whop_purchases enable row level security;
revoke all on table public.license_oauth_sessions from public, anon, authenticated;
revoke all on table public.whop_purchases from public, anon, authenticated;
grant all on table public.license_oauth_sessions to service_role, postgres;
grant all on table public.whop_purchases to service_role, postgres;
