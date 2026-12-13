-- KIT-023 (J49): the checkout is one page and takes an order without a
-- sign-in. This table records which account a paid checkout belongs to
-- when the buyer was not signed in, once the account is found or made
-- from the purchase's email.
--
-- account_created: the account was made by this purchase. Only then may
-- the buyer be let in straight after paying.
-- signed_in_at: set the one time the buyer is let in from this purchase.

create table if not exists public.kit_checkout_buyers (
  stripe_checkout_session_id text primary key,
  customer_id uuid not null references public.customers (id) on delete cascade,
  account_created boolean not null default false,
  signed_in_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists kit_checkout_buyers_customer_id_idx
  on public.kit_checkout_buyers (customer_id);

alter table public.kit_checkout_buyers enable row level security;
revoke all on public.kit_checkout_buyers from anon, authenticated;
grant select, insert, update, delete on public.kit_checkout_buyers to service_role;
