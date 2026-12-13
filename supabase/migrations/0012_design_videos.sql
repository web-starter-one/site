-- ============================================================================
-- 0012_design_videos.sql
--
-- Multi-video support for a design's OWN tutorial clips (not to be confused
-- with pour_media, 0011, which holds a MEMBER's own attempt photos/videos).
-- A design like Rosetta can now show more than one tutorial angle/pattern
-- in a switcher on its page — designs.video_url stays in place as the
-- LEGACY single-video column (same "deliberately not dropped" reasoning as
-- attempts.media_key/media_type in 0011) so any code path that hasn't been
-- updated to read design_videos yet keeps working unchanged.
--
-- This migration is WRITTEN but NOT RUN as part of this change — same
-- deferred-run convention as 0011. The app code that reads it
-- (lib/designs/videos.ts) is defensive: every query against design_videos
-- falls back to a single synthetic video item built from designs.video_url
-- if the table doesn't exist yet, so deploying this code before running
-- this migration doesn't break the live app — design_videos just stays
-- inert until this is actually run.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001
-- through 0011 have already been run.
-- ============================================================================


-- ============================================================================
-- 1. DESIGN_VIDEOS
--
-- What this is for: one row per tutorial video clip a design has, ordered by
-- sort_order so the video switcher always shows them in a stable order.
-- Almost all designs will only ever have exactly one row here (the backfill
-- below gives every design with an existing video_url its one row at
-- sort_order 0); Rosetta is the first to get a second.
-- ============================================================================
create table public.design_videos (
  id uuid primary key default gen_random_uuid(),

  -- Which design this clip belongs to. Cascades: a design_videos row has no
  -- independent reason to exist once the design it's attached to is gone —
  -- same reasoning as design_skills cascading off designs (0009).
  design_id uuid not null
    references public.designs (id) on delete cascade,

  -- A plain public URL under /design-videos/ (e.g. "/design-videos/
  -- rosetta.mp4") — these are static files served directly from this app's
  -- own /public folder, NOT private R2 objects, so unlike attempts.media_key
  -- (0009) this is a normal fetchable URL with no presigning involved. Same
  -- shape designs.video_url has always used (see
  -- scripts/seed-fire-app-catalog.mjs).
  video_url text not null,

  -- Display order in the video switcher, 0-based, lowest first.
  sort_order int not null default 0,

  created_at timestamptz not null default now()
);

comment on table public.design_videos is
  'One row per tutorial video clip a design has (a design can now show '
  'more than one angle/pattern in a switcher). designs.video_url stays as '
  'the legacy single-video column for any reader not yet updated to use '
  'this table.';

comment on column public.design_videos.video_url is
  'A plain public URL under /design-videos/ — a static file served from '
  'this app''s own /public folder, not a private R2 object, same shape as '
  'the legacy designs.video_url.';

-- Keeps "this design's videos, in order" (the design page's switcher) fast
-- as the table grows.
create index design_videos_design_sort_idx
  on public.design_videos (design_id, sort_order);


-- ----------------------------------------------------------------------------
-- Backfill: one design_videos row for every design that already has a
-- video_url, at sort_order 0 — so every design's existing tutorial clip
-- shows up in the new switcher exactly as it did before, with no gap.
-- designs.video_url itself is left untouched (see the top-of-file note on
-- why it's not dropped).
-- ----------------------------------------------------------------------------
insert into public.design_videos (design_id, video_url, sort_order)
select id, video_url, 0
from public.designs
where video_url is not null;

-- Rosetta's second video: the "Rosetta Pattern" design's tutorial clip was
-- kept on disk (public/design-videos/rosetta-pattern.mp4), unreferenced,
-- specifically for this — see PROJECT_STATE_AND_DECISIONS.md's 2026-07-09
-- catalog-cleanup entry. Scoped with a `where exists` rather than assuming
-- the "rosetta" slug is present, so this is a no-op (not an error) on any
-- database where that design has since been renamed or removed.
insert into public.design_videos (design_id, video_url, sort_order)
select id, '/design-videos/rosetta-pattern.mp4', 1
from public.designs
where slug = 'rosetta';


-- ============================================================================
-- ROW LEVEL SECURITY
--
-- Same rulebook as 0009/0011: RLS on, plus the base GRANT `authenticated`
-- needs for its policy to be reachable at all (see 0003_fix_table_grants.sql
-- for the full explanation).
--
-- Read-only to any signed-in user, same as design_skills (0009) — this
-- table has no is_active of its own; "is this design even visible" is
-- already gated by designs.is_active on the design a given row belongs to,
-- and by product ownership at the page level (requireFireAppAccess()), not
-- by a per-row policy here. No insert/update/delete policy for
-- `authenticated` — every write (attaching a new video to a design) is a
-- one-off owner action via the Supabase SQL editor or a script, service-role
-- only, same as designs/skills themselves.
--
-- service_role needs no explicit grant here: 0003's
-- "alter default privileges ... grant ... to service_role" already covers
-- every table created after it, including this one, as long as this
-- migration is run by the same role that ran 0003 — the Supabase SQL
-- editor's own role, which is the normal way these migrations are run.
-- ============================================================================

alter table public.design_videos enable row level security;

grant select on public.design_videos to authenticated;

create policy "Signed-in users can read design videos"
  on public.design_videos
  for select
  using (true);
-- ============================================================================
