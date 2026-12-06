create extension if not exists vector;

create table if not exists public.subjects (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    name text not null,
    exam_date date,
    created_at timestamptz not null default now()
);

create table if not exists public.sources (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    file_name text not null,
    file_type text not null check (file_type in ('pdf', 'txt', 'md', 'image', 'paste')),
    storage_path text,
    status text not null default 'uploaded'
        check (status in ('uploaded', 'processing', 'ready', 'failed')),
    error_message text,
    page_count integer,
    created_at timestamptz not null default now()
);

create table if not exists public.topics (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    name text not null,
    unique (subject_id, name)
);

create table if not exists public.chunks (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    source_id uuid not null references public.sources(id) on delete cascade,
    topic_id uuid references public.topics(id) on delete set null,
    chunk_index integer not null,
    page_number integer,
    chunk_text text not null,
    embedding vector(768),
    fts tsvector generated always as (to_tsvector('english', chunk_text)) stored
);

create index if not exists chunks_embedding_hnsw_idx
    on public.chunks using hnsw (embedding vector_cosine_ops);
create index if not exists chunks_fts_gin_idx
    on public.chunks using gin (fts);
create index if not exists chunks_user_subject_idx
    on public.chunks (user_id, subject_id);

create table if not exists public.quiz_questions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    topic_id uuid references public.topics(id) on delete set null,
    chunk_ids uuid[] not null default '{}',
    question_text text not null,
    options jsonb not null,
    correct_answer text not null,
    explanation text,
    difficulty text
);

create table if not exists public.quiz_attempts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    question_id uuid not null references public.quiz_questions(id) on delete cascade,
    selected_answer text,
    is_correct boolean not null,
    time_taken_seconds integer,
    created_at timestamptz not null default now()
);

create table if not exists public.revision_plans (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    exam_date date,
    daily_minutes integer not null,
    plan_json jsonb not null,
    created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    role text not null,
    content text not null,
    citations jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now()
);

create table if not exists public.security_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    event_type text not null,
    detail text,
    created_at timestamptz not null default now()
);

alter table public.subjects enable row level security;
drop policy if exists subjects_user_access on public.subjects;
create policy subjects_user_access on public.subjects
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.sources enable row level security;
drop policy if exists sources_user_access on public.sources;
create policy sources_user_access on public.sources
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.topics enable row level security;
drop policy if exists topics_user_access on public.topics;
create policy topics_user_access on public.topics
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.chunks enable row level security;
drop policy if exists chunks_user_access on public.chunks;
create policy chunks_user_access on public.chunks
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.quiz_questions enable row level security;
drop policy if exists quiz_questions_user_access on public.quiz_questions;
create policy quiz_questions_user_access on public.quiz_questions
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.quiz_attempts enable row level security;
drop policy if exists quiz_attempts_user_access on public.quiz_attempts;
create policy quiz_attempts_user_access on public.quiz_attempts
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.revision_plans enable row level security;
drop policy if exists revision_plans_user_access on public.revision_plans;
create policy revision_plans_user_access on public.revision_plans
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.chat_messages enable row level security;
drop policy if exists chat_messages_user_access on public.chat_messages;
create policy chat_messages_user_access on public.chat_messages
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

alter table public.security_events enable row level security;
drop policy if exists security_events_user_access on public.security_events;
create policy security_events_user_access on public.security_events
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

create or replace function public.match_chunks(
    query_embedding vector(768),
    p_user_id uuid,
    p_subject_id uuid,
    p_source_ids uuid[],
    match_count integer
)
returns table (
    id uuid,
    source_id uuid,
    page_number integer,
    chunk_text text,
    topic_id uuid,
    similarity double precision
)
language sql
stable
as $$
    select
        c.id,
        c.source_id,
        c.page_number,
        c.chunk_text,
        c.topic_id,
        1 - (c.embedding <=> query_embedding) as similarity
    from public.chunks as c
    where c.user_id = p_user_id
      and c.subject_id = p_subject_id
      and (p_source_ids is null or c.source_id = any(p_source_ids))
    order by c.embedding <=> query_embedding
    limit match_count;
$$;

create or replace function public.match_chunks_fts(
    query_text text,
    p_user_id uuid,
    p_subject_id uuid,
    p_source_ids uuid[],
    match_count integer
)
returns table (
    id uuid,
    source_id uuid,
    page_number integer,
    chunk_text text,
    topic_id uuid,
    rank real
)
language sql
stable
as $$
    select
        c.id,
        c.source_id,
        c.page_number,
        c.chunk_text,
        c.topic_id,
        ts_rank(c.fts, websearch_to_tsquery('english', query_text)) as rank
    from public.chunks as c
    where c.user_id = p_user_id
      and c.subject_id = p_subject_id
      and (p_source_ids is null or c.source_id = any(p_source_ids))
      and c.fts @@ websearch_to_tsquery('english', query_text)
    order by ts_rank(c.fts, websearch_to_tsquery('english', query_text)) desc
    limit match_count;
$$;
