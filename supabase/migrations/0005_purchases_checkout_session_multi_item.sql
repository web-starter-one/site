-- ============================================================================
-- 0005_purchases_checkout_session_multi_item.sql
--
-- What this fixes: the checkout was reworked to use Stripe's embedded
-- Checkout Sessions instead of a hand-built PaymentIntent flow. The
-- webhook now records purchases keyed on stripe_checkout_session_id
-- (retrieving every line item on the session — the front-end product,
-- plus any Stripe-native cross-sell/bump the customer added). That means
-- a single session can produce more than one purchases row, all sharing
-- the same stripe_checkout_session_id.
--
-- The original unique constraint on purchases.stripe_checkout_session_id
-- (from 0001_foundation.sql) only allowed ONE row per session, which
-- would block inserting a second row for a cross-sold product. This
-- mirrors the exact same fix 0004 already made for
-- stripe_payment_intent_id, applied to stripe_checkout_session_id.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001
-- through 0004 have already been run.
-- ============================================================================

alter table public.purchases
  drop constraint if exists purchases_stripe_checkout_session_id_key;

alter table public.purchases
  add constraint purchases_checkout_session_product_key
  unique (stripe_checkout_session_id, product_id);
