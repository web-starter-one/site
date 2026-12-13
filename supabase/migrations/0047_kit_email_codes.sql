-- KIT-006: when the site last emailed a sign-in code to a customer.
-- Service role only. One row per customer.
create table if not exists public.kit_email_codes (
  customer_id uuid primary key references public.customers (id) on delete cascade,
  sent_at timestamptz not null default now()
);

alter table public.kit_email_codes enable row level security;
revoke all on public.kit_email_codes from anon, authenticated;
grant select, insert, update, delete on public.kit_email_codes to service_role;
