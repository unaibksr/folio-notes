-- Supabase Schema for Folio Notes PWA
-- Run this in your Supabase SQL Editor

create table if not exists public.folders (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#c7882a',
  updated_at bigint not null,
  deleted boolean not null default false,
  deleted_at bigint
);

create table if not exists public.notes (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  title text not null default '',
  content text not null default '',
  folder_id text references public.folders(id) on delete set null,
  pinned boolean not null default false,
  tags text[] not null default '{}',
  word_count integer not null default 0,
  reading_time integer not null default 0,
  updated_at bigint not null,
  deleted boolean not null default false,
  deleted_at bigint
);

alter table public.folders add column if not exists deleted_at bigint;
alter table public.notes add column if not exists deleted_at bigint;

create index if not exists idx_folders_updated_at on public.folders(updated_at);
create index if not exists idx_folders_user_id on public.folders(user_id);
create index if not exists idx_notes_updated_at on public.notes(updated_at);
create index if not exists idx_notes_folder_id on public.notes(folder_id);
create index if not exists idx_notes_user_id on public.notes(user_id);

-- Row Level Security & Grants
grant select, insert, update, delete on table public.folders to anon, authenticated;
grant select, insert, update, delete on table public.notes to anon, authenticated;

alter table public.folders enable row level security;
alter table public.notes enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'folders' and policyname = 'Users can manage their own folders'
  ) then
    create policy "Users can manage their own folders"
      on public.folders for all
      to anon, authenticated
      using ((select auth.uid()) = user_id or user_id is null)
      with check ((select auth.uid()) = user_id or user_id is null);
  else
    alter policy "Users can manage their own folders"
      on public.folders
      using ((select auth.uid()) = user_id or user_id is null)
      with check ((select auth.uid()) = user_id or user_id is null);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'notes' and policyname = 'Users can manage their own notes'
  ) then
    create policy "Users can manage their own notes"
      on public.notes for all
      to anon, authenticated
      using ((select auth.uid()) = user_id or user_id is null)
      with check ((select auth.uid()) = user_id or user_id is null);
  else
    alter policy "Users can manage their own notes"
      on public.notes
      using ((select auth.uid()) = user_id or user_id is null)
      with check ((select auth.uid()) = user_id or user_id is null);
  end if;
end $$;

-- Enable Realtime replication for instant cross-device sync
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'folders'
  ) then
    alter publication supabase_realtime add table public.folders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notes'
  ) then
    alter publication supabase_realtime add table public.notes;
  end if;
end $$;
