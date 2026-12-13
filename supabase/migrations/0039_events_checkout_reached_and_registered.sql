-- ============================================================================
-- 0039_events_checkout_reached_and_registered.sql
--
-- Events report: Reached checkout = checkout_viewed only (card form).
-- Registered = the same event the dashboard funnel uses for Registered
-- (checkout_viewed). checkout_gate_viewed is no longer an events-report
-- action. Dashboard funnel RPCs are unchanged (they never used this
-- function).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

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
    select 'registered', b.visitor_id
    from base b
    where b.event_name = 'checkout_viewed'
    union
    select 'checkout_reached', b.visitor_id
    from base b
    where b.event_name = 'checkout_viewed'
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
