-- ============================================================================
-- 0024_subscription_events.sql
--
-- Append-only ledger of Fire App subscription lifecycle events for
-- period-accurate admin figures (MRR change, churn split, trial → paid).
-- Written at webhook time; never updated. Service-role only.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table public.subscription_events (
  id bigint generated always as identity primary key,

  occurred_at timestamptz not null,
  stripe_event_id text not null unique,

  -- Stripe subscription id (same grain as fire_subscriptions.stripe_subscription_id).
  subscription_id text not null,

  -- Same member reference as fire_subscriptions.customer_id.
  customer_id uuid
    references public.customers (id) on delete set null,

  event_type text not null,
  mrr_delta numeric not null default 0,
  amount numeric null,
  price_id text null,
  details jsonb null,

  created_at timestamptz not null default now()
);

comment on table public.subscription_events is
  'Append-only Fire App subscription lifecycle ledger. One row per Stripe '
  'webhook event (idempotent on stripe_event_id). Service-role only.';

comment on column public.subscription_events.mrr_delta is
  'Signed monthly MRR movement in minor units (cents). Zero when the event '
  'does not change MRR (e.g. renewals, trial start, payment failed).';

comment on column public.subscription_events.amount is
  'Related charge amount in minor units (cents), when applicable.';

comment on column public.subscription_events.event_type is
  'trial_started | trial_converted | payment_succeeded | payment_failed | '
  'upgrade | downgrade | cancellation';

create index subscription_events_occurred_at_idx
  on public.subscription_events (occurred_at desc);

create index subscription_events_event_type_occurred_at_idx
  on public.subscription_events (event_type, occurred_at desc);

create index subscription_events_subscription_id_idx
  on public.subscription_events (subscription_id);

create index subscription_events_customer_id_idx
  on public.subscription_events (customer_id);

alter table public.subscription_events enable row level security;

-- No policies for authenticated/anon — service_role bypasses RLS.
grant select, insert, update, delete on public.subscription_events to service_role;
