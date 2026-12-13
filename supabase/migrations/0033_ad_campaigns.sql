-- ============================================================================
-- 0033_ad_campaigns.sql
--
-- Persistent Meta campaign-to-account lookup table.
-- Populated by the hourly spend cron directly from the Graph API campaigns list
-- so attribution resolves ad accounts regardless of whether ad spend has been
-- pulled for the campaign yet.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table public.ad_campaigns (
  campaign_id text primary key,
  ad_account_id text not null references public.ad_accounts (account_id) on delete cascade,
  campaign_name text,
  updated_at timestamptz not null default now()
);

comment on table public.ad_campaigns is
  'Persistent mapping from Meta campaign_id to ad_account_id, populated '
  'from Graph API campaigns list on each hourly cron run.';

create index if not exists ad_campaigns_ad_account_id_idx
  on public.ad_campaigns (ad_account_id);

alter table public.ad_campaigns enable row level security;
grant select on public.ad_campaigns to authenticated;
grant select, insert, update, delete on public.ad_campaigns to service_role;
