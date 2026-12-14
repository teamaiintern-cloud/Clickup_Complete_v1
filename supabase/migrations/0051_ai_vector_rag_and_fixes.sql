-- 0051_ai_vector_rag_and_fixes.sql
-- 1. Enable pgvector + create `public.ai_knowledge_vectors` and hybrid semantic+FTS
--    `match_ai_knowledge` RPC for ClickUp Brain RAG over website + app documentation.
-- 2. Extend `public.task_templates` with rich metadata (category, description, icon,
--    accent_color, is_workspace_shared, updated_at) and complete CRUD RLS policies
--    (Owner/Admin manage all workspace templates; Employees manage their own personal
--    templates and can use all shared workspace templates).
-- 3. Security guarantees:
--    - Zero USING (true) / WITH CHECK (true) policies.
--    - Existing migrations 0001-0050 remain untouched.

-- ---------------------------------------------------------------
-- 1. Supabase pgvector extension & AI Knowledge Vector Database
-- ---------------------------------------------------------------
create extension if not exists vector with schema extensions;

create table if not exists public.ai_knowledge_vectors (
  id uuid primary key default gen_random_uuid(),
  source_type text not null,
  source_path text not null,
  chunk_index integer not null default 0,
  title text not null,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  embedding extensions.vector(768),
  tsv tsvector generated always as (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
  ) stored,
  updated_at timestamptz not null default now(),
  constraint ai_knowledge_vectors_source_type_check
    check (source_type in ('marketing_site', 'app_docs', 'app_feature')),
  constraint ai_knowledge_vectors_title_length
    check (char_length(btrim(title)) between 1 and 240),
  constraint ai_knowledge_vectors_content_length
    check (char_length(btrim(content)) between 10 and 12000),
  constraint ai_knowledge_vectors_unique_chunk
    unique (source_type, source_path, chunk_index)
);

-- Fast HNSW cosine vector index + GIN full-text index for hybrid RAG search
create index if not exists ai_knowledge_vectors_embedding_hnsw_idx
  on public.ai_knowledge_vectors
  using hnsw (embedding extensions.vector_cosine_ops);

create index if not exists ai_knowledge_vectors_tsv_gin_idx
  on public.ai_knowledge_vectors
  using gin (tsv);

create index if not exists ai_knowledge_vectors_source_type_idx
  on public.ai_knowledge_vectors (source_type, updated_at desc);

alter table public.ai_knowledge_vectors enable row level security;

revoke all on table public.ai_knowledge_vectors from public, anon, authenticated;
grant select on table public.ai_knowledge_vectors to authenticated;

drop policy if exists ai_knowledge_vectors_select_auth on public.ai_knowledge_vectors;
create policy ai_knowledge_vectors_select_auth on public.ai_knowledge_vectors
  for select to authenticated
  using (auth.uid() is not null);

-- Hybrid Vector Cosine + Full-Text Search RPC for ClickUp Brain RAG
create or replace function public.match_ai_knowledge(
  p_query_embedding text default null,
  p_query_text text default '',
  p_match_count integer default 6,
  p_source_types text[] default null
)
returns table (
  id uuid,
  source_type text,
  source_path text,
  title text,
  content text,
  metadata jsonb,
  similarity double precision
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_match_count, 6), 15));
  v_vec extensions.vector(768);
  v_tsq tsquery;
  v_clean_query text := btrim(coalesce(p_query_text, ''));
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if p_query_embedding is not null and btrim(p_query_embedding) <> '' then
    begin
      v_vec := p_query_embedding::extensions.vector(768);
    exception when others then
      v_vec := null;
    end;
  end if;

  if v_clean_query <> '' then
    v_tsq := websearch_to_tsquery('english', v_clean_query);
  end if;

  return query
  with scored as (
    select
      k.id,
      k.source_type,
      k.source_path,
      k.title,
      k.content,
      k.metadata,
      case
        when v_vec is not null and k.embedding is not null then
          greatest(0.0::double precision, (1.0 - (k.embedding <=> v_vec))::double precision)
        else 0.0::double precision
      end as vec_score,
      case
        when v_tsq is not null then
          coalesce(ts_rank_cd(k.tsv, v_tsq)::double precision, 0.0::double precision)
        else 0.0::double precision
      end as fts_score
    from public.ai_knowledge_vectors k
    where (p_source_types is null or k.source_type = any(p_source_types))
  )
  select
    s.id,
    s.source_type,
    s.source_path,
    s.title,
    s.content,
    s.metadata,
    -- Hybrid blend: prioritize cosine vector similarity while boosting exact keyword matches
    (s.vec_score * 0.78 + least(1.0::double precision, s.fts_score) * 0.22) as similarity
  from scored s
  where (v_vec is not null and s.vec_score > 0.25)
     or (v_tsq is not null and s.fts_score > 0.0)
     or (v_vec is null and v_tsq is null)
  order by similarity desc, s.title asc
  limit v_limit;
end;
$$;

revoke all on function public.match_ai_knowledge(text, text, integer, text[]) from public, anon, authenticated;
grant execute on function public.match_ai_knowledge(text, text, integer, text[]) to authenticated;

-- ---------------------------------------------------------------
-- 2. Upgrade public.task_templates schema & complete RBAC RLS
-- ---------------------------------------------------------------
alter table public.task_templates
  add column if not exists description text not null default '',
  add column if not exists category text not null default 'Custom',
  add column if not exists icon text not null default 'clipboard',
  add column if not exists accent_color text not null default '#7b68ee',
  add column if not exists is_workspace_shared boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

grant select, insert, update, delete on table public.task_templates to authenticated;

drop policy if exists task_templates_select on public.task_templates;
create policy task_templates_select on public.task_templates
  for select to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (is_workspace_shared = true or created_by = auth.uid() or public.is_workspace_admin(workspace_id))
  );

drop policy if exists task_templates_insert on public.task_templates;
create policy task_templates_insert on public.task_templates
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and workspace_id in (select public.current_workspace_ids())
    and public.can_write_workspace(workspace_id)
    and (is_workspace_shared = false or public.is_workspace_admin(workspace_id) or public.can_write_workspace(workspace_id))
  );

drop policy if exists task_templates_update on public.task_templates;
create policy task_templates_update on public.task_templates
  for update to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (public.is_workspace_admin(workspace_id) or created_by = auth.uid())
  )
  with check (
    workspace_id in (select public.current_workspace_ids())
    and (public.is_workspace_admin(workspace_id) or created_by = auth.uid())
  );

drop policy if exists task_templates_delete on public.task_templates;
create policy task_templates_delete on public.task_templates
  for delete to authenticated
  using (
    workspace_id in (select public.current_workspace_ids())
    and (public.is_workspace_admin(workspace_id) or created_by = auth.uid())
  );
