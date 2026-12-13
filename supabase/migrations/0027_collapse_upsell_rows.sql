-- ============================================================================
-- 0027_collapse_upsell_rows.sql
--
-- Apply AFTER the key-based charge/webhook/access deploy (step 4) is live.
-- Do not apply before step 4: upsell lookup by *Upsell name would break.
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
--
-- Section A is step 7 (names + Fire App Pro Stripe ids). Unique
-- stripe_product_id is NOT restored there.
-- Section B is step 8 (remap, delete September shells only, key NOT NULL,
-- unique stripe_product_id). You may apply this whole file after step 4.
-- ============================================================================

alter table public.products
  alter column key set not null;

drop index if exists public.products_stripe_product_id_idx;

alter table public.products
  drop constraint if exists products_stripe_product_id_key;

alter table public.products
  add constraint products_stripe_product_id_key unique (stripe_product_id);
