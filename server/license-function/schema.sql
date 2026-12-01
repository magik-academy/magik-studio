-- Magik Studio license bindings, activation logs, and rate limits.
-- Service-role only: RLS is on, no policies, grants revoked from anon/authenticated.

create table public.license_bindings (
  membership_id text primary key,
  license_key_hash text not null unique,
  machine_id text,
  machine_label text,
  activated_at timestamptz,
  updates_until timestamptz not null,
  purchased_at timestamptz not null,
  last_seen_at timestamptz,
  studio_version text,
  os text,
  whop_hwid_synced boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.license_activation_logs (
  id bigint generated always as identity primary key,
  membership_id text not null,
  machine_id text not null,
  studio_version text,
  os text,
  action text not null,
  created_at timestamptz not null default now()
);

create index license_activation_logs_membership_created_idx
  on public.license_activation_logs (membership_id, created_at desc);

create table public.license_rate_limits (
  id bigint generated always as identity primary key,
  limit_key text not null,
  created_at timestamptz not null default now()
);

create index license_rate_limits_key_created_idx
  on public.license_rate_limits (limit_key, created_at desc);

alter table public.license_bindings enable row level security;
alter table public.license_activation_logs enable row level security;
alter table public.license_rate_limits enable row level security;

revoke all on table public.license_bindings from public, anon, authenticated;
revoke all on table public.license_activation_logs from public, anon, authenticated;
revoke all on table public.license_rate_limits from public, anon, authenticated;

grant all on table public.license_bindings to service_role, postgres;
grant all on table public.license_activation_logs to service_role, postgres;
grant all on table public.license_rate_limits to service_role, postgres;
grant usage, select on sequence public.license_activation_logs_id_seq to service_role, postgres;
grant usage, select on sequence public.license_rate_limits_id_seq to service_role, postgres;

-- Private pack bucket. Free-plan global upload limit is 50 MB; do not set a higher per-bucket cap.
insert into storage.buckets (id, name, public, file_size_limit)
values ('magik-packs', 'magik-packs', false, 52428800)
on conflict (id) do nothing;
