-- ============================================================================
-- 0010_pro_scorecards.sql
--
-- The AI Pro Scorecard: on-demand, competition-style AI judging of a photo
-- pour, generated only when a member asks for one, stored forever once
-- generated, and shown to the member in a modal on the design page.
--
-- Two pieces, in dependency order:
--   1. designs gets two new columns — judging_notes (what a judge looks for
--      on THIS pattern; owner-edited) and reference_image_url (the ideal
--      reference photo; arrives later — nullable, app code must handle
--      null, same "content arrives after the row does" pattern as
--      designs.video_url and designs.thumbnail_url, 0009).
--   2. scorecards — one row per AI judging of one attempt. At most one
--      scorecard per attempt ever (UNIQUE on attempt_id) — a member spends
--      one of their monthly scorecards per pour, not per view.
--
-- Every scorecard is server-written only: the AI judge call, the monthly
-- cap check, and the insert itself all happen in the scorecard API route
-- with the service-role client, after every check has already passed.
-- Members can read their own rows (their own scorecard history); there is
-- deliberately no insert/update/delete policy below for `authenticated`.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001
-- through 0009 have already been run.
-- ============================================================================


-- ============================================================================
-- 1. DESIGNS: two new columns
--
-- What this is for: the AI judge needs to know what a judge looks for on
-- THIS specific pattern (judging_notes) and, when available, an ideal
-- reference photo to compare against (reference_image_url). Both are
-- nullable — judging_notes is seeded with provisional text by
-- scripts/seed-fire-app-catalog.mjs and then owner-edited; reference_image_url
-- arrives later as real photography is shot.
-- ============================================================================
alter table public.designs
  add column judging_notes text,
  add column reference_image_url text;

comment on column public.designs.judging_notes is
  'What a judge looks for on this specific pattern — fed to the AI judge '
  'prompt alongside the member''s photo. Seeded with provisional text '
  '(scripts/seed-fire-app-catalog.mjs), then owner-edited. Null is handled '
  'by the judge (falls back to scoring pattern_match against the steps'' '
  'own description of the ideal pattern).';

comment on column public.designs.reference_image_url is
  'The ideal reference photo for this design, shown side-by-side with the '
  'member''s pour in the scorecard and passed to the AI judge as a second '
  'image when set. A plain fetchable URL, not an R2 object key — unlike '
  'attempts.media_key, nothing about this image is private. Null until '
  'real photography is shot; both the judge and the UI handle that case '
  '(judge falls back to judging_notes; UI shows a "Reference coming soon" '
  'placeholder).';


-- ============================================================================
-- 2. SCORECARDS
--
-- What this is for: one row per AI judging of one photo attempt — the five
-- 1-10 dimension scores, one evidence sentence per dimension, a strength, a
-- single coaching cue mapped to one skill, and which model judged it.
-- Generated only on request (never automatically) and kept forever once
-- created. A member's monthly cap (5, enforced in the API route, not here)
-- counts rows in this table, not requests — a failed call or an honest
-- "can't see the pour" miss is never stored and never costs a scorecard.
-- ============================================================================
create table public.scorecards (
  id uuid primary key default gen_random_uuid(),

  -- The attempt this scorecard judged. UNIQUE — at most one scorecard per
  -- attempt, ever; there's nothing new to judge in a second read of the
  -- same photo. Cascades: a scorecard has no independent reason to exist
  -- once the attempt it judged is gone, same reasoning as
  -- attempts.customer_id cascading off customers.
  attempt_id uuid not null unique
    references public.attempts (id) on delete cascade,

  -- Denormalized off attempts.customer_id rather than joined on every read
  -- — the monthly cap query and "my scorecards for this design" both
  -- filter by customer_id directly, same shape as attempts.customer_id
  -- itself.
  customer_id uuid not null
    references public.customers (id) on delete cascade,

  -- Denormalized off attempts.design_id, for the same reason — the delta
  -- computation (most recent prior scorecard for the SAME design) and a
  -- future "all my scorecards" page both filter by
  -- (customer_id, design_id) without an extra join back through attempts.
  design_id uuid not null
    references public.designs (id) on delete restrict,

  -- The five 1-10 dimension scores, keyed by lib/ai/config.ts's
  -- DIMENSION_KEYS: surface_foam, contrast_definition, symmetry_balance,
  -- pattern_match, overall_appeal.
  scores jsonb not null,

  -- One evidence sentence per dimension, same five keys as scores — why
  -- each score is what it is, cited to something visible in the photo.
  notes jsonb not null,

  -- One sentence: the single most genuinely strong element of this pour.
  strength text not null,

  -- One sentence: the highest-leverage fix for the lowest-scoring
  -- dimension, phrased as what the milk/pitcher/cup should do next.
  next_cue text not null,

  -- Which of the six catalog skills next_cue maps to (e.g. "The Wiggle") —
  -- always exactly one of the six names in lib/ai/judge-prompt.ts's skill
  -- list.
  skill text not null,

  -- Which AI model judged this pour (e.g. "claude-sonnet-4-6") — kept per
  -- row so a later model change never silently rewrites what an old
  -- scorecard's numbers meant.
  model text not null,

  created_at timestamptz not null default now()
);

comment on table public.scorecards is
  'One row per AI judging of one photo attempt: five 1-10 dimension scores '
  'with evidence, a strength, a coaching cue mapped to a skill, and which '
  'model judged it. Generated only on request, kept forever. Members read '
  'only their own rows; every write is server-only (see RLS below).';

comment on column public.scorecards.scores is
  'The five 1-10 dimension scores, keyed by lib/ai/config.ts''s '
  'DIMENSION_KEYS (surface_foam, contrast_definition, symmetry_balance, '
  'pattern_match, overall_appeal).';

comment on column public.scorecards.notes is
  'One evidence sentence per dimension, same five keys as scores.';

-- Keeps "how many scorecards has this member generated this calendar
-- month" (the 5/month cap, enforced in the API route) fast as the table
-- grows.
create index scorecards_customer_created_idx
  on public.scorecards (customer_id, created_at);

-- Keeps "this member's scorecards for this design, newest first" — the
-- delta computation (most recent prior scorecard for the same design) and
-- a future "all my scorecards" page — fast.
create index scorecards_customer_design_created_idx
  on public.scorecards (customer_id, design_id, created_at);


-- ============================================================================
-- ROW LEVEL SECURITY
--
-- Same rulebook as 0001/0003/0009: RLS on, plus the base GRANT the
-- `authenticated` role needs for its policy to be reachable at all (see
-- 0003_fix_table_grants.sql's full explanation of why a GRANT and an RLS
-- policy are two separate, stacked checks).
--
-- Unlike attempts, scorecards has NO insert/update/delete policy for
-- `authenticated` — every write goes through the service-role client in
-- the scorecard API route, only after the monthly cap and ownership
-- checks have already passed. A member can read their own rows (their own
-- scorecard history) and nothing else; the table-level GRANT below is
-- deliberately SELECT-only, so there's no permission for a client write
-- to land on even if a policy were ever added by mistake.
--
-- service_role needs no explicit grant here: 0003's
-- "alter default privileges ... grant ... to service_role" already covers
-- every table created after it, including this one, as long as this
-- migration is run by the same role that ran 0003 — the Supabase SQL
-- editor's own role, which is the normal way these migrations are run.
-- ============================================================================

alter table public.scorecards enable row level security;

grant select on public.scorecards to authenticated;

create policy "Members can read their own scorecards"
  on public.scorecards
  for select
  using (customer_id = auth.uid());
-- ============================================================================
