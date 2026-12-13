-- ============================================================================
-- 0006_add_product_image_url.sql
--
-- Adds a nullable image_url column to public.products so the checkout
-- order summary (and anywhere else that lists a product) can show a real
-- product photo instead of a placeholder, once one exists in Stripe.
--
-- Nullable and with no default: most products won't have a Stripe image
-- set today, and callers must already treat a missing image as "show a
-- placeholder" rather than assume one exists.
--
-- Populated by scripts/sync-stripe-products.mjs, which now also pulls
-- product.images[0] from Stripe (see that script for details).
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001
-- through 0005 have already been run.
-- ============================================================================

alter table public.products
  add column if not exists image_url text;

comment on column public.products.image_url is
  'First image from the matching Stripe product (product.images[0]), '
  'kept in sync by scripts/sync-stripe-products.mjs. Null when Stripe '
  'has no image for this product — callers must handle that case with '
  'a placeholder, never a fabricated URL.';
