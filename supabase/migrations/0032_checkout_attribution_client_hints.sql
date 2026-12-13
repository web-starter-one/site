-- ============================================================================
-- 0032_checkout_attribution_client_hints.sql
--
-- Stores the buyer's client IP and user agent at Checkout Session create
-- so Conversions API can send them on paths that no longer have the
-- browser request (abandoned-session Purchase sweep, invoice.paid
-- SubscriptionPayment). Never the server's own IP.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.checkout_attribution
  add column if not exists client_ip text,
  add column if not exists client_user_agent text;

comment on column public.checkout_attribution.client_ip is
  'Buyer client IP at checkout session create (x-forwarded-for / x-real-ip). '
  'Used for Meta CAPI user_data.client_ip_address when no live request exists.';

comment on column public.checkout_attribution.client_user_agent is
  'Buyer User-Agent at checkout session create. '
  'Used for Meta CAPI user_data.client_user_agent when no live request exists.';
