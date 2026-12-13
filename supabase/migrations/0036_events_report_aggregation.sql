-- ============================================================================
-- 0036_events_report_aggregation.sql
--
-- Database aggregation for /admin/events: distinct-visitor counts, facet
-- lists, purchase-session→visitor map, customer→visitor map, and buyer
-- action membership. Replaces the in-memory 20k-row scan.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists events_event_name_created_at_visitor_idx
  on public.events (event_name, created_at, visitor_id);

create index if not exists events_page_view_first_path_idx
  on public.events (visitor_id, created_at, id)
  where event_name = 'page_view' and page_path is not null;

create index if not exists events_is_test_false_created_at_idx
  on public.events (created_at)
  where is_test = false;

create index if not exists events_customer_id_created_at_idx
  on public.events (customer_id, created_at, id)
  where customer_id is not null;

create index if not exists events_utm_source_idx
  on public.events (utm_source)
  where utm_source is not null;

create index if not exists events_utm_campaign_idx
  on public.events (utm_campaign)
  where utm_campaign is not null;

create index if not exists events_utm_content_idx
  on public.events (utm_content)
  where utm_content is not null;

create index if not exists events_utm_term_idx
  on public.events (utm_term)
  where utm_term is not null;

create index if not exists events_metadata_gin_idx
  on public.events using gin (metadata jsonb_path_ops);

create index if not exists events_meta_token_idx
  on public.events ((metadata ->> 'token'))
  where event_name in (
    'vsl_unmuted',
    'vsl_completed',
    'vsl_milestone',
    'vsl_muted_milestone',
    'upsell_viewed'
  );

create index if not exists events_meta_section_idx
  on public.events ((metadata ->> 'section'))
  where event_name = 'section_viewed';

create index if not exists events_meta_control_idx
  on public.events ((metadata ->> 'control'))
  where event_name = 'buy_clicked';

create index if not exists events_pixel_pageview_sent_idx
  on public.events ((metadata -> 'pageview_sent'))
  where event_name = 'pixel_status';

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.admin_events_meta_text(
  p_metadata jsonb,
  p_key text
)
returns text
language sql
immutable
as $$
  select case
    when p_metadata is null then null
    when jsonb_typeof(p_metadata -> p_key) = 'string' then
      nullif(p_metadata ->> p_key, '')
    when jsonb_typeof(p_metadata -> p_key) = 'number' then
      (p_metadata ->> p_key)
    else null
  end;
$$;

create or replace function public.admin_events_percent_text(p_metadata jsonb)
returns text
language sql
immutable
as $$
  select case
    when p_metadata is null then null
    when jsonb_typeof(p_metadata -> 'percent') = 'number' then
      regexp_replace(p_metadata ->> 'percent', '\.0+$', '')
    when jsonb_typeof(p_metadata -> 'percent') = 'string'
      and btrim(p_metadata ->> 'percent') ~ '^-?[0-9]+(\.[0-9]+)?$' then
      regexp_replace(btrim(p_metadata ->> 'percent'), '\.0+$', '')
    else null
  end;
$$;

create or replace function public.admin_events_upsell_token(
  p_metadata jsonb,
  p_product_key_tokens jsonb
)
returns text
language sql
immutable
as $$
  select coalesce(
    public.admin_events_meta_text(p_metadata, 'token'),
    public.admin_events_meta_text(
      p_product_key_tokens,
      public.admin_events_meta_text(p_metadata, 'product_key')
    )
  );
$$;

create or replace function public.admin_events_first_path_visitors(
  p_sales_page text,
  p_include_test boolean
)
returns table (visitor_id text)
language sql
stable
as $$
  select s.visitor_id
  from (
    select distinct on (e.visitor_id)
      e.visitor_id,
      e.page_path
    from public.events e
    where e.event_name = 'page_view'
      and e.page_path is not null
      and e.visitor_id is not null
      and e.visitor_id <> ''
      and (p_include_test or e.is_test = false)
    order by e.visitor_id, e.created_at asc, e.id asc
  ) s
  where p_sales_page is null or s.page_path = p_sales_page;
