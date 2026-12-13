-- KIT-012 (J39): a site starts with no split test. The test that
-- 0022_split_tests.sql puts in belonged to the site this kit was made from.
-- Its assignments go with it (on delete cascade).
delete from public.split_tests where key = 'bump-order';
