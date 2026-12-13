-- ============================================================================
-- 0013_fire_subscriptions.sql
--
-- Tracks the app's Stripe subscription lifecycle separately
-- from public.purchases (which remains the permanent sale/renewal ledger).
-- One row per Stripe subscription — status, period end, and cancel-at-
-- period-end sync from webhooks; the trial-create route writes the first
-- row when the subscription is created.
--
-- Authenticated members can SELECT their own row (account page status);
-- all writes stay service-role-only (webhooks / server routes).
-- ============================================================================

create table public.fire_subscriptions (
  id uuid primary key default gen_random_uuid(),

  customer_id uuid not null
    references public.customers (id) on delete cascade,

  product_id uuid not null
    references public.products (id) on delete restrict,

  stripe_subscription_id text not null unique,

  -- Stripe Subscription.status values we care about, plus room for the
  -- rest Stripe may send (incomplete, unpaid, paused, etc.).
  status text not null
    check (status in (
      'trialing',
      'active',
      'past_due',
      'canceled',
      'unpaid',
      'incomplete',
      'incomplete_expired',
      'paused'
    )),

  current_period_end timestamptz,

  cancel_at_period_end boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.fire_subscriptions is
  'One row per app Stripe subscription. Synced from Stripe '
  'create + webhooks; purchases rows still record each charge/renewal.';

create index fire_subscriptions_customer_id_idx
  on public.fire_subscriptions (customer_id);

create trigger set_updated_at
  before update on public.fire_subscriptions
  for each row
  execute function public.set_updated_at();

alter table public.fire_subscriptions enable row level security;

create policy "Customers can read their own fire subscription"
  on public.fire_subscriptions
  for select
  to authenticated
  using (customer_id = auth.uid());

-- 0003 already set default privileges for service_role on new tables, but
-- grant explicitly too so this migration is self-contained if defaults
-- ever diverge.
grant select, insert, update, delete on public.fire_subscriptions to service_role;
grant select on public.fire_subscriptions to authenticated;
