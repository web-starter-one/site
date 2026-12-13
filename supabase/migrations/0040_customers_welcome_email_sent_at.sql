-- ============================================================================
-- 0040_customers_welcome_email_sent_at.sql
--
-- First completed-order welcome email: one send per customer, guarded by
-- this timestamp so retries and later orders never send a second one.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.customers
  add column if not exists welcome_email_sent_at timestamptz;

comment on column public.customers.welcome_email_sent_at is
  'When the first-order welcome email was claimed/sent. Null until then. '
  'Guards a single send per customer.';
