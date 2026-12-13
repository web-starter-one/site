-- ============================================================================
-- 0017_fire_pro_price.sql
--
-- Fire Pro is a second monthly price on the SAME Stripe product as
-- The app ($9 → $19). public.fire_subscriptions gains
-- stripe_price_id so tier can be resolved from the live subscription
-- item (and stay correct if the Dashboard or Billing Portal changes
-- the price). public.products.stripe_product_id uniqueness is dropped
-- so two local rows can share one Stripe product id (Fire App vs Fire
-- Pro prices).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.fire_subscriptions
  add column if not exists stripe_price_id text;

comment on column public.fire_subscriptions.stripe_price_id is
  'Stripe Price id of the subscription''s current item. Used to resolve '
  'Fire vs Fire Pro. Null treated as Fire (safe default).';

-- Two public.products rows (Fire App $9, Fire Pro $19) share one Stripe
-- product; only stripe_default_price_id stays unique.
alter table public.products
  drop constraint if exists products_stripe_product_id_key;

create index if not exists products_stripe_product_id_idx
  on public.products (stripe_product_id);
