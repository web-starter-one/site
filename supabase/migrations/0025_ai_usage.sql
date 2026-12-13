-- ============================================================================
-- 0025_ai_usage.sql
--
-- One row per provider HTTP call (Anthropic / Gemini), including failures
-- and calls that produce no scorecard. Token fields only — dollar cost is
-- report-time (tokens × rate), never stored at write time.
--
-- Member-facing paths must not depend on this table. Inserts are
-- best-effort from app code. Reporting UI is out of scope.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  customer_id uuid
    references public.customers (id) on delete set null,

  provider text not null
    check (provider in ('anthropic', 'gemini')),
  model text not null,

  purpose text not null
    check (purpose in (
      'scorecard_judge',
      'compare_judges',
      'support_chat',
      'embedding_query_knowledge',
      'embedding_query_memory',
      'embedding_index_memory',
      'embedding_index_knowledge'
    )),

  outcome text not null
    check (outcome in ('ok', 'error', 'honest_miss', 'parse_fail')),

  input_tokens integer,
  output_tokens integer,
  cache_creation_input_tokens integer,
  cache_read_input_tokens integer,
  thinking_tokens integer,

  provider_request_id text,

  -- Nullable, no FK: a pour may be deleted while cost rows survive.
  attempt_id uuid,

  metadata jsonb not null default '{}'::jsonb
);

comment on table public.ai_usage is
  'One row per AI provider HTTP call (success, failure, or no scorecard). '
  'Token fields only; dollar cost is computed at report time. Service-role only.';

comment on column public.ai_usage.customer_id is
  'Nullable: knowledge ingest / memory backfill may have no member. '
  'Per-customer reports use WHERE customer_id IS NOT NULL.';

comment on column public.ai_usage.attempt_id is
  'Pour id when the call was about a scorecard. No FK so rows survive pour delete.';

create index if not exists ai_usage_created_at_idx
  on public.ai_usage (created_at desc);

create index if not exists ai_usage_customer_id_idx
  on public.ai_usage (customer_id);

create index if not exists ai_usage_purpose_created_at_idx
  on public.ai_usage (purpose, created_at desc);

alter table public.ai_usage enable row level security;

-- No policies for authenticated/anon — service_role bypasses RLS.
grant select, insert, update, delete on public.ai_usage to service_role;
