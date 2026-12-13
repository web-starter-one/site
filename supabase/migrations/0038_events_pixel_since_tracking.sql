-- ============================================================================
-- 0038_events_pixel_since_tracking.sql
--
-- Pixel check: only visitors whose first sales-page page_view is at or
-- after the earliest pixel_status row (when tracking began).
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
  with tracking_start as (
    select min(e.created_at) as started_at
    from public.events e
    where e.event_name = 'pixel_status'
      and (p_include_test or e.is_test = false)
  ),
  base as (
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
  visited_in_window as (
    select distinct b.visitor_id
    from base b
    where b.event_name = 'page_view'
      and b.page_path = any (p_sales_page_paths)
  ),
  first_sales_view as (
    select distinct on (e.visitor_id)
      e.visitor_id,
      e.created_at
    from public.events e
    where e.event_name = 'page_view'
      and e.page_path = any (p_sales_page_paths)
      and e.visitor_id in (select v.visitor_id from visited_in_window v)
      and (p_include_test or e.is_test = false)
    order by e.visitor_id, e.created_at asc, e.id asc
  ),
  visited as (
    select f.visitor_id
    from first_sales_view f
    cross join tracking_start t
    where t.started_at is not null
      and f.created_at >= t.started_at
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
    ),
    'measured_since', (select started_at from tracking_start)
  );
$$;
