-- ============================================================================
-- 0026_products_key_and_prices.sql
--
-- Additive identity structure: stable products.key plus product_prices
-- (Cappuccino / Playbook standard $47 and upsell $37). Name-keyed code
-- keeps running. No deletes, no name renames, no unique restore on
-- stripe_product_id (that is 0027, after Fire App Pro has its own prod_).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- Do not apply this before 0025_ai_usage.sql.
-- ============================================================================

alter table public.products
  add column if not exists key text;

comment on column public.products.key is
  'Stable product identity for code lookups. Display name may change; key must not.';

create unique index if not exists products_key_key
  on public.products (key)
  where key is not null;

create table if not exists public.product_prices (
  id uuid primary key default gen_random_uuid(),

  product_id uuid not null
    references public.products (id) on delete restrict,

  variant text not null
    check (variant in ('standard', 'upsell')),

  stripe_price_id text not null,
  amount integer not null check (amount >= 0),
  currency text not null default 'usd'
    check (currency = lower(currency) and char_length(currency) = 3),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (stripe_price_id),
  unique (product_id, variant)
);

comment on table public.product_prices is
  'Stripe prices attached to a product. Cappuccino Method and Coffee '
  'Playbook each have standard ($47) and upsell ($37). Service-role only.';

drop trigger if exists set_updated_at on public.product_prices;
create trigger set_updated_at
  before update on public.product_prices
  for each row
  execute function public.set_updated_at();

alter table public.product_prices enable row level security;

grant select, insert, update, delete on public.product_prices to service_role;
