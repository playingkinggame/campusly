-- ============================================================================
-- Phase 10 - auto-delete chat files and voice notes older than 30 days
--
-- Text messages are kept. Only attachments (photos, files, voice notes) expire:
-- the message is marked "unsent" and phase 9's trigger deletes the stored file,
-- so the student's storage meter goes down. The 100 MB per-student quota stays.
-- Study-room notes, avatars and certificates are NOT touched.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================================

-- Needs phase9_storage_cleanup.sql to have been run first (the free-storage trigger).

create or replace function public.expire_old_chat_files(p_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.messages
     set deleted_at = now()
   where media_path is not null
     and deleted_at is null
     and created_at < now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.expire_old_chat_files(integer) from public, anon, authenticated;

-- Schedule: every day at 03:00 IST (21:30 UTC). Each file lives 30 days.
create extension if not exists pg_cron;

select cron.unschedule(jobid) from cron.job where jobname = 'expire-chat-files';
select cron.schedule('expire-chat-files', '30 21 * * *', $$select public.expire_old_chat_files(30)$$);

-- Check that it is scheduled:
--   select jobname, schedule, active from cron.job;
-- Run it by hand once (returns how many attachments were expired):
--   select public.expire_old_chat_files(30);
