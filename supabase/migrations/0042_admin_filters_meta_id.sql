-- ============================================================================
-- 0042_admin_filters_meta_id.sql
--
-- Campaign, Ad set, and Ad dropdown facets and filtering keyed by Meta ID:
--   1. admin_meta_facets(p_since, p_until, p_ad_account_id, p_campaign, p_adset, p_include_test)
--      returns { campaigns: [{id, name}], adsets: [{id, name}], ads: [{id, name}] }
--      keyed by Meta ID with Meta name from ad_spend (or UTM fallback), scoped to period,
--      with cascading narrowing (campaign narrows adsets, adset narrows ads).
--   2. Updates admin_events_filtered to match Meta IDs on events (campaign_id, adset_id, ad_id)
--      as well as UTM strings.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. admin_meta_facets function
-- ----------------------------------------------------------------------------

create or replace function public.admin_meta_facets(
  p_since timestamptz default null,
  p_until timestamptz default null,
  p_ad_account_id text default null,
  p_campaign text default null,
  p_adset text default null,
  p_include_test boolean default false
)
returns jsonb
language plpgsql
stable
security definer
as $$
declare
  v_account_campaign_ids text[];
  v_campaigns jsonb;
  v_adsets jsonb;
  v_ads jsonb;
  v_since_date date;
  v_until_date date;
