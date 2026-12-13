-- Migration 0045: Silky Milk Secret V2 becomes the live sales page.
-- Inserts the matching history row used for spend attribution when an ad
-- has spend on a day but no stamped visitors.

insert into public.sales_page_active_versions (start_date, stamp)
values ('2026-09-19', 'silky-milk-secret:v2')
on conflict (start_date) do update set stamp = excluded.stamp;
