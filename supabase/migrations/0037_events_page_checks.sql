-- ============================================================================
-- 0037_events_page_checks.sql
--
-- Pixel-fired ∩ visited count for the /admin/events checks popover.
-- Reuses 0036's filtered event set. One jsonb row (no PostgREST 1000 cap).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create or replace function public.admin_events_pixel_of_visited(
  p_since timestamptz,
  p_until timestamptz,
  p_utm_source text,
  p_utm_medium text,
  p_utm_campaign text,
  p_utm_content text,
  p_utm_term text,
  p_campaign_ids text[],
  p_sales_page text,
  p_include_test boolean,
  p_sales_page_paths text[]
)
returns jsonb
language sql
stable
as $$
  with base as (
    select *
    from public.admin_events_filtered(
      p_since,
      p_until,
      p_utm_source,
      p_utm_medium,
      p_utm_campaign,
      p_utm_content,
      p_utm_term,
      p_campaign_ids,
      p_sales_page,
      p_include_test,
      null
    )
  ),
  visited as (
    select distinct b.visitor_id
    from base b
    where b.event_name = 'page_view'
      and b.page_path = any (p_sales_page_paths)
  ),
  pixel as (
    select distinct b.visitor_id
    from base b
    where b.event_name = 'pixel_status'
      and b.metadata -> 'pageview_sent' = 'true'::jsonb
  )
  select jsonb_build_object(
    'visited', (select count(*)::bigint from visited),
    'pixel_fired', (
      select count(*)::bigint
      from visited v
      where exists (select 1 from pixel p where p.visitor_id = v.visitor_id)
    )
  );
$$;

revoke all on function public.admin_events_pixel_of_visited(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) from public;
grant execute on function public.admin_events_pixel_of_visited(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) to service_role;
