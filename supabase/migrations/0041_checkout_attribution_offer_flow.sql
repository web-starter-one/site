-- ============================================================================
-- 0041_checkout_attribution_offer_flow.sql
--
-- Stamps the offer flow key (e.g. flow_1, flow_2) on checkout_attribution
-- at session creation, and backfills every existing row to 'flow_1'.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.checkout_attribution
  add column if not exists offer_flow text;

comment on column public.checkout_attribution.offer_flow is
  'Offer flow configuration active for this checkout (e.g. flow_1, flow_2).';

update public.checkout_attribution
  set offer_flow = 'flow_1'
  where offer_flow is null;
