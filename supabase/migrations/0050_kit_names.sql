-- KIT-031: the kit's own names in what a database already holds.
--
-- The product keys and the stamp of the sales page version carried the
-- names of the products of the site this kit was made from. The code now
-- uses the kit's own: main-product, order-bump, upsell-1, upsell-2, app,
-- app-pro, and the stamp "main-product:v1". This file brings a database
-- in line. A new database holds only the seeded stamps and the report
-- functions; an older one may also hold products, events and attribution.

-- 1. The product keys.
update public.products
set key = case key
    when 'silky-milk-secret' then 'main-product'
    when 'latte-art-shortcut' then 'order-bump'
    when 'cappuccino-method' then 'upsell-1'
    when 'coffee-playbook' then 'upsell-2'
    when 'fire-app-pro' then 'app-pro'
    when 'fire-app' then 'app'
  end
where key in (
  'silky-milk-secret', 'latte-art-shortcut', 'cappuccino-method',
  'coffee-playbook', 'fire-app-pro', 'fire-app'
);

-- 2. The stamp of the sales page version, wherever one is stored.
update public.events
set sales_page_version = 'main-product:' || substr(sales_page_version, length('silky-milk-secret:') + 1)
where sales_page_version like 'silky-milk-secret:%';

update public.checkout_attribution
set sales_page_version = 'main-product:' || substr(sales_page_version, length('silky-milk-secret:') + 1)
where sales_page_version like 'silky-milk-secret:%';

update public.sales_page_active_versions
set stamp = 'main-product:' || substr(stamp, length('silky-milk-secret:') + 1)
where stamp like 'silky-milk-secret:%';

-- 3. The kit shows version 1 of the sales page. The row that said version 2
-- went live on 2026-09-19 belonged to the site the kit was made from.
delete from public.sales_page_active_versions
where start_date = date '2026-09-19'
  and stamp = 'main-product:v2';

-- 4. Keys and stamps inside the details of recorded events.
update public.events
set metadata = replace(replace(replace(replace(replace(replace(replace(
      metadata::text,
      '"silky-milk-secret:', '"main-product:'),
      '"silky-milk-secret"', '"main-product"'),
      '"latte-art-shortcut"', '"order-bump"'),
      '"cappuccino-method"', '"upsell-1"'),
      '"coffee-playbook"', '"upsell-2"'),
      '"fire-app-pro"', '"app-pro"'),
      '"fire-app"', '"app"')::jsonb
where metadata::text ~ '"(silky-milk-secret|latte-art-shortcut|cappuccino-method|coffee-playbook|fire-app-pro|fire-app)[":]';

-- 5. The report functions fall back to the stamp of version 1 for a row
-- without one. Each function that names the old stamp is replaced by
-- itself with the new stamp; nothing else in it changes.
do $$
declare
  fn record;
begin
  for fn in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosrc like '%silky-milk-secret%'
  loop
    execute replace(pg_get_functiondef(fn.oid), 'silky-milk-secret', 'main-product');
  end loop;
end
$$;
