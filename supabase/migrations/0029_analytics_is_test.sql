-- ============================================================================
-- 0029_analytics_is_test.sql
--
-- Flag test traffic so admin Live reporting can exclude it by default
-- instead of deleting it. Fake money rows are purged separately; this
-- migration only adds columns and backfills events (funnel history).
--
-- customers.is_test marks a dedicated fake-member login. Do not set it
-- on the owner admin account (is_admin stays true, is_test stays false).
-- Row-level is_test on events / purchases / etc. is set at insert by
-- the app when the session is admin or is_test, or a test cookie is set.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

alter table public.customers
  add column if not exists is_test boolean not null default false;

comment on column public.customers.is_test is
  'True for a dedicated non-admin test member. Set by hand. Never true '
  'on the owner admin row — that account uses is_admin; their analytics '
  'rows are flagged at insert instead.';

alter table public.events
  add column if not exists is_test boolean not null default false;

alter table public.purchases
  add column if not exists is_test boolean not null default false;

alter table public.checkout_attribution
  add column if not exists is_test boolean not null default false;

alter table public.subscription_events
  add column if not exists is_test boolean not null default false;

alter table public.fire_subscriptions
  add column if not exists is_test boolean not null default false;

alter table public.ai_usage
  add column if not exists is_test boolean not null default false;

comment on column public.events.is_test is
  'True when the row is test analytics (admin session, is_test member, or test cookie). Live admin reports exclude these by default.';

comment on column public.purchases.is_test is
  'True when the purchase is test money. Live admin revenue excludes these by default.';

comment on column public.checkout_attribution.is_test is
  'True when the checkout session was created in a test analytics context.';

comment on column public.subscription_events.is_test is
  'True when the Stripe subscription lifecycle event is test.';

comment on column public.fire_subscriptions.is_test is
  'True when the Fire subscription belongs to a test/admin buyer.';

comment on column public.ai_usage.is_test is
  'True only when customers.is_test is true for this row. Admin (is_admin) '
  'scorecard usage is real judging cost and stays false.';

-- Existing events are all pre-launch test traffic. Money tables are
-- deleted in a separate purge and are not backfilled here.
update public.events
  set is_test = true
  where is_test = false;
