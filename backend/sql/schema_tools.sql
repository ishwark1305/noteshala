create table if not exists public.study_assets (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    subject_id uuid not null references public.subjects(id) on delete cascade,
    kind text not null check (
        kind in ('audio', 'mindmap', 'infographic_card', 'infographic_image')
    ),
    topic_id uuid references public.topics(id) on delete set null,
    source_ids uuid[],
    title text not null,
    content jsonb,
    chunk_ids uuid[],
    storage_path text,
    language_code text,
    status text not null default 'queued' check (
        status in ('queued', 'processing', 'ready', 'failed', 'stale')
    ),
    error_message text,
    created_at timestamptz default now()
);

alter table public.study_assets
    drop constraint if exists study_assets_status_check;
alter table public.study_assets
    add constraint study_assets_status_check check (
        status in ('queued', 'processing', 'ready', 'failed', 'stale')
    );

alter table public.study_assets enable row level security;
drop policy if exists study_assets_user_access on public.study_assets;
create policy study_assets_user_access on public.study_assets
    for all to authenticated
    using (user_id = auth.uid())
    with check (user_id = auth.uid());

create index if not exists study_assets_user_subject_kind_idx
    on public.study_assets (user_id, subject_id, kind);
