-- Supabase Schema for Folio Notes PWA
-- Run this in your Supabase SQL Editor

create table if not exists public.folders (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#c7882a',
  updated_at bigint not null,
  deleted boolean not null default false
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
  deleted boolean not null default false
);

create index if not exists idx_folders_updated_at on public.folders(updated_at);
create index if not exists idx_notes_updated_at on public.notes(updated_at);
create index if not exists idx_notes_folder_id on public.notes(folder_id);

-- Row Level Security (optional: enable if using Supabase Auth;
-- for single-user anonymous/local-key setups, adjust policies accordingly)
grant select, insert, update, delete on table public.folders to anon, authenticated;
grant select, insert, update, delete on table public.notes to anon, authenticated;

alter table public.folders enable row level security;
alter table public.notes enable row level security;

create policy "Users can manage their own folders"
  on public.folders for all
  using (auth.uid() = user_id or user_id is null)
  with check (auth.uid() = user_id or user_id is null);

create policy "Users can manage their own notes"
  on public.notes for all
  using (auth.uid() = user_id or user_id is null)
  with check (auth.uid() = user_id or user_id is null);
