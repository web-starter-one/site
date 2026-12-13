-- ============================================================================
-- 0001_foundation.sql
--
-- Foundation schema for the sales funnel and membership
-- product. This single file creates every table needed to launch:
--   1. membership_levels  — the membership tiers (Free, Fire App, ...)
--   2. customers          — one row per person who has an account
--   3. products           — a local copy of what we sell in Stripe
--   4. purchases           — a record of every completed payment
--   5. events             — the raw funnel/analytics event stream
--
-- Plain-English rules baked into this file:
--   - Every table uses a UUID as its primary key.
--   - Every table has Row Level Security (RLS) turned on. Only two narrow
--     "read your own data" rules exist (for customers and purchases).
--     Everything else — all writes, and all other reads — happens from
--     trusted server code using the Supabase *service role* key, which
--     is allowed to ignore RLS entirely. Regular logged-in users and
--     anonymous visitors get no direct database access beyond those two
--     rules.
--   - Run this whole file once, top to bottom, in the Supabase SQL editor.
--     It is safe to re-run in the sense that it uses "if not exists" /
--     "or replace" wherever practical, but it is intended as a one-time
--     foundation migration.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- Safety net: make sure gen_random_uuid() is available.
-- Modern Postgres (13+) — which is what Supabase runs — has this built in,
-- but enabling the extension explicitly costs nothing and protects us if
-- that ever isn't true.
-- ----------------------------------------------------------------------------
create extension if not exists "pgcrypto";


-- ----------------------------------------------------------------------------
-- Shared helper: a small trigger function that stamps "updated_at" with the
-- current time every time a row is changed. Any table that has an
-- "updated_at" column attaches this trigger so nobody has to remember to
-- set it manually in application code.
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;


-- ============================================================================
-- 1. MEMBERSHIP_LEVELS
--
-- What this is for: the list of membership tiers a customer can be on
-- (e.g. "Free", "Fire App"). Built as its own table from day one so we can
-- add more tiers later without changing any code — just insert a new row.
-- ============================================================================
create table public.membership_levels (
  id uuid primary key default gen_random_uuid(),

  -- Display name of the tier, e.g. "Free" or "Fire App". Must be unique.
  name text not null unique,

  -- How many AI credits a member on this tier gets per month.
  -- Placeholder numbers — change any time by editing the seed rows below
  -- or updating the row directly in the database.
  monthly_ai_credits integer not null default 0
    check (monthly_ai_credits >= 0),

  -- Whether this tier can currently be assigned to new customers.
  -- Lets us retire a tier without deleting its history.
  is_active boolean not null default true,

  -- Controls the display order of tiers on pricing/admin screens
  -- (lower numbers first).
  sort_order integer not null default 0
);

comment on table public.membership_levels is
  'The membership tiers available on the site (Free, Fire App, ...). '
  'Multi-tier from day one — add new tiers by inserting rows, no code change needed.';

-- Seed the two tiers we need at launch. Fixed, human-readable ids so other
-- migrations/seed scripts (and the default below) can reference them
-- reliably instead of looking them up by name every time.
insert into public.membership_levels (id, name, monthly_ai_credits, is_active, sort_order)
values
  ('00000000-0000-0000-0000-000000000001', 'Free',     0,   true, 0),
  ('00000000-0000-0000-0000-000000000002', 'Fire App', 100, true, 1);


-- ============================================================================
-- 2. CUSTOMERS
--
-- What this is for: one row per person who signs in. This is the app's
-- "profile" table — it extends Supabase's built-in auth.users table (which
-- Supabase manages for login/passwords) with the extra info our app needs:
-- what membership tier they're on, their Stripe customer id, etc.
-- ============================================================================
create table public.customers (
  -- Same id as the matching row in Supabase's own auth.users table.
  -- If the auth account is ever deleted, this profile row is deleted too.
  id uuid primary key references auth.users (id) on delete cascade,

  -- The person's email address (kept here too so app code doesn't have to
  -- go looking in the auth schema just to show an email on screen).
  email text not null unique,

  -- Optional display name shown in the UI.
  display_name text,

  -- The matching customer record over in Stripe. Null until their first
  -- checkout creates one.
  stripe_customer_id text unique,

  -- Which membership tier this customer is on. Defaults to "Free".
  -- Deleting a membership tier that still has customers on it is blocked
  -- (on delete restrict) — retire a tier with its "is_active" flag instead.
  membership_level_id uuid not null
    references public.membership_levels (id) on delete restrict
    default '00000000-0000-0000-0000-000000000001',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.customers is
  'One row per person with an account. Extends Supabase Auth (auth.users) '
  'with app-specific info: membership tier, Stripe customer id, display name.';

create trigger set_updated_at
  before update on public.customers
  for each row
  execute function public.set_updated_at();


