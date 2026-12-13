-- Migration 0043: sales_page_versions
-- 1. Add sales_page_version column to events and checkout_attribution.
-- 2. Backfill existing null rows to 'silky-milk-secret:v1'.
-- 3. Update admin_events_filtered to filter by sales_page_version instead of first_path_visitors.
-- 4. Drop obsolete admin_events_first_path_visitors function.

alter table public.events
  add column if not exists sales_page_version text;

create index if not exists idx_events_sales_page_version_created_at
  on public.events (sales_page_version, created_at);

alter table public.checkout_attribution
  add column if not exists sales_page_version text;

create index if not exists idx_checkout_attribution_sales_page_version
  on public.checkout_attribution (sales_page_version);

-- Backfill all historical events and attribution to 'silky-milk-secret:v1'
update public.events
  set sales_page_version = 'silky-milk-secret:v1'
  where sales_page_version is null;

update public.checkout_attribution
  set sales_page_version = 'silky-milk-secret:v1'
  where sales_page_version is null;

-- Update admin_events_filtered: replaces first-path-per-visitor logic with direct sales_page_version filtering
create or replace function public.admin_events_filtered(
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
  p_only_visitor_ids text[] default null
)
returns setof public.events
language sql
stable
as $$
  select e.*
  from public.events e
  where e.event_name in (
      'page_view',
      'pixel_status',
      'vsl_unmuted',
      'vsl_milestone',
      'vsl_muted_milestone',
      'vsl_completed',
      'section_viewed',
      'buy_clicked',
      'comments_opened',
      'comments_scrolled',
      'comments_sorted',
      'comment_input_focused',
      'comment_posted',
      'comment_reaction',
      'checkout_gate_viewed',
      'checkout_viewed',
      'purchase_completed',
      'upsell_viewed'
    )
    and e.visitor_id is not null
    and e.visitor_id <> ''
    and (p_since is null or e.created_at >= p_since)
    and (p_until is null or e.created_at < p_until)
    and (p_include_test or e.is_test = false)
    and (p_utm_source is null or e.utm_source = p_utm_source)
    and (p_utm_medium is null or e.utm_medium = p_utm_medium)
    and (
      p_utm_campaign is null
      or (e.campaign_id is not null and e.campaign_id = p_utm_campaign)
      or (e.campaign_id is null and e.utm_campaign = p_utm_campaign)
    )
    and (
      p_utm_content is null
      or (e.adset_id is not null and e.adset_id = p_utm_content)
      or (e.adset_id is null and e.utm_content = p_utm_content)
    )
    and (
      p_utm_term is null
      or (e.ad_id is not null and e.ad_id = p_utm_term)
      or (e.ad_id is null and e.utm_term = p_utm_term)
    )
    and (p_campaign_ids is null or e.campaign_id = any (p_campaign_ids))
    and (
      p_sales_page is null
      or coalesce(e.sales_page_version, 'silky-milk-secret:v1') = p_sales_page
    )
    and (p_only_visitor_ids is null or e.visitor_id = any (p_only_visitor_ids));
$$;

revoke all on function public.admin_events_filtered(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) from public;
grant execute on function public.admin_events_filtered(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) to service_role;

-- Update admin_events_report_facets: use sales_page_version instead of first_path_visitors
create or replace function public.admin_events_report_facets(
  p_include_test boolean
)
returns jsonb
language sql
stable
as $$
  with sources as (
    select coalesce(
      jsonb_agg(distinct e.utm_source order by e.utm_source),
      '[]'::jsonb
    ) as arr
    from public.events e
    where e.utm_source is not null
      and (p_include_test or e.is_test = false)
  ),
  campaigns as (
    select coalesce(
      jsonb_agg(distinct e.utm_campaign order by e.utm_campaign),
      '[]'::jsonb
    ) as arr
    from public.events e
    where e.utm_campaign is not null
      and (p_include_test or e.is_test = false)
  ),
  adsets as (
    select coalesce(
      jsonb_agg(distinct e.utm_content order by e.utm_content),
      '[]'::jsonb
    ) as arr
    from public.events e
    where e.utm_content is not null
      and (p_include_test or e.is_test = false)
  ),
  ads as (
    select coalesce(
      jsonb_agg(distinct e.utm_term order by e.utm_term),
      '[]'::jsonb
    ) as arr
    from public.events e
    where e.utm_term is not null
      and (p_include_test or e.is_test = false)
  ),
  sales_pages as (
    select coalesce(
      jsonb_agg(distinct coalesce(e.sales_page_version, 'silky-milk-secret:v1') order by coalesce(e.sales_page_version, 'silky-milk-secret:v1')),
      '[]'::jsonb
    ) as arr
    from public.events e
    where (p_include_test or e.is_test = false)
  )
  select jsonb_build_object(
    'sources', (select arr from sources),
    'campaigns', (select arr from campaigns),
    'adsets', (select arr from adsets),
    'ads', (select arr from ads),
    'sales_pages', (select arr from sales_pages)
  );
$$;

revoke all on function public.admin_events_report_facets(boolean) from public;
grant execute on function public.admin_events_report_facets(boolean) to service_role;

-- Drop the obsolete first-path-per-visitor function and index
drop function if exists public.admin_events_first_path_visitors(text, boolean);
drop index if exists public.events_page_view_first_path_idx;
