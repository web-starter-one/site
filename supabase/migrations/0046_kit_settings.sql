-- KIT-002: values the site keeps for itself. Service role only.
create table if not exists public.kit_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.kit_settings enable row level security;

revoke all on public.kit_settings from anon, authenticated;
grant select, insert, update, delete on public.kit_settings to service_role;
