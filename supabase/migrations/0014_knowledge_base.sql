-- ============================================================================
-- 0014_knowledge_base.sql
--
-- Support-chatbot knowledge base: markdown docs chunked and embedded
-- (Gemini gemini-embedding-2, 1536 dims) for retrieval-augmented answers.
-- Modeled on 100k Shortcut's knowledge_base_chunks + search_knowledge_base().
--
-- Global content (not per-customer). Service-role only — no authenticated
-- policies (same pattern as public.events / public.products).
--
-- Apply in the Supabase SQL Editor after review. Do not run from the app.
-- ============================================================================

create extension if not exists vector with schema extensions;

create table public.knowledge_base_chunks (
  id uuid primary key default gen_random_uuid(),

  source_file text not null,
  section_slug text not null,
  section_heading text not null,
  chunk_index integer not null default 0,
  content text not null,
  content_hash text not null,

  embedding extensions.vector(1536),
  embedding_model text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint knowledge_base_chunks_source_section_chunk_key
    unique (source_file, section_slug, chunk_index)
);

comment on table public.knowledge_base_chunks is
  'Embedded H2 sections from knowledge/*.md for the members support '
  'chatbot. Global, service-role only — not per-customer.';

create index knowledge_base_chunks_embedding_hnsw_idx
  on public.knowledge_base_chunks
  using hnsw (embedding vector_cosine_ops);

create index knowledge_base_chunks_source_file_idx
  on public.knowledge_base_chunks (source_file);

create trigger set_updated_at
  before update on public.knowledge_base_chunks
  for each row
  execute function public.set_updated_at();

create or replace function public.search_knowledge_base(
  p_query_embedding extensions.vector(1536),
  p_limit integer default 6,
  p_min_similarity double precision default 0.28
)
returns table (
  id uuid,
  source_file text,
  section_heading text,
  content text,
  similarity double precision
)
language sql
stable
as $$
  select
    k.id,
    k.source_file,
    k.section_heading,
    k.content,
    greatest(0::double precision, 1 - (k.embedding <=> p_query_embedding)) as similarity
  from public.knowledge_base_chunks k
  where k.embedding is not null
    and p_query_embedding is not null
    and greatest(0::double precision, 1 - (k.embedding <=> p_query_embedding))
      >= p_min_similarity
  order by k.embedding <=> p_query_embedding asc
  limit greatest(coalesce(p_limit, 6), 1);
$$;

comment on function public.search_knowledge_base is
  'Cosine similarity search over knowledge_base_chunks embeddings '
  '(service-role / server only).';

alter table public.knowledge_base_chunks enable row level security;

-- No authenticated policies: RLS stays on with zero grants for
-- authenticated/anon. Service role bypasses RLS for ingest + search.

grant select, insert, update, delete on public.knowledge_base_chunks
  to service_role;
grant execute on function public.search_knowledge_base(
  extensions.vector(1536),
  integer,
  double precision
) to service_role;
