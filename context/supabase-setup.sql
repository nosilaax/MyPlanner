-- =====================================================================
-- MyPlanner — Supabase setup. Run this ONCE:
--   Supabase dashboard › SQL Editor › New query › paste all of this › Run.
-- Safe to run again (it skips what already exists).
--
-- What it makes:
--   1. Table planner_docs: ONE row per user, holding the whole planner as JSON.
--   2. Row Level Security rules: a signed-in user can only see/change their own row.
--      Signed-out visitors (and anyone holding only the publishable key) get nothing.
--   3. A private Storage bucket "attachments" for card files, where each user can
--      only touch files inside the folder named after their own user id.
-- =====================================================================

-- 1. The table ----------------------------------------------------------
create table if not exists public.planner_docs (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,                 -- the planner (same shape as the backup file's "data")
  version    bigint not null default 1,      -- +1 on every upload; stops two devices overwriting each other
  updated_at timestamptz not null default now()
);

-- Keep updated_at current on every change (handy when looking at the table in the dashboard).
create or replace function public.planner_docs_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists planner_docs_touch on public.planner_docs;
create trigger planner_docs_touch before update on public.planner_docs
  for each row execute function public.planner_docs_touch();

-- 2. Privacy rules (Row Level Security) ----------------------------------
alter table public.planner_docs enable row level security;

-- Only signed-in users can use the table at all; the rules below narrow it to their own row.
revoke all on public.planner_docs from anon;
grant select, insert, update, delete on public.planner_docs to authenticated;

drop policy if exists "Read own planner"   on public.planner_docs;
drop policy if exists "Create own planner" on public.planner_docs;
drop policy if exists "Update own planner" on public.planner_docs;
drop policy if exists "Delete own planner" on public.planner_docs;

create policy "Read own planner" on public.planner_docs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own planner" on public.planner_docs
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own planner" on public.planner_docs
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete own planner" on public.planner_docs
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 3. Attachments (private Storage bucket, 25 MB per file like the app) ---
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)
on conflict (id) do nothing;

drop policy if exists "Read own attachments"   on storage.objects;
drop policy if exists "Add own attachments"    on storage.objects;
drop policy if exists "Update own attachments" on storage.objects;
drop policy if exists "Delete own attachments" on storage.objects;

-- Files live at attachments/<user id>/<file id>; the first folder must be YOUR id.
create policy "Read own attachments" on storage.objects
  for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Add own attachments" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Update own attachments" on storage.objects
  for update to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Delete own attachments" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 4. Live updates (added 2026-12-15) --------------------------------------
-- Lets an open device hear about a change made on another device within a second or two
-- ("Auto sync is on (live)" in Settings › Account & sync). Row Level Security still applies:
-- you only ever hear about your own planner. Safe to run again.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'planner_docs') then
    alter publication supabase_realtime add table public.planner_docs;
  end if;
end $$;
