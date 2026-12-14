-- Supabase Schema for Folio Notes PWA
-- Run this in your Supabase SQL Editor
-- IMPORTANT: In Supabase Dashboard -> Authentication -> Providers -> Email,
-- create your Teacher user under Authentication -> Users, then turn OFF
-- "Allow new users to sign up" so students cannot self-register edit accounts.

create table if not exists public.folders (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  color text not null default '#c7882a',
  updated_at bigint not null,
  deleted boolean not null default false,
  deleted_at bigint
);

create table if not exists public.notes (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  title text not null default '',
  content text not null default '',
  folder_id text references public.folders(id) on delete set null,
  subject text,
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
alter table public.notes add column if not exists subject text;
alter table public.folders alter column user_id set default auth.uid();
alter table public.notes alter column user_id set default auth.uid();

create index if not exists idx_folders_updated_at on public.folders(updated_at);
create index if not exists idx_folders_user_id on public.folders(user_id);
create index if not exists idx_notes_updated_at on public.notes(updated_at);
create index if not exists idx_notes_folder_id on public.notes(folder_id);
create index if not exists idx_notes_subject on public.notes(subject);
create index if not exists idx_notes_user_id on public.notes(user_id);

-- Row Level Security & Grants (anon + authenticated supported for keycode-based teacher mode)
grant select, insert, update, delete on table public.folders to anon, authenticated;
grant select, insert, update, delete on table public.notes to anon, authenticated;

alter table public.folders enable row level security;
alter table public.notes enable row level security;

-- Drop legacy policies if upgrading
drop policy if exists "Users can manage their own folders" on public.folders;
drop policy if exists "Users can manage their own notes" on public.notes;
drop policy if exists "Public can view folders" on public.folders;
drop policy if exists "Authenticated teachers manage folders" on public.folders;
drop policy if exists "Authenticated teachers insert folders" on public.folders;
drop policy if exists "Authenticated teachers update folders" on public.folders;
drop policy if exists "Authenticated teachers delete folders" on public.folders;
drop policy if exists "Public can view notes" on public.notes;
drop policy if exists "Authenticated teachers manage notes" on public.notes;
drop policy if exists "Authenticated teachers insert notes" on public.notes;
drop policy if exists "Authenticated teachers update notes" on public.notes;
drop policy if exists "Authenticated teachers delete notes" on public.notes;

create policy "Users can manage folders"
  on public.folders for all
  to anon, authenticated
  using ((select auth.uid()) = user_id or user_id is null)
  with check ((select auth.uid()) = user_id or user_id is null);

create policy "Users can manage notes"
  on public.notes for all
  to anon, authenticated
  using ((select auth.uid()) = user_id or user_id is null)
  with check ((select auth.uid()) = user_id or user_id is null);

-- Supabase Storage Bucket for Note Images (replaces multi-MB inline Base64 strings)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'note-images',
  'note-images',
  true,
  5242880,
  array['image/webp', 'image/png', 'image/jpeg', 'image/gif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read note images" on storage.objects;
drop policy if exists "Teachers can upload note images" on storage.objects;
drop policy if exists "Teachers can update note images" on storage.objects;
drop policy if exists "Teachers can delete note images" on storage.objects;

create policy "Public can read note images"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'note-images');

create policy "Teachers can upload note images"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'note-images');

create policy "Teachers can update note images"
  on storage.objects for update
  to anon, authenticated
  using (bucket_id = 'note-images')
  with check (bucket_id = 'note-images');

create policy "Teachers can delete note images"
  on storage.objects for delete
  to anon, authenticated
  using (bucket_id = 'note-images');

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