-- ============================================================================
-- 3. PRODUCTS
--
-- What this is for: a local, fast-to-read copy of the products we sell in
-- Stripe (the front-end pricing/checkout pages read from here instead of
-- calling the Stripe API on every page load). Kept in sync with Stripe by
-- server code whenever a product changes.
-- ============================================================================
create table public.products (
  id uuid primary key default gen_random_uuid(),

  -- The matching product over in Stripe. Unique — one local row per
  -- Stripe product.
  stripe_product_id text not null unique,

  -- The Stripe price id that should be used by default when buying this
  -- product (Stripe products can technically have several prices; this is
  -- the one our checkout uses).
  stripe_default_price_id text not null unique,

  name text not null,
  description text,

  -- Whether this is a single one-off purchase (like a $5.35 front-end
  -- offer) or a recurring subscription (like the Fire App membership).
  product_type text not null
    check (product_type in ('one_time', 'subscription')),

  -- Price stored the same way Stripe stores it: as an integer amount in
  -- the smallest unit of the currency (e.g. cents for USD). $5.35 = 535.
  price_amount integer not null check (price_amount >= 0),

  -- Three-letter lowercase ISO currency code, matching Stripe's own
  -- convention (e.g. "usd").
  currency text not null default 'usd'
    check (currency = lower(currency) and char_length(currency) = 3),

  -- Whether this product should currently be offered for sale. Turn off
  -- instead of deleting so purchase history always still makes sense.
  is_active boolean not null default true,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.products is
  'A local mirror of our Stripe products/prices, so pages can render '
  'pricing without calling the Stripe API. Kept in sync by server code.';

create trigger set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();


-- ============================================================================
-- 4. PURCHASES
--
-- What this is for: a permanent record of every completed (or attempted)
-- payment, tying a customer to the product they bought and the Stripe
-- objects involved, so we can always trace a payment back to what
-- happened in Stripe.
-- ============================================================================
create table public.purchases (
  id uuid primary key default gen_random_uuid(),

  -- Who bought it. Kept even if the customer's account is later deleted
  -- (set to null rather than deleting the purchase row), so financial
  -- history is never silently lost.
  customer_id uuid
    references public.customers (id) on delete set null,

  -- What they bought. Deleting a product that has purchase history is
  -- blocked — retire it with products.is_active instead.
  product_id uuid not null
    references public.products (id) on delete restrict,

  -- Stripe identifiers needed to trace this payment back to Stripe's own
  -- records. Both optional individually (depends on payment flow) but at
  -- least one should normally be present.
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,

  -- Amount actually charged, in the smallest currency unit (e.g. cents),
  -- and the currency it was charged in. Stored on the purchase itself
  -- (not just looked up from products) because prices can change over
  -- time and this row should reflect what was actually paid.
  amount integer not null check (amount >= 0),
  currency text not null default 'usd'
    check (currency = lower(currency) and char_length(currency) = 3),

  -- Where this payment currently stands. Extend this list later if more
  -- states are needed.
  status text not null default 'pending'
    check (status in ('pending', 'succeeded', 'failed', 'refunded')),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.purchases is
  'One row per completed (or attempted) purchase. Links a customer to the '
  'product they bought and the Stripe payment/session that paid for it.';

create trigger set_updated_at
  before update on public.purchases
  for each row
  execute function public.set_updated_at();


-- ============================================================================
-- 5. EVENTS
--
-- What this is for: the raw funnel/analytics event stream. Every step of
-- a visitor's journey gets logged here, starting from their very first
-- page view — long before they ever create an account. This is the table
-- funnel reports and marketing attribution (UTM tracking) are built on.
-- ============================================================================
create table public.events (
  id uuid primary key default gen_random_uuid(),

  -- What happened, e.g. "page_view", "checkout_started", "purchase_completed".
  event_name text not null,

  -- Which page the event happened on (when applicable — some events are
  -- server-side and have no page, so this is optional).
  page_path text,

  -- An anonymous id identifying "the same browser/visitor" across events,
  -- set before the person ever logs in. Stored as plain text (not a
  -- strict uuid type) so we're not tied to one specific id format on the
  -- front end.
  visitor_id text not null,

  -- If the visitor is a logged-in customer, their id — otherwise null
  -- (most visitors, especially early in the funnel, aren't logged in).
  -- Kept even if the customer's account is later deleted, so historical
  -- funnel/analytics data is never silently lost.
  customer_id uuid
    references public.customers (id) on delete set null,

  -- Standard UTM marketing-attribution fields, captured from the URL on
  -- the visitor's first touch.
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,

  -- The referring URL, if any.
  referrer text,

  -- Anything else worth recording about this specific event that doesn't
  -- deserve its own column (e.g. button text clicked, form field values,
  -- experiment variant). Defaults to an empty object rather than null so
  -- app code can always safely read from it.
  metadata jsonb not null default '{}'::jsonb,

  created_at timestamptz not null default now()
  -- No updated_at: events are an immutable log — they're written once
  -- and never edited.
);

comment on table public.events is
  'The funnel/analytics event stream, from a visitor''s very first page '
  'view through checkout and beyond. Captures UTM attribution and a '
  'flexible metadata blob per event.';

-- Indexes to keep time-series and funnel queries fast as this table grows.
create index events_created_at_idx on public.events (created_at desc);
create index events_event_name_idx on public.events (event_name);
create index events_visitor_id_idx on public.events (visitor_id);


-- ============================================================================
-- ROW LEVEL SECURITY
--
-- Turn RLS on for every table. Then add exactly two "read your own data"
-- rules — for customers and purchases — and nothing else. No table gets
-- public read/write access. All other access (reading membership_levels
-- or products for a pricing page, writing anything at all, running
-- reports on events, etc.) happens from server code using the Supabase
-- service role key, which bypasses RLS by design.
-- ============================================================================

alter table public.membership_levels enable row level security;
alter table public.customers          enable row level security;
alter table public.products           enable row level security;
alter table public.purchases          enable row level security;
alter table public.events             enable row level security;

-- A logged-in customer can read their own customer profile row.
create policy "Customers can read their own profile"
  on public.customers
  for select
  using (id = auth.uid());

-- A logged-in customer can read their own purchase history.
create policy "Customers can read their own purchases"
  on public.purchases
  for select
  using (customer_id = auth.uid());

-- membership_levels, products, and events intentionally get no policies
-- at all beyond RLS being enabled — with RLS on and zero policies, every
-- table above is fully locked down to anonymous and logged-in users alike.
-- ============================================================================
