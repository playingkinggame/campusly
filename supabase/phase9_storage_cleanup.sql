-- ============================================================================
-- Phase 9 - free storage when things are deleted
--
-- Problem: deleting a study note / room or unsending a chat file removed the
-- database row but NOT the file in Storage, and the "x MB used" meter counts
-- the files. This script
--   1. adds triggers so the file is removed whenever its row goes away
--      (also covers rooms deleted with other people's notes inside), and
--   2. cleans up files that are already orphaned.
-- Run the whole thing once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================================

-- 1a. study note row deleted (directly or via its room) -> delete its file
create or replace function public.study_notes_free_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from storage.objects
   where bucket_id = 'notes' and name = old.file_path;
  return old;
end $$;

revoke all on function public.study_notes_free_storage() from public, anon, authenticated;

drop trigger if exists trg_study_notes_free_storage on public.study_notes;
create trigger trg_study_notes_free_storage
  after delete on public.study_notes
  for each row execute function public.study_notes_free_storage();

-- 1b. message unsent -> delete its attachment / voice note
create or replace function public.messages_free_storage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null and old.media_path is not null then
    delete from storage.objects
     where bucket_id = (case when old.kind = 'voice' then 'voice-notes' else 'chat-files' end)
       and name = old.media_path;
  end if;
  return new;
end $$;

revoke all on function public.messages_free_storage() from public, anon, authenticated;

drop trigger if exists trg_messages_free_storage on public.messages;
create trigger trg_messages_free_storage
  after update on public.messages
  for each row execute function public.messages_free_storage();

-- 2. ONE-TIME CLEANUP of files that no row points to any more.
--    (Files younger than 1 hour are skipped so an upload in progress is safe.)
--    Step A: preview what will be removed. Check the list, then run step B.
select bucket_id, name, round((metadata->>'size')::numeric / 1024 / 1024, 2) as mb, created_at
from storage.objects o
where o.created_at < now() - interval '1 hour'
  and (
    (o.bucket_id = 'notes'
       and not exists (select 1 from public.study_notes n where n.file_path = o.name))
    or (o.bucket_id in ('chat-files', 'voice-notes')
       and not exists (select 1 from public.messages m
                        where m.media_path = o.name and m.deleted_at is null))
  )
order by created_at desc;

--    Step B: remove them (uncomment and run).
-- delete from storage.objects o
-- where o.created_at < now() - interval '1 hour'
--   and (
--     (o.bucket_id = 'notes'
--        and not exists (select 1 from public.study_notes n where n.file_path = o.name))
--     or (o.bucket_id in ('chat-files', 'voice-notes')
--        and not exists (select 1 from public.messages m
--                         where m.media_path = o.name and m.deleted_at is null))
--   );