begin
  if p_since is not null then
    v_since_date := (p_since at time zone 'America/New_York')::date;
  end if;
  if p_until is not null then
    v_until_date := (p_until at time zone 'America/New_York')::date;
  end if;

  -- If an ad account filter is active, find all campaign IDs belonging to that account
  if p_ad_account_id is not null and p_ad_account_id <> '' then
    select coalesce(array_agg(distinct c.campaign_id), array[]::text[])
    into v_account_campaign_ids
    from (
      select ac.campaign_id
      from public.ad_campaigns ac
      where ac.ad_account_id = p_ad_account_id
      union
      select s.campaign_id
      from public.ad_spend s
      where s.ad_account_id = p_ad_account_id
    ) c
    where c.campaign_id is not null and c.campaign_id <> '';
  end if;

  -- 1. CAMPAIGNS
  with spend_c as (
    select distinct s.campaign_id as id, s.campaign_name as name
    from public.ad_spend s
    where (v_since_date is null or s.date >= v_since_date)
      and (v_until_date is null or s.date < v_until_date)
      and (p_ad_account_id is null or s.ad_account_id = p_ad_account_id)
      and s.campaign_id is not null and s.campaign_id <> ''
  ),
  events_c as (
    select distinct
      coalesce(nullif(e.campaign_id, ''), e.utm_campaign) as id,
      coalesce(nullif(e.utm_campaign, ''), e.campaign_id) as name
    from public.events e
    where (p_since is null or e.created_at >= p_since)
      and (p_until is null or e.created_at < p_until)
      and (p_include_test or e.is_test = false)
      and (
        v_account_campaign_ids is null
        or e.campaign_id = any(v_account_campaign_ids)
      )
      and (
        (e.campaign_id is not null and e.campaign_id <> '')
        or (e.utm_campaign is not null and e.utm_campaign <> '')
      )
  ),
  attr_c as (
    select distinct
      coalesce(nullif(ca.campaign_id, ''), ca.utm_campaign) as id,
      coalesce(nullif(ca.utm_campaign, ''), ca.campaign_id) as name
    from public.checkout_attribution ca
    where (p_since is null or ca.created_at >= p_since)
      and (p_until is null or ca.created_at < p_until)
      and (p_include_test or ca.is_test = false)
      and (
        v_account_campaign_ids is null
        or ca.campaign_id = any(v_account_campaign_ids)
      )
      and (
        (ca.campaign_id is not null and ca.campaign_id <> '')
        or (ca.utm_campaign is not null and ca.utm_campaign <> '')
      )
  ),
  all_c as (
    select id, name from spend_c
    union
    select id, name from events_c
    union
    select id, name from attr_c
  ),
  merged_c as (
    select
      c.id,
      coalesce(nullif(s.name, ''), nullif(c.name, ''), c.id) as name
    from (
      select id, max(name) as name
      from all_c
      where id is not null and id <> ''
      group by id
    ) c
    left join spend_c s on s.id = c.id
    order by name asc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', m.id, 'name', m.name)
      order by m.name asc
    ),
    '[]'::jsonb
  ) into v_campaigns
  from merged_c m;

  -- 2. AD SETS (Selecting a campaign narrows the ad set options)
  with spend_s as (
    select distinct s.adset_id as id, s.adset_name as name
    from public.ad_spend s
    where (v_since_date is null or s.date >= v_since_date)
      and (v_until_date is null or s.date < v_until_date)
      and (p_ad_account_id is null or s.ad_account_id = p_ad_account_id)
      and (
        p_campaign is null
        or s.campaign_id = p_campaign
        or s.campaign_name = p_campaign
      )
      and s.adset_id is not null and s.adset_id <> ''
  ),
  events_s as (
    select distinct
      coalesce(nullif(e.adset_id, ''), e.utm_content) as id,
      coalesce(nullif(e.utm_content, ''), e.adset_id) as name
    from public.events e
    where (p_since is null or e.created_at >= p_since)
      and (p_until is null or e.created_at < p_until)
      and (p_include_test or e.is_test = false)
      and (
        v_account_campaign_ids is null
        or e.campaign_id = any(v_account_campaign_ids)
      )
      and (
        p_campaign is null
        or e.campaign_id = p_campaign
        or (e.campaign_id is null and e.utm_campaign = p_campaign)
      )
      and (
        (e.adset_id is not null and e.adset_id <> '')
        or (e.utm_content is not null and e.utm_content <> '')
      )
  ),
  attr_s as (
    select distinct
      coalesce(nullif(ca.adset_id, ''), ca.utm_content) as id,
      coalesce(nullif(ca.utm_content, ''), ca.adset_id) as name
    from public.checkout_attribution ca
    where (p_since is null or ca.created_at >= p_since)
      and (p_until is null or ca.created_at < p_until)
      and (p_include_test or ca.is_test = false)
      and (
        v_account_campaign_ids is null
        or ca.campaign_id = any(v_account_campaign_ids)
      )
      and (
        p_campaign is null
        or ca.campaign_id = p_campaign
        or (ca.campaign_id is null and ca.utm_campaign = p_campaign)
      )
      and (
        (ca.adset_id is not null and ca.adset_id <> '')
        or (ca.utm_content is not null and ca.utm_content <> '')
      )
  ),
  all_s as (
    select id, name from spend_s
    union
    select id, name from events_s
    union
    select id, name from attr_s
  ),
  merged_s as (
    select
      s.id,
      coalesce(nullif(sp.name, ''), nullif(s.name, ''), s.id) as name
    from (
      select id, max(name) as name
      from all_s
      where id is not null and id <> ''
      group by id
    ) s
    left join spend_s sp on sp.id = s.id
    order by name asc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', m.id, 'name', m.name)
      order by m.name asc
    ),
    '[]'::jsonb
  ) into v_adsets
  from merged_s m;

  -- 3. ADS (Selecting a campaign narrows the ad set options; selecting an ad set narrows the ad options)
  with spend_a as (
    select distinct s.ad_id as id, s.ad_name as name
    from public.ad_spend s
    where (v_since_date is null or s.date >= v_since_date)
      and (v_until_date is null or s.date < v_until_date)
      and (p_ad_account_id is null or s.ad_account_id = p_ad_account_id)
      and (
        p_campaign is null
        or s.campaign_id = p_campaign
        or s.campaign_name = p_campaign
      )
      and (
        p_adset is null
        or s.adset_id = p_adset
        or s.adset_name = p_adset
      )
      and s.ad_id is not null and s.ad_id <> ''
  ),
  events_a as (
    select distinct
      coalesce(nullif(e.ad_id, ''), e.utm_term) as id,
      coalesce(nullif(e.utm_term, ''), e.ad_id) as name
    from public.events e
    where (p_since is null or e.created_at >= p_since)
      and (p_until is null or e.created_at < p_until)
      and (p_include_test or e.is_test = false)
      and (
        v_account_campaign_ids is null
        or e.campaign_id = any(v_account_campaign_ids)
      )
      and (
        p_campaign is null
        or e.campaign_id = p_campaign
        or (e.campaign_id is null and e.utm_campaign = p_campaign)
      )
      and (
        p_adset is null
        or e.adset_id = p_adset
        or (e.adset_id is null and e.utm_content = p_adset)
      )
      and (
        (e.ad_id is not null and e.ad_id <> '')
        or (e.utm_term is not null and e.utm_term <> '')
      )
  ),
  attr_a as (
    select distinct
      coalesce(nullif(ca.ad_id, ''), ca.utm_term) as id,
      coalesce(nullif(ca.utm_term, ''), ca.ad_id) as name
    from public.checkout_attribution ca
    where (p_since is null or ca.created_at >= p_since)
      and (p_until is null or ca.created_at < p_until)
      and (p_include_test or ca.is_test = false)
      and (
        v_account_campaign_ids is null
        or ca.campaign_id = any(v_account_campaign_ids)
      )
      and (
        p_campaign is null
        or ca.campaign_id = p_campaign
        or (ca.campaign_id is null and ca.utm_campaign = p_campaign)
      )
      and (
        p_adset is null
        or ca.adset_id = p_adset
        or (ca.adset_id is null and ca.utm_content = p_adset)
      )
      and (
        (ca.ad_id is not null and ca.ad_id <> '')
        or (ca.utm_term is not null and ca.utm_term <> '')
      )
  ),
  all_a as (
    select id, name from spend_a
    union
    select id, name from events_a
    union
    select id, name from attr_a
  ),
  merged_a as (
    select
      a.id,
      coalesce(nullif(sp.name, ''), nullif(a.name, ''), a.id) as name
    from (
      select id, max(name) as name
      from all_a
      where id is not null and id <> ''
      group by id
    ) a
    left join spend_a sp on sp.id = a.id
    order by name asc
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', m.id, 'name', m.name)
      order by m.name asc
    ),
    '[]'::jsonb
  ) into v_ads
  from merged_a m;

  return jsonb_build_object(
    'campaigns', v_campaigns,
    'adsets', v_adsets,
    'ads', v_ads
  );
end;
$$;

revoke all on function public.admin_meta_facets(timestamptz, timestamptz, text, text, text, boolean) from public;
grant execute on function public.admin_meta_facets(timestamptz, timestamptz, text, text, text, boolean) to service_role;

-- ----------------------------------------------------------------------------
-- 2. Update admin_events_filtered to filter by Meta ID columns
-- ----------------------------------------------------------------------------

drop function if exists public.admin_events_filtered(
  timestamptz,
  timestamptz,
  text,
  text,
  text,
  text,
  text,
  text[],
  text,
  boolean,
  text[]
);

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
      or e.visitor_id in (
        select v.visitor_id
        from public.admin_events_first_path_visitors(p_sales_page, p_include_test) v
      )
    )
    and (p_only_visitor_ids is null or e.visitor_id = any (p_only_visitor_ids));
$$;

revoke all on function public.admin_events_filtered(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) from public;
grant execute on function public.admin_events_filtered(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) to service_role;
