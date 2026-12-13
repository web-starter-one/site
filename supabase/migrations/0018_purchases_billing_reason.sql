-- ============================================================================
-- 0018_purchases_billing_reason.sql
--
-- Adds a nullable billing_reason on public.purchases so the Account page
-- Billing history can label each charge (trial start, renewal, prorated
-- upgrade, etc.) without guessing from amount. Populated by:
--   - fire-app-trial route → "trial_start"
--   - invoice.paid webhook → Stripe Invoice.billing_reason
-- One-time checkout / upsell rows leave it null (product name alone).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.purchases
  add column if not exists billing_reason text;

comment on column public.purchases.billing_reason is
  'Charge kind for Billing history labels. Stripe invoice.billing_reason '
  '(subscription_cycle, subscription_update, …) or "trial_start" for the '
  'Fire App $0 trial row. Null for one-time purchases / older rows.';
