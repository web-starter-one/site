-- Migration 0044: sales_page_version_spend_allocation
-- Allocates daily ad_spend per ad across sales page versions in proportion
-- to distinct ad visitors (sales-page page_view events carrying that ad_id).
-- If an ad has spend on a day but no stamped visitors that day, attributes that
-- spend to the version that was active on that day.

create table if not exists public.sales_page_active_versions (
  start_date date primary key,
  stamp text not null
);

comment on table public.sales_page_active_versions is
  'Dated list of active sales page versions for spend attribution when an ad has no visitors.';

insert into public.sales_page_active_versions (start_date, stamp)
values ('2020-01-01', 'silky-milk-secret:v1')
on conflict (start_date) do update set stamp = excluded.stamp;

create or replace function public.active_sales_page_version(p_date date)
returns text
language sql
stable
as $$
  select coalesce(
    (
      select stamp
      from public.sales_page_active_versions
      where start_date <= p_date
      order by start_date desc
      limit 1
    ),
    'silky-milk-secret:v1'
  );
$$;

revoke all on function public.active_sales_page_version(date) from public;
grant execute on function public.active_sales_page_version(date) to service_role;

-- 1. Detailed rows with allocated spend per ad and day
create or replace function public.admin_allocated_ad_spend(
  p_since timestamptz default null,
  p_until timestamptz default null,
  p_sales_page text default null,
  p_include_test boolean default false,
  p_ad_account_id text default null,
  p_campaign text default null,
  p_adset text default null,
  p_ad text default null
)
returns table (
  date date,
  ad_account_id text,
  campaign_id text,
  campaign_name text,
  adset_id text,
  adset_name text,
  ad_id text,
  ad_name text,
  spend numeric,
  impressions integer,
  clicks integer,
  effective_status text
)
language plpgsql
stable
security definer
as $$
declare
  v_since_date date;
  v_until_date date;
begin
  if p_since is not null then
    v_since_date := (p_since at time zone 'America/New_York')::date;
  end if;
  if p_until is not null then
    v_until_date := (p_until at time zone 'America/New_York')::date;
  end if;

  return query
  with ad_visitors as (
    select
      (e.created_at at time zone 'America/New_York')::date as event_date,
      e.ad_id,
      coalesce(e.sales_page_version, 'silky-milk-secret:v1') as spv,
      count(distinct e.visitor_id) as visitor_count
    from public.events e
    where e.event_name = 'page_view'
      and e.page_path in ('/', '/milk-foaming-secret')
      and e.ad_id is not null
      and e.ad_id <> ''
      and e.visitor_id is not null
      and e.visitor_id <> ''
      and (p_include_test or e.is_test = false)
      and (p_since is null or e.created_at >= p_since - interval '2 days')
      and (p_until is null or e.created_at < p_until + interval '2 days')
      and (v_since_date is null or (e.created_at at time zone 'America/New_York')::date >= v_since_date)
      and (v_until_date is null or (e.created_at at time zone 'America/New_York')::date < v_until_date)
    group by 1, 2, 3
  ),
  day_ad_totals as (
    select
      av.event_date,
      av.ad_id,
      sum(av.visitor_count) as total_visitors
    from ad_visitors av
    group by 1, 2
  )
  select
    s.date,
    s.ad_account_id,
    s.campaign_id,
    s.campaign_name,
    s.adset_id,
    s.adset_name,
    s.ad_id,
    s.ad_name,
    case
      when p_sales_page is null then s.spend
      when coalesce(dt.total_visitors, 0) > 0 then
        (s.spend * (coalesce(av.visitor_count, 0)::numeric / dt.total_visitors::numeric))
      when public.active_sales_page_version(s.date) = p_sales_page then s.spend
      else 0::numeric
    end as spend,
    s.impressions,
    s.clicks,
    s.effective_status
  from public.ad_spend s
  left join day_ad_totals dt
    on dt.event_date = s.date
   and dt.ad_id = s.ad_id
  left join ad_visitors av
    on av.event_date = s.date
   and av.ad_id = s.ad_id
   and av.spv = p_sales_page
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
    and (
      p_ad is null
      or s.ad_id = p_ad
      or s.ad_name = p_ad
    );
end;
$$;

revoke all on function public.admin_allocated_ad_spend(timestamptz, timestamptz, text, boolean, text, text, text, text) from public;
grant execute on function public.admin_allocated_ad_spend(timestamptz, timestamptz, text, boolean, text, text, text, text) to service_role;

-- 2. Sum of allocated spend for a filter selection
create or replace function public.admin_sum_allocated_ad_spend(
  p_since timestamptz default null,
  p_until timestamptz default null,
  p_sales_page text default null,
  p_include_test boolean default false,
  p_ad_account_id text default null,
  p_campaign text default null,
  p_adset text default null,
  p_ad text default null
)
returns numeric
language plpgsql
stable
security definer
as $$
declare
  v_total numeric;
begin
  select coalesce(sum(spend), 0)
  into v_total
  from public.admin_allocated_ad_spend(
    p_since,
    p_until,
    p_sales_page,
    p_include_test,
    p_ad_account_id,
    p_campaign,
    p_adset,
    p_ad
  );
  return v_total;
end;
$$;

revoke all on function public.admin_sum_allocated_ad_spend(timestamptz, timestamptz, text, boolean, text, text, text, text) from public;
grant execute on function public.admin_sum_allocated_ad_spend(timestamptz, timestamptz, text, boolean, text, text, text, text) to service_role;

-- 3. Sum of allocated spend grouped by ad_account_id
create or replace function public.admin_sum_allocated_ad_spend_by_account(
  p_since timestamptz default null,
  p_until timestamptz default null,
  p_sales_page text default null,
  p_include_test boolean default false,
  p_campaign text default null,
  p_adset text default null,
  p_ad text default null
)
returns table (
  ad_account_id text,
  spend numeric
)
language plpgsql
stable
security definer
as $$
begin
  return query
  select
    a.ad_account_id,
    coalesce(sum(a.spend), 0) as spend
  from public.admin_allocated_ad_spend(
    p_since,
    p_until,
    p_sales_page,
    p_include_test,
    null,
    p_campaign,
    p_adset,
    p_ad
  ) a
  group by a.ad_account_id;
end;
$$;

revoke all on function public.admin_sum_allocated_ad_spend_by_account(timestamptz, timestamptz, text, boolean, text, text, text) from public;
grant execute on function public.admin_sum_allocated_ad_spend_by_account(timestamptz, timestamptz, text, boolean, text, text, text) to service_role;
