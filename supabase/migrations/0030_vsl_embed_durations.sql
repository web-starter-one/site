-- ============================================================================
-- 0030_vsl_embed_durations.sql
--
-- One row per Vidalytics embed id: the duration the player reported the
-- first time that embed was watched. Events labels read this instead of a
-- hardcoded constant, so a VSL swap does not relabel older cuts.
--
-- First insert wins (primary key on embed_id). App code uses ON CONFLICT
-- DO NOTHING — a later cut is a new embed_id, not an update.
--
-- Inserts are best-effort. The sales page must not wait on this table.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table if not exists public.vsl_embed_durations (
  embed_id text primary key,
  duration_seconds double precision not null
    check (duration_seconds > 0),
  recorded_at timestamptz not null default now()
);

comment on table public.vsl_embed_durations is
  'First-seen player duration per Vidalytics embed id. Events report '
  'labels use this; swapping the sales VSL inserts a new row.';

comment on column public.vsl_embed_durations.embed_id is
  'Vidalytics embed id (the public vidalytics_embed_* suffix).';

comment on column public.vsl_embed_durations.duration_seconds is
  'HTMLMediaElement.duration from the player the first time it reported '
  'a positive finite length. Never overwritten.';

alter table public.vsl_embed_durations enable row level security;

grant select, insert, update, delete on public.vsl_embed_durations to service_role;
