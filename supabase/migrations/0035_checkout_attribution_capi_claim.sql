-- ============================================================================
-- 0035_checkout_attribution_capi_claim.sql
--
-- Separate the in-flight claim from the completion receipt for Meta CAPI Purchase:
-- capi_purchase_claimed_at records when an in-flight send attempt started.
-- capi_purchase_sent_at is ONLY written when Meta acknowledges receipt
-- (events_received >= 1).
--
-- If a serverless worker freezes or terminates while a send is in-flight,
-- the claim expires after CLAIM_EXPIRY_MS (5 minutes), allowing the sweep
-- to retry the purchase.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.checkout_attribution
  add column if not exists capi_purchase_claimed_at timestamptz;

comment on column public.checkout_attribution.capi_purchase_claimed_at is
  'When an in-flight send was claimed. Expires after a short window (5 min) if capi_purchase_sent_at is not confirmed.';

create index if not exists checkout_attribution_capi_claim_idx
  on public.checkout_attribution (capi_purchase_claimed_at)
  where capi_purchase_sent_at is null;
