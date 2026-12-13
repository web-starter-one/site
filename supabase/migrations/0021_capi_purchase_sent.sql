-- ============================================================================
-- 0021_capi_purchase_sent.sql
--
-- Idempotency for Meta Conversions API Purchase: at most one server-side
-- Purchase per checkout_attribution row (one per Stripe Checkout Session).
-- Whichever path wins (upsell-2 accept, thank-you, or abandoner sweep)
-- stamps these columns; the others become no-ops.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.checkout_attribution
  add column capi_purchase_sent_at timestamptz,
  add column capi_purchase_event_id text;

comment on column public.checkout_attribution.capi_purchase_sent_at is
  'When the Meta CAPI Purchase for this checkout session was sent. '
  'Null means not yet sent — used as the once-only claim flag.';

comment on column public.checkout_attribution.capi_purchase_event_id is
  'Deterministic Meta event_id used for the Purchase '
  '(purchase_<stripe_checkout_session_id>).';

create index checkout_attribution_capi_pending_idx
  on public.checkout_attribution (created_at)
  where capi_purchase_sent_at is null;
