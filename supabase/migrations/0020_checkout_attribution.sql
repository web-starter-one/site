-- ============================================================================
-- 0020_checkout_attribution.sql
--
-- Snapshot of Meta + UTM attribution captured when a Stripe Checkout
-- Session is created. One row per session — used later by the Meta
-- Conversions API so Purchase (and related) events can send fbp/fbc/
-- fbclid/UTMs without depending on browser cookies at webhook time.
--
-- Service-role only (same posture as public.events / knowledge_base):
-- written from the checkout session Route Handler; never from the browser.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table public.checkout_attribution (
  id uuid primary key default gen_random_uuid(),

  customer_id uuid not null references public.customers (id) on delete cascade,
  stripe_checkout_session_id text not null,

  -- Meta browser / click cookies (nullable when pixel blocked or no ad click)
  fbp text,
  fbc text,
  -- Raw fbclid when recoverable (from Meta's _fbc cookie); null otherwise
  fbclid text,

  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,

  created_at timestamptz not null default now(),

  constraint checkout_attribution_session_key
    unique (stripe_checkout_session_id)
);

comment on table public.checkout_attribution is
  'Per-checkout Meta + UTM attribution snapshot for Conversions API. '
  'Written at session create (service-role); one row per Stripe session.';

comment on column public.checkout_attribution.fbp is
  'Meta _fbp cookie value at checkout session create, or null.';
comment on column public.checkout_attribution.fbc is
  'Meta _fbc cookie value at checkout session create, or null.';
comment on column public.checkout_attribution.fbclid is
  'Facebook click id when present (parsed from _fbc), or null.';

create index checkout_attribution_customer_id_idx
  on public.checkout_attribution (customer_id);

alter table public.checkout_attribution enable row level security;

-- No authenticated/anon policies — service role bypasses RLS.
grant select, insert, update, delete on public.checkout_attribution
  to service_role;
