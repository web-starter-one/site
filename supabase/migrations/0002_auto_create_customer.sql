-- ============================================================================
-- 0002_auto_create_customer.sql
--
-- What this does, in plain English: whenever someone new signs up through
-- Supabase Auth — whether that's via Google or email/password — this
-- automatically creates a matching row for them in public.customers.
-- Nobody has to remember to do this in application code, and it works no
-- matter which sign-up path was used, because it runs at the database
-- level the moment a new row appears in Supabase's own auth.users table.
--
-- This is the standard, Supabase-documented pattern for "give every new
-- auth user a profile row": a trigger on auth.users that calls a small
-- function to insert the matching public.customers row.
--
-- Run this once, top to bottom, in the Supabase SQL editor, after
-- 0001_foundation.sql has already been run.
-- ============================================================================

-- This function does the actual work: given a newly-created auth user,
-- insert a matching customers row with their email and (if Google gave us
-- one) their display name. The membership tier is left unset here on
-- purpose — the customers table already defaults new rows to "Free".
--
-- "security definer" is required: normal signed-in/anonymous users are
-- blocked from writing to public.customers by Row Level Security, but this
-- function needs to write to it regardless of who's signing up. Marking it
-- "security definer" makes it run with the permissions of whoever owns the
-- function (an administrative role), which is allowed to bypass RLS — this
-- is the standard, safe way to do this exact thing in Supabase.
-- "set search_path = public" is a security best practice for this kind of
-- function, so it can't be tricked into resolving "customers" to some
-- other, unexpected table.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.customers (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name'
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Attach the function above to fire automatically every time Supabase
-- Auth creates a new user, for any sign-up method.
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();
