-- ============================================================================
-- 0028_fire_billing_period.sql
--
-- Scorecard teaser slots (and any future Pro monthly cap) must follow the
-- Stripe billing cycle, not the UTC calendar month.
--
-- current_period_end on this table stays the ACCESS end (cancel_at, or
-- the item period end). That is not always the billing-cycle end.
--
-- current_period_start / billing_period_end are the Stripe subscription
-- item's current_period_start / current_period_end.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- Existing rows fill on the next subscription webhook or the next pour
-- page load (the app retrieves Stripe and upserts).
-- ============================================================================

alter table public.fire_subscriptions
  add column if not exists current_period_start timestamptz;

alter table public.fire_subscriptions
  add column if not exists billing_period_end timestamptz;

comment on column public.fire_subscriptions.current_period_start is
  'Stripe subscription item current_period_start (billing cycle start, including trial).';

comment on column public.fire_subscriptions.billing_period_end is
  'Stripe subscription item current_period_end (billing cycle end). Not cancel_at.';
