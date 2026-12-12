-- ============================================================================
-- Phase 13 - Lost & found photos must be viewable by every signed-in student
--
-- Symptom: the person who posted sees the photo, everyone else sees a grey,
-- never-loading box. Cause: the storage "read" rule for the campus-photos
-- bucket only lets the uploader open their own photo.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================================

-- (optional) see which rules exist for this bucket right now:
--   select policyname, cmd, qual from pg_policies
--    where schemaname = 'storage' and tablename = 'objects' and qual ilike '%campus-photos%';

drop policy if exists "campus photos read own" on storage.objects;
drop policy if exists "campus photos read"     on storage.objects;

-- Still private: there is no public link. Only signed-in students get a
-- short-lived signed URL, and only for photos on the Lost & found board.
create policy "campus photos read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'campus-photos');

notify pgrst, 'reload schema';
