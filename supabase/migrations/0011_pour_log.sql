-- ============================================================================
-- 0011_pour_log.sql
--
-- The pour log: one pour becomes a data packet — many photos and videos, a
-- settings snapshot, a note, a rating, a scorecard — with settings carried
-- forward member-to-member-pour so logging is a confirmation, not a form.
--
-- Three pieces, in dependency order:
--   1. attempts.settings      — the per-pour settings SNAPSHOT (never a
--      reference — history stays true even if the member's gear changes
--      later).
--   2. customers.pour_setup   — the member's carried-forward last-used
--      settings, plus their field-library toggles and unit prefs.
--   3. pour_media             — one row per photo/video attached to a pour
--      (a pour can now have many, not exactly one).
--
-- attempts.media_key / attempts.media_type are DELIBERATELY left in place,
-- not dropped — every existing attempts row is backfilled into pour_media
-- below (one row each, sort_order 0), but the two legacy columns keep
-- working as the "first/primary media" shortcut for any code path that
-- hasn't been updated to read pour_media yet. A future migration can drop
-- them once nothing reads them anymore.
--
-- This migration is WRITTEN but NOT RUN as part of this change — see the
-- build task's instructions. The app code that reads/writes the three
-- pieces below is defensive (lib/pour/db.ts): every query against them is
-- guarded to fall back to the pre-migration shape (single media_key/
-- media_type, no settings, default pour_setup) if the column/table doesn't
-- exist yet, so deploying this code before running this migration doesn't
-- break the live app — the new pieces just silently stay inert until this
-- is actually run.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001
-- through 0010 have already been run.
-- ============================================================================


-- ============================================================================
-- 1. ATTEMPTS: settings snapshot
--
-- What this is for: the exact settings this ONE pour was made with — milk
-- amount, foam read, temps, milk type, gear — frozen at save time. A
-- snapshot, never a reference to customers.pour_setup: if the member's gear
-- or default milk amount changes next month, every pour already logged
-- must keep showing what it actually used, not silently drift to reflect
-- today's setup.
--
-- Shape (lib/pour/types.ts's PourSettings — this column is not itself
-- typed/constrained by Postgres beyond "valid jsonb or null", same
-- reasoning as scorecards.scores/notes and events.metadata):
--   {
--     milk_amount: number | null,
--     milk_unit: 'g' | 'ml',
--     foam: number | null,          -- -5..5, 0 = ideal, null = never set
--     stretch_temp: number | null,
--     finish_temp: number | null,
--     temp_unit: 'C' | 'F',
--     milk_type: string | null,
--     machine: string | null,
--     pitcher: string | null,
--     cup: string | null
--   }
--
-- Null on any pour logged before this migration, and on any pour saved
-- before the member has ever touched a setting (the app defaults an
-- unset foam slider to null, not 0 — see save-sheet.tsx) — app code must
-- treat "no settings line to show" as the normal case, not an error.
-- ============================================================================
alter table public.attempts
  add column settings jsonb null;

comment on column public.attempts.settings is
  'The per-pour settings SNAPSHOT (milk amount/unit, foam -5..5, stretch/'
  'finish temp + unit, milk type, gear) — frozen at save time, never a '
  'live reference to customers.pour_setup, so history stays true if the '
  'member''s gear or defaults change later. Null for pours logged before '
  'this column existed, or before the member ever touched a setting.';


-- ============================================================================
-- 2. CUSTOMERS: carried-forward pour setup
--
-- What this is for: "logging is a confirmation, not a form" — the member's
-- last-used settings values, which fields they've chosen to track at all
-- (the field library, U3), and their preferred units. Read once per design
-- page load to pre-fill the save sheet's setup summary card and to seed a
-- brand-new pour's settings before the member changes anything; written
-- back every time a pour is saved with the edit panel open.
--
-- Shape (lib/pour/types.ts's PourSetup):
--   {
--     milk_amount: number | null,
--     foam: number | null,
--     stretch_temp: number | null,
--     finish_temp: number | null,
--     milk_type: string | null,
--     machine: string | null,
--     pitcher: string | null,
--     cup: string | null,
--     fields: {
--       milk_amount: true,   -- always on, locked (U3)
--       foam: true,          -- always on, locked (U3)
--       temps: boolean,      -- on by default
--       milk_type: boolean,  -- on by default
--       beans: false,        -- defined, off, "Coming soon" — no inputs yet
--       shot: false          -- defined, off, "Coming soon" — no inputs yet
--     },
--     units: { milk: 'g' | 'ml', temp: 'C' | 'F' }
--   }
--
-- Null for every member until their first pour on the new save sheet (or
-- their first Pour fields toggle) writes one — app code falls back to
-- lib/pour/types.ts's DEFAULT_POUR_SETUP (milk 'g', temp 'F', fields as
-- listed above) rather than treating null as an error.
-- ============================================================================
alter table public.customers
  add column pour_setup jsonb null;

