-- ============================================================================
-- 0004_purchases_multi_item_support.sql
--
-- What this fixes: our checkout combines a front-end product and an
-- optional order-bump product into a single Stripe charge (one
-- PaymentIntent), and the checkout code records one row per purchased
-- product in public.purchases — meaning a bumped order needs two rows
-- that both reference the same PaymentIntent id.
--
-- The original unique constraint on purchases.stripe_payment_intent_id
-- (from 0001_foundation.sql) only allowed ONE row per payment intent,
-- which would block inserting that second row.
--
-- The fix: replace that single-column unique constraint with a composite
-- one on (stripe_payment_intent_id, product_id). This still prevents the
-- real problem a unique constraint should guard against — the same
-- product being recorded twice for the same payment (e.g. if Stripe
-- retries our webhook delivery and it runs twice) — while allowing
-- multiple different products to legitimately share one payment intent.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001,
-- 0002, and 0003 have already been run.
-- ============================================================================

alter table public.purchases
  drop constraint if exists purchases_stripe_payment_intent_id_key;

alter table public.purchases
  add constraint purchases_payment_intent_product_key
  unique (stripe_payment_intent_id, product_id);
