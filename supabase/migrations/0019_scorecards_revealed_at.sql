-- ============================================================================
-- 0019_scorecards_revealed_at.sql
--
-- AUTO-SCORE-SERVER / Step 3: every eligible photo pour is scored and
-- gets a scorecards row. Viewing is no longer implied by "row exists" —
-- revealed_at is the hook Step 4 will use to gate unlocks against the
-- monthly allowance (5 Free / 50 Pro).
--
-- null  = scored but not yet revealed to the member (default on insert)
-- set   = member has unlocked/viewed this scorecard (Step 4 sets this)
--
-- This migration only adds the column. No app code gates on it yet —
-- until Step 4, the existing UI still treats every stored scorecard as
-- viewable (temporary, expected).
-- ============================================================================

alter table public.scorecards
  add column revealed_at timestamptz;

comment on column public.scorecards.revealed_at is
  'When this scorecard was unlocked/revealed to the member. Null means '
  'scored but not yet revealed — Step 4 gates viewing on this column '
  'against the monthly allowance. Auto-score inserts leave it null.';
