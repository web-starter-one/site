-- ============================================================================
-- 0031_ad_accounts_timezone_currency.sql
--
-- Adds timezone_name and currency on public.ad_accounts so the Meta
-- spend pull can store the ad account's Graph timezone and currency.
-- display_name is unchanged (Rob sets it by hand).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.ad_accounts
  add column if not exists timezone_name text,
  add column if not exists currency text;

comment on column public.ad_accounts.timezone_name is
  'IANA timezone from the Meta ad account object (e.g. America/New_York). '
  'Filled by the spend pull; null until a successful fetch.';

comment on column public.ad_accounts.currency is
  'ISO currency from the Meta ad account object (e.g. USD). '
  'Filled by the spend pull; null until a successful fetch.';
