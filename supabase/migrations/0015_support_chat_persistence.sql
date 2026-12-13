-- ============================================================================
-- 0015_support_chat_persistence.sql
--
-- Support chatbot Stage 3: persist support chat conversations and
-- per-turn messages for members. Server (service role) only — members
-- never read or write these tables from the browser (same lock pattern
-- as public.events / public.knowledge_base_chunks).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create table public.support_conversations (
  id uuid primary key default gen_random_uuid(),

  customer_id uuid not null
    references public.customers (id) on delete cascade,

  -- Room for a future admin review / close workflow. Stage 3 only uses
  -- 'open'; other values are reserved.
  status text not null default 'open'
    check (status in ('open', 'closed', 'needs_review')),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.support_conversations is
  'One support chat session per row, owned by a customer. '
  'Service-role only — loaded/written by /api/support-chat*.';

create index support_conversations_customer_updated_idx
  on public.support_conversations (customer_id, updated_at desc);

create trigger set_updated_at
  before update on public.support_conversations
  for each row
  execute function public.set_updated_at();

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),

  conversation_id uuid not null
    references public.support_conversations (id) on delete cascade,

  role text not null
    check (role in ('user', 'assistant')),

  content text not null,

  created_at timestamptz not null default now()
);

comment on table public.support_messages is
  'One user or assistant turn in a support_conversations session. '
  'Service-role only.';

create index support_messages_conversation_created_idx
  on public.support_messages (conversation_id, created_at asc);

alter table public.support_conversations enable row level security;
alter table public.support_messages enable row level security;

-- No authenticated/anon policies: RLS on + zero policies = fully locked.
-- Service role bypasses RLS for server routes.

grant select, insert, update, delete on public.support_conversations
  to service_role;
grant select, insert, update, delete on public.support_messages
  to service_role;
