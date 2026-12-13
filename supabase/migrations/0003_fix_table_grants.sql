-- ============================================================================
-- 0003_fix_table_grants.sql
--
-- What this fixes: scripts/sync-stripe-products.mjs (and any other trusted
-- server code using the Supabase *service role* / secret key) hit
-- "permission denied for table products" when writing to public.products,
-- even though that key is supposed to have full access.
--
-- Root cause, in plain English: 0001_foundation.sql turned on Row Level
-- Security (RLS) and added two narrow "read your own row" policies, but it
-- never explicitly GRANTed any base table privileges to anyone. RLS and
-- GRANTs are two separate, stacked checks in Postgres:
--   1. First, Postgres checks the plain old table-level GRANT — does this
--      role have SELECT/INSERT/etc. permission on this table at all?
--   2. Only if that passes does it apply Row Level Security to filter
--      which *rows* are visible/writable.
-- The service role bypasses step 2 (RLS) — that's what "service role"
-- means in Supabase — but it does NOT automatically bypass step 1.
-- Without an explicit GRANT, the service role has no base permission on
-- these tables, so every query fails at step 1 with "permission denied",
-- before RLS is ever even consulted. That matches the exact error seen.
--
-- The same gap quietly affects the two existing "read your own data"
-- policies too: even a perfectly correct RLS policy is unreachable if the
-- `authenticated` role has no base SELECT grant on that table. So this
-- migration grants exactly what's needed for those two policies to work,
-- on top of restoring full access for the service role — and nothing more.
--
-- Net effect after running this:
--   - service_role: full read/write (select/insert/update/delete) on
--     every one of the five tables, so trusted server code (like the
--     Stripe sync script) works again.
--   - authenticated: SELECT only on customers and purchases — the base
--     grant the two existing RLS policies need in order to apply at all,
--     so a logged-in user can read (and only read) their own row. Still
--     no insert/update/delete, and still no access of any kind to
--     membership_levels, products, or events — unchanged from what 0001
--     intended.
--   - anon: nothing at all — unchanged from what 0001 intended.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001 and
-- 0002 have already been run.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Give the service role full read/write on all five tables.
--
-- This is what actually fixes the sync script: the service role already
-- has BYPASSRLS (that's what makes it "the service role"), but it still
-- needs this plain GRANT to get past Postgres's base permission check.
-- ----------------------------------------------------------------------------
grant select, insert, update, delete on public.membership_levels to service_role;
grant select, insert, update, delete on public.customers          to service_role;
grant select, insert, update, delete on public.products           to service_role;
grant select, insert, update, delete on public.purchases          to service_role;
grant select, insert, update, delete on public.events             to service_role;

-- This schema uses gen_random_uuid() defaults for every primary key, not
-- serial/identity columns, so there are no sequences to grant on today.
-- This line is here so that if a future migration ever adds one, the
-- service role can use it without needing another one-off grants fix.
grant usage, select on all sequences in schema public to service_role;


-- ----------------------------------------------------------------------------
-- 2. Give logged-in users exactly the base grant their two existing RLS
--    policies rely on — no more.
--
-- Without this, "Customers can read their own profile" and "Customers can
-- read their own purchases" (both created in 0001) would keep failing with
-- the same "permission denied" error the service role just hit, because
-- the `authenticated` role was never given SELECT on these tables either.
-- RLS still applies underneath this grant, so a logged-in user only ever
-- sees their own row — this does not widen what they can see, it only
-- lets the existing policy engage at all.
--
-- membership_levels, products, and events intentionally get no grant at
-- all for `anon` or `authenticated` here — same as 0001 intended, they
-- remain fully locked down to anyone but the service role.
-- ----------------------------------------------------------------------------
grant select on public.customers to authenticated;
grant select on public.purchases to authenticated;


-- ----------------------------------------------------------------------------
-- 3. Future-proofing: make sure this doesn't happen again.
--
-- Any table or sequence created after this point (by whichever role runs
-- the migration — normally the SQL editor's own role) will automatically
-- grant the service role full access, without needing another one-off fix
-- like this file.
-- ----------------------------------------------------------------------------
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;

alter default privileges in schema public
  grant usage, select on sequences to service_role;
