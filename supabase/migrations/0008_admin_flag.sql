-- ============================================================================
-- 0008_admin_flag.sql
--
-- Adds the flag the new owner-only /admin area is gated on: a plain
-- boolean on public.customers, not a separate roles/permissions table —
-- there's exactly one admin (the site owner) today, so a single flag is
-- the smallest thing that works.
--
-- Defaults to false for every existing and future row, so nobody is
-- accidentally an admin the moment this migration runs. This migration
-- does not flag anyone — after running this, flip the owner's own row by
-- hand, once, directly in the Supabase table editor or SQL editor:
--
--   update public.customers set is_admin = true where email = 'owner@example.com';
--
-- Read by lib/admin/guard.ts, which every /admin page and API route calls
-- server-side. That guard is written to fail closed: if this column is
-- missing (e.g. this migration hasn't been run yet) or the read errors
-- for any other reason, it treats the visitor as not-admin rather than
-- crashing the site or letting anyone through.
--
-- No new RLS policy is needed — the existing "Customers can read their
-- own profile" policy from 0001_foundation.sql already covers a signed-in
-- user reading this column on their own row, which is all the guard does.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after 0001
-- through 0007 have already been run.
-- ============================================================================

alter table public.customers
  add column if not exists is_admin boolean not null default false;

comment on column public.customers.is_admin is
  'True only for the site owner/staff account(s). Set by hand in the '
  'database — there is no UI to grant this. Checked by lib/admin/guard.ts '
  'to gate everything under /admin. Defaults to false.';