$$;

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
  p_only_visitor_ids text[]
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
    and (p_utm_campaign is null or e.utm_campaign = p_utm_campaign)
    and (p_utm_content is null or e.utm_content = p_utm_content)
    and (p_utm_term is null or e.utm_term = p_utm_term)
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

create or replace function public.admin_events_action_visitors(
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
  p_sales_page_paths text[],
  p_product_key_tokens jsonb,
  p_only_visitor_ids text[]
)
returns table (action_id text, visitor_id text)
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
      p_only_visitor_ids
    )
  ),
  visited as (
    select distinct b.visitor_id
    from base b
    where b.event_name = 'page_view'
      and b.page_path = any (p_sales_page_paths)
  ),
  unmuted as (
    select distinct b.visitor_id
    from base b
    where b.event_name = 'vsl_unmuted'
      and public.admin_events_meta_text(b.metadata, 'token') is null
  ),
  named as (
    select 'visited'::text as action_id, v.visitor_id from visited v
    union
    select 'section_top', v.visitor_id from visited v
    union
    select 'not_unmuted', v.visitor_id
    from visited v
    where not exists (
      select 1 from unmuted u where u.visitor_id = v.visitor_id
    )
    union
    select 'pixel_fired', b.visitor_id
    from base b
    where b.event_name = 'pixel_status'
      and b.metadata -> 'pageview_sent' = 'true'::jsonb
    union
    select 'unmuted', u.visitor_id from unmuted u
    union
    select 'completed', b.visitor_id
    from base b
    where b.event_name = 'vsl_completed'
      and public.admin_events_meta_text(b.metadata, 'token') is null
    union
    select
      'vsl_milestone_' || public.admin_events_percent_text(b.metadata)
        || coalesce('_' || public.admin_events_meta_text(b.metadata, 'embed_id'), ''),
      b.visitor_id
    from base b
    where b.event_name = 'vsl_milestone'
      and public.admin_events_meta_text(b.metadata, 'token') is null
      and public.admin_events_percent_text(b.metadata) is not null
    union
    select
      'vsl_muted_milestone_' || public.admin_events_percent_text(b.metadata)
        || coalesce('_' || public.admin_events_meta_text(b.metadata, 'embed_id'), ''),
      b.visitor_id
    from base b
    where b.event_name = 'vsl_muted_milestone'
      and public.admin_events_meta_text(b.metadata, 'token') is null
      and public.admin_events_percent_text(b.metadata) is not null
    union
    select 'section_' || public.admin_events_meta_text(b.metadata, 'section'), b.visitor_id
    from base b
    where b.event_name = 'section_viewed'
      and public.admin_events_meta_text(b.metadata, 'section') is not null
    union
    select 'buy_' || public.admin_events_meta_text(b.metadata, 'control'), b.visitor_id
    from base b
    where b.event_name = 'buy_clicked'
      and public.admin_events_meta_text(b.metadata, 'control') in (
        'offer_card', 'final_cta', 'sticky_bar'
      )
    union
    select 'comments_opened', b.visitor_id from base b where b.event_name = 'comments_opened'
    union
    select 'comments_scrolled', b.visitor_id from base b where b.event_name = 'comments_scrolled'
    union
    select 'comments_sorted', b.visitor_id from base b where b.event_name = 'comments_sorted'
    union
    select 'comment_input_focused', b.visitor_id from base b where b.event_name = 'comment_input_focused'
    union
    select 'comment_posted', b.visitor_id from base b where b.event_name = 'comment_posted'
    union
    select 'comment_reaction', b.visitor_id from base b where b.event_name = 'comment_reaction'
    union
    select 'checkout_reached', b.visitor_id
    from base b
    where b.event_name in ('checkout_gate_viewed', 'checkout_viewed')
    union
    select
      'order_' || public.admin_events_upsell_token(b.metadata, p_product_key_tokens) || '_viewed',
      b.visitor_id
    from base b
    where b.event_name = 'upsell_viewed'
      and public.admin_events_upsell_token(b.metadata, p_product_key_tokens) is not null
    union
    select
      'order_' || public.admin_events_meta_text(b.metadata, 'token') || '_unmuted',
      b.visitor_id
    from base b
    where b.event_name = 'vsl_unmuted'
      and public.admin_events_meta_text(b.metadata, 'token') is not null
    union
    select
      'order_' || public.admin_events_meta_text(b.metadata, 'token') || '_completed',
      b.visitor_id
    from base b
    where b.event_name = 'vsl_completed'
      and public.admin_events_meta_text(b.metadata, 'token') is not null
    union
    select
      'order_' || public.admin_events_meta_text(b.metadata, 'token')
        || '_vsl_milestone_' || public.admin_events_percent_text(b.metadata)
        || coalesce('_' || public.admin_events_meta_text(b.metadata, 'embed_id'), ''),
      b.visitor_id
    from base b
    where b.event_name = 'vsl_milestone'
      and public.admin_events_meta_text(b.metadata, 'token') is not null
      and public.admin_events_percent_text(b.metadata) is not null
    union
    select
      'order_' || public.admin_events_meta_text(b.metadata, 'token')
        || '_vsl_muted_milestone_' || public.admin_events_percent_text(b.metadata)
        || coalesce('_' || public.admin_events_meta_text(b.metadata, 'embed_id'), ''),
      b.visitor_id
    from base b
    where b.event_name = 'vsl_muted_milestone'
      and public.admin_events_meta_text(b.metadata, 'token') is not null
      and public.admin_events_percent_text(b.metadata) is not null
  ),
  order_not_unmuted as (
    select
      replace(v.action_id, '_viewed', '_not_unmuted') as action_id,
      v.visitor_id
    from named v
    where v.action_id like 'order_%_viewed'
      and not exists (
        select 1
        from named u
        where u.action_id = replace(v.action_id, '_viewed', '_unmuted')
          and u.visitor_id = v.visitor_id
      )
  )
  select n.action_id, n.visitor_id from named n
  union
  select o.action_id, o.visitor_id from order_not_unmuted o;