comment on column public.customers.pour_setup is
  'This member''s carried-forward pour setup: last-used settings values, '
  'the field-library toggles (which settings they track at all — U3), and '
  'unit prefs. Seeds every new pour''s save sheet and is overwritten each '
  'time a pour is saved with the edit panel open. Null until the '
  'member''s first pour on the new save sheet (or first field toggle) — '
  'app code falls back to lib/pour/types.ts''s DEFAULT_POUR_SETUP.';


-- ============================================================================
-- 3. POUR_MEDIA
--
-- What this is for: one row per photo/video attached to one pour — a pour
-- can now carry many of each, not exactly one. Ordered by sort_order so the
-- save sheet's media strip and the pour viewer always show them in the
-- order the member attached them.
-- ============================================================================
create table public.pour_media (
  id uuid primary key default gen_random_uuid(),

  -- Which pour this media belongs to. Cascades: a pour_media row has no
  -- independent reason to exist once the attempt it's attached to is gone
  -- — same reasoning as scorecards.attempt_id cascading off attempts.
  attempt_id uuid not null
    references public.attempts (id) on delete cascade,

  -- The object key inside our private Cloudflare R2 bucket — same scheme
  -- as attempts.media_key ("attempts/<customer_id>/<uuid>.<ext>"), not a
  -- public URL. Reads go through a short-lived signed URL, same as
  -- attempts.media_key.
  media_key text not null,

  media_type text not null
    check (media_type in ('photo', 'video')),

  -- Display order within this pour's media strip/viewer, 0-based. The
  -- backfill below assigns every pre-existing attempt's one piece of
  -- media sort_order 0; every new item added after it increments from
  -- there.
  sort_order int not null default 0,

  created_at timestamptz not null default now()
);

comment on table public.pour_media is
  'One row per photo/video attached to a pour — a pour can carry many of '
  'each. Ordered by sort_order within an attempt_id. Members read their '
  'own rows via the parent attempt''s customer_id; every write is '
  'server-only (see RLS below), same pattern as scorecards.';

comment on column public.pour_media.media_key is
  'Object key inside our private Cloudflare R2 bucket, not a public URL '
  '— same scheme and reasoning as attempts.media_key.';

comment on column public.pour_media.sort_order is
  'Display order within this pour''s media strip/viewer, 0-based. The '
  'migration''s own backfill gives every pre-existing attempt''s single '
  'piece of media sort_order 0.';

-- Keeps "this pour's media, in order" (the save sheet's media strip, the
-- pour viewer) fast as the table grows.
create index pour_media_attempt_sort_idx
  on public.pour_media (attempt_id, sort_order);


-- ----------------------------------------------------------------------------
-- Backfill: one pour_media row for every existing attempts row, from its
-- own media_key/media_type, sort_order 0 — so every pour logged before this
-- migration shows up in the new media strip/viewer exactly as it did
-- before, with no gap in history. attempts.media_key/media_type themselves
-- are left untouched (see the top-of-file note on why they're not dropped).
-- ----------------------------------------------------------------------------
insert into public.pour_media (attempt_id, media_key, media_type, sort_order)
select id, media_key, media_type, 0
from public.attempts;


-- ============================================================================
-- ROW LEVEL SECURITY
--
-- Same rulebook as 0009/0010: RLS on, plus the base GRANT `authenticated`
-- needs for its policy to be reachable at all (see 0003_fix_table_grants.sql
-- for the full explanation).
--
-- Unlike attempts, pour_media has NO insert/update/delete policy for
-- `authenticated` — every write (the create-attempt route inserting N
-- media rows for a new pour, the delete route reading them back to clean
-- up R2 before the cascade removes the rows) goes through the service-role
-- client, same reasoning as scorecards' server-only writes (0010). A
-- member can read their own pour's media (via the parent attempt's
-- customer_id) and nothing else.
--
-- service_role needs no explicit grant here: 0003's
-- "alter default privileges ... grant ... to service_role" already covers
-- every table created after it, including this one, as long as this
-- migration is run by the same role that ran 0003 — the Supabase SQL
-- editor's own role, which is the normal way these migrations are run.
-- ============================================================================

alter table public.pour_media enable row level security;

grant select on public.pour_media to authenticated;

-- "Their own" is determined through the parent attempt's customer_id —
-- pour_media carries no customer_id of its own (it would be pure
-- denormalization; the join below is one extra hop, not a performance
-- problem at this table's size) — exactly the same shape scorecards uses
-- for attempt_id, just one level further since pour_media has no
-- customer_id column to check directly.
create policy "Members can read their own pour media"
  on public.pour_media
  for select
  using (
    exists (
      select 1
      from public.attempts
      where attempts.id = pour_media.attempt_id
        and attempts.customer_id = auth.uid()
    )
  );
-- ============================================================================
