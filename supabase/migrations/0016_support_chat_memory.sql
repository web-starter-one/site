-- ============================================================================
-- 0016_support_chat_memory.sql
--
-- Support-chat conversation memory: embed past support_messages so the
-- chatbot can retrieve a member's own prior turns by semantic similarity
-- (same Gemini gemini-embedding-2 / 1536-dim setup as 0014_knowledge_base).
--
-- Service-role only — search is called from server routes. The search
-- function hard-filters by customer_id so one member never sees another's
-- messages.
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create extension if not exists vector with schema extensions;

-- Existing rows stay null until backfilled / re-embedded by the app.
alter table public.support_messages
  add column if not exists embedding extensions.vector(1536);

alter table public.support_messages
  add column if not exists embedding_model text;

comment on column public.support_messages.embedding is
  'Gemini gemini-embedding-2 vector (1536 dims) for per-member chat memory '
  'search. Null until embedded.';

create index if not exists support_messages_embedding_hnsw_idx
  on public.support_messages
  using hnsw (embedding vector_cosine_ops);

create or replace function public.search_support_chat_memory(
  p_query_embedding extensions.vector(1536),
  p_customer_id uuid,
  p_match_count integer default 6,
  p_exclude_conversation_id uuid default null,
  p_min_similarity double precision default 0.28
)
returns table (
  id uuid,
  role text,
  content text,
  similarity double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    m.id,
    m.role,
    m.content,
    greatest(0::double precision, 1 - (m.embedding <=> p_query_embedding)) as similarity
  from public.support_messages m
  inner join public.support_conversations c
    on c.id = m.conversation_id
  where c.customer_id = p_customer_id
    and m.embedding is not null
    and p_query_embedding is not null
    and p_customer_id is not null
    and (p_exclude_conversation_id is null or m.conversation_id <> p_exclude_conversation_id)
    and greatest(0::double precision, 1 - (m.embedding <=> p_query_embedding))
      >= p_min_similarity
  order by m.embedding <=> p_query_embedding asc
  limit greatest(coalesce(p_match_count, 6), 1);
$$;

comment on function public.search_support_chat_memory is
  'Cosine similarity search over a single member''s support_messages '
  '(service-role / server only). Always filtered by p_customer_id; '
  'optionally excludes p_exclude_conversation_id (the current thread).';

-- RLS on support_messages / support_conversations stays as in 0015
-- (enabled, no authenticated policies). Grant execute to service_role only.

grant execute on function public.search_support_chat_memory(
  extensions.vector(1536),
  uuid,
  integer,
  uuid,
  double precision
) to service_role;