$$;

-- One-row jsonb blob so PostgREST's 1000-row cap cannot truncate the report.
create or replace function public.admin_events_report_aggregate(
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
  p_sales_page_paths text[],
  p_product_key_tokens jsonb
)
returns jsonb
language sql
stable
as $$
  with actions as (
    select *
    from public.admin_events_action_visitors(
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
      p_sales_page_paths,
      p_product_key_tokens,
      null
    )
  ),
  counts as (
    select coalesce(
      jsonb_object_agg(s.action_id, s.people),
      '{}'::jsonb
    ) as obj
    from (
      select a.action_id, count(distinct a.visitor_id)::bigint as people
      from actions a
      group by a.action_id
    ) s
  ),
  embeds as (
    select
      coalesce(
        jsonb_agg(distinct public.admin_events_meta_text(b.metadata, 'embed_id'))
          filter (where public.admin_events_meta_text(b.metadata, 'embed_id') is not null),
        '[]'::jsonb
      ) as named,
      bool_or(public.admin_events_meta_text(b.metadata, 'embed_id') is null) as include_null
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
    ) b
    where b.event_name in ('vsl_milestone', 'vsl_muted_milestone')
      and public.admin_events_meta_text(b.metadata, 'token') is null
  ),
  sessions as (
    select coalesce(jsonb_object_agg(s.sid, s.visitor_id), '{}'::jsonb) as obj
    from (
      select distinct on (sid)
        sid,
        visitor_id
      from (
        select
          coalesce(
            public.admin_events_meta_text(b.metadata, 'checkout_session_id'),
            public.admin_events_meta_text(b.metadata, 'origin_checkout_session_id')
          ) as sid,
          b.visitor_id,
          b.created_at,
          b.id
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
        ) b
        where b.event_name = 'purchase_completed'
      ) x
      where x.sid is not null
      order by x.sid, x.created_at desc, x.id desc
    ) s
  ),
  customers as (
    select coalesce(jsonb_object_agg(s.customer_id::text, s.visitor_id), '{}'::jsonb) as obj
    from (
      select distinct on (b.customer_id)
        b.customer_id,
        b.visitor_id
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
      ) b
      where b.customer_id is not null
      order by b.customer_id, b.created_at asc, b.id asc
    ) s
  )
  select jsonb_build_object(
    'counts', (select obj from counts),
    'sales_embeds', coalesce((select named from embeds), '[]'::jsonb),
    'sales_embeds_include_null', coalesce((select include_null from embeds), false),
    'sessions', (select obj from sessions),
    'customers', (select obj from customers)
  );
