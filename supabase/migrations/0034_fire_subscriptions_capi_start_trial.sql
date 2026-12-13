-- ============================================================================
-- 0034_fire_subscriptions_capi_start_trial.sql
--
-- Durable receipt for Meta Conversions API StartTrial:
-- Records when a standard StartTrial event was successfully accepted by Meta
-- (events_received >= 1) for a Fire App trial subscription.
--
-- Used for idempotency between the checkout trial route and the Stripe webhook:
-- whichever path succeeds first stamps this column, and subsequent attempts
-- skip the send.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.fire_subscriptions
  add column if not exists capi_start_trial_sent_at timestamptz;

comment on column public.fire_subscriptions.capi_start_trial_sent_at is
  'When the Meta CAPI StartTrial event was successfully confirmed received by Meta. Null means not yet sent.';
