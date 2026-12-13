-- ============================================================================
-- 0023_ad_cost_capture.sql
--
-- Meta ad-cost foundation:
--   1. campaign_id / adset_id / ad_id on public.events and
--      public.checkout_attribution (click-path capture, nullable).
--   2. public.ad_accounts — display names for Meta ad accounts
--      (service-role only; names set later by Rob).
--   3. public.ad_spend — one row per ad per day from the Marketing API
--      Insights pull (service-role only). Unique on (date, ad_id).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Click-path Meta IDs on events + checkout_attribution
-- ----------------------------------------------------------------------------

alter table public.events
  add column if not exists campaign_id text,
  add column if not exists adset_id text,
  add column if not exists ad_id text;

comment on column public.events.campaign_id is
  'Meta campaign_id from the landing URL, stamped from the first-party '
  'attribution cookie. Null when the click had no campaign_id.';
comment on column public.events.adset_id is
  'Meta adset_id from the landing URL, stamped from the first-party '
  'attribution cookie. Null when the click had no adset_id.';
comment on column public.events.ad_id is
  'Meta ad_id from the landing URL, stamped from the first-party '
  'attribution cookie. Null when the click had no ad_id.';

create index if not exists events_campaign_id_idx on public.events (campaign_id)
  where campaign_id is not null;
create index if not exists events_adset_id_idx on public.events (adset_id)
  where adset_id is not null;
create index if not exists events_ad_id_idx on public.events (ad_id)
  where ad_id is not null;

alter table public.checkout_attribution
  add column if not exists campaign_id text,
  add column if not exists adset_id text,
  add column if not exists ad_id text;

comment on column public.checkout_attribution.campaign_id is
  'Meta campaign_id snapshot at checkout session create, or null.';
comment on column public.checkout_attribution.adset_id is
  'Meta adset_id snapshot at checkout session create, or null.';
comment on column public.checkout_attribution.ad_id is
  'Meta ad_id snapshot at checkout session create, or null.';

-- ----------------------------------------------------------------------------
-- 2. Ad accounts (display names set later — never show raw IDs in UI)
-- ----------------------------------------------------------------------------

create table public.ad_accounts (
  account_id text primary key,
  display_name text,
  created_at timestamptz not null default now()
);

comment on table public.ad_accounts is
  'Meta ad accounts we pull spend for. account_id is the act_… id; '
  'display_name is set by Rob later. Service-role only.';

alter table public.ad_accounts enable row level security;

grant select, insert, update, delete on public.ad_accounts to service_role;

-- ----------------------------------------------------------------------------
-- 3. Daily ad spend (Insights pull — one row per ad per day)
-- ----------------------------------------------------------------------------

create table public.ad_spend (
  id uuid primary key default gen_random_uuid(),

  date date not null,
  ad_account_id text not null,
  campaign_id text not null,
  campaign_name text,
  adset_id text not null,
  adset_name text,
  ad_id text not null,
  ad_name text,
  spend numeric not null default 0,
  impressions integer not null default 0,
  clicks integer not null default 0,
  effective_status text,
  updated_at timestamptz not null default now(),

  constraint ad_spend_date_ad_id_key unique (date, ad_id)
);

comment on table public.ad_spend is
  'One row per Meta ad per day from Marketing API Insights. IDs are the '
  'join keys; names are display-only. Upserted by the hourly spend-pull '
  'cron. Service-role only.';

create index ad_spend_date_idx on public.ad_spend (date desc);
create index ad_spend_ad_account_id_idx on public.ad_spend (ad_account_id);
create index ad_spend_campaign_id_idx on public.ad_spend (campaign_id);
create index ad_spend_adset_id_idx on public.ad_spend (adset_id);

create trigger set_updated_at
  before update on public.ad_spend
  for each row
  execute function public.set_updated_at();

alter table public.ad_spend enable row level security;

grant select, insert, update, delete on public.ad_spend to service_role;