$$;

create or replace function public.admin_events_report_buyer_actions(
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
  p_sales_page_paths text[],
  p_product_key_tokens jsonb,
  p_visitor_ids text[]
)
returns jsonb
language sql
stable
as $$
  select case
    when p_visitor_ids is null or cardinality(p_visitor_ids) = 0 then '{}'::jsonb
    else coalesce(
      (
        select jsonb_object_agg(s.action_id, s.visitors)
        from (
          select
            a.action_id,
            jsonb_agg(distinct a.visitor_id) as visitors
          from public.admin_events_action_visitors(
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
            p_sales_page_paths,
            p_product_key_tokens,
            p_visitor_ids
          ) a
          group by a.action_id
        ) s
      ),
      '{}'::jsonb
    )
  end;
$$;

create or replace function public.admin_events_map_customers(
  p_customer_ids uuid[],
  p_include_test boolean
)
returns jsonb
language sql
stable
as $$
  select case
    when p_customer_ids is null or cardinality(p_customer_ids) = 0 then '{}'::jsonb
    else coalesce(
      (
        select jsonb_object_agg(s.customer_id::text, s.visitor_id)
        from (
          select distinct on (e.customer_id)
            e.customer_id,
            e.visitor_id
          from public.events e
          where e.customer_id = any (p_customer_ids)
            and e.visitor_id is not null
            and e.visitor_id <> ''
            and (p_include_test or e.is_test = false)
          order by e.customer_id, e.created_at asc, e.id asc
        ) s
      ),
      '{}'::jsonb
    )
  end;
$$;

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
      jsonb_agg(distinct s.page_path order by s.page_path),
      '[]'::jsonb
    ) as arr
    from (
      select distinct on (e.visitor_id)
        e.page_path
      from public.events e
      where e.event_name = 'page_view'
        and e.page_path is not null
        and e.visitor_id is not null
        and e.visitor_id <> ''
        and (p_include_test or e.is_test = false)
      order by e.visitor_id, e.created_at asc, e.id asc
    ) s
  )
  select jsonb_build_object(
    'sources', (select arr from sources),
    'campaigns', (select arr from campaigns),
    'adsets', (select arr from adsets),
    'ads', (select arr from ads),
    'sales_pages', (select arr from sales_pages)
  );
$$;

revoke all on function public.admin_events_meta_text(jsonb, text) from public;
revoke all on function public.admin_events_percent_text(jsonb) from public;
revoke all on function public.admin_events_upsell_token(jsonb, jsonb) from public;
revoke all on function public.admin_events_first_path_visitors(text, boolean) from public;
revoke all on function public.admin_events_filtered(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) from public;
revoke all on function public.admin_events_action_visitors(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[], jsonb, text[]) from public;
revoke all on function public.admin_events_report_aggregate(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[], jsonb) from public;
revoke all on function public.admin_events_report_buyer_actions(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[], jsonb, text[]) from public;
revoke all on function public.admin_events_map_customers(uuid[], boolean) from public;
revoke all on function public.admin_events_report_facets(boolean) from public;

grant execute on function public.admin_events_meta_text(jsonb, text) to service_role;
grant execute on function public.admin_events_percent_text(jsonb) to service_role;
grant execute on function public.admin_events_upsell_token(jsonb, jsonb) to service_role;
grant execute on function public.admin_events_first_path_visitors(text, boolean) to service_role;
grant execute on function public.admin_events_filtered(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[]) to service_role;
grant execute on function public.admin_events_action_visitors(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[], jsonb, text[]) to service_role;
grant execute on function public.admin_events_report_aggregate(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[], jsonb) to service_role;
grant execute on function public.admin_events_report_buyer_actions(timestamptz, timestamptz, text, text, text, text, text, text[], text, boolean, text[], jsonb, text[]) to service_role;
grant execute on function public.admin_events_map_customers(uuid[], boolean) to service_role;
grant execute on function public.admin_events_report_facets(boolean) to service_role;
