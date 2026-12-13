-- ============================================================================
-- 0022_split_tests.sql
--
-- Split-testing foundation: test definitions, first-exposure assignment
-- rows (visitor denominators), and a per-checkout snapshot of enabled
-- arms so orders join back to variants permanently.
--
-- Service-role only (same posture as public.checkout_attribution /
-- public.events): written from Route Handlers / server components via
-- the admin client; never from the browser.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table public.split_tests (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  name text not null,
  description text,
  status text not null default 'disabled'
    check (status in ('disabled', 'enabled')),
  -- Array of { "key": string, "label": string }
  arms jsonb not null,
  created_at timestamptz not null default now(),

  constraint split_tests_key_unique unique (key)
);

comment on table public.split_tests is
  'Split-test definitions. status=disabled → everyone gets the first arm '
  'and no assignments are recorded. Managed from /admin/split-tests.';

comment on column public.split_tests.key is
  'Stable slug used in code (e.g. bump-order).';
comment on column public.split_tests.arms is
  'JSON array of {key, label}. Arm order matters: index 0 is the '
  'control / disabled-default.';
comment on column public.split_tests.status is
  'disabled (default) or enabled.';

create table public.split_test_assignments (
  test_key text not null references public.split_tests (key) on delete cascade,
  visitor_id text not null,
  arm_key text not null,
  assigned_at timestamptz not null default now(),

  constraint split_test_assignments_pkey primary key (test_key, visitor_id)
);

comment on table public.split_test_assignments is
  'First exposure of a visitor to an enabled split test. Unique on '
  '(test_key, visitor_id) so re-renders are idempotent. Denominator '
  'for arm reporting.';

comment on column public.split_test_assignments.visitor_id is
  'First-party cc_vid cookie value at assignment time.';

create index split_test_assignments_test_arm_idx
  on public.split_test_assignments (test_key, arm_key);

alter table public.checkout_attribution
  add column split_test_arms jsonb;

comment on column public.checkout_attribution.split_test_arms is
  'Snapshot of {test_key: arm_key} for every enabled split test at '
  'checkout-session creation. Null when none were enabled or the '
  'snapshot failed.';

alter table public.split_tests enable row level security;
alter table public.split_test_assignments enable row level security;

-- No authenticated/anon policies — service role bypasses RLS.
grant select, insert, update, delete on public.split_tests
  to service_role;
grant select, insert, update, delete on public.split_test_assignments
  to service_role;

-- Seed: checkout bump order (disabled until toggled on in admin).
insert into public.split_tests (key, name, description, status, arms)
values (
  'bump-order',
  'Checkout bump order',
  'Which checkout special-offer bump is revealed first.',
  'disabled',
  '[
    {"key":"fire-first","label":"Fire App trial first"},
    {"key":"shortcut-first","label":"Latte Art Shortcut first"}
  ]'::jsonb
);
