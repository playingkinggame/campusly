-- ============================================================================
-- Phase 11 - the group OWNER can delete the whole group
--
-- Deletes the group, its members, messages, announcements and pins (they all
-- cascade from the conversation) AND frees the stored files: the group photo and
-- every chat file / voice note sent in it. Run once in Supabase -> SQL Editor.
-- Safe to re-run.
-- ============================================================================

create or replace function public.delete_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  avatar text;
begin
  if me is null then raise exception 'Please log in again.'; end if;

  select g.avatar_path into avatar
    from public.groups g
   where g.id = p_group and g.owner_id = me;
  if not found then
    raise exception 'Only the group owner can delete this group.';
  end if;

  -- free storage first (never block the delete if this part fails)
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects
     where (bucket_id in ('chat-files', 'voice-notes') and (storage.foldername(name))[1] = p_group::text)
        or (bucket_id = 'avatars' and avatar is not null and name = avatar);
  exception when others then
    null;
  end;

  -- the conversation row cascades to the group, members, messages, pins, announcements
  delete from public.conversations where id = p_group;
end $$;

revoke all on function public.delete_group(uuid) from public, anon;
grant execute on function public.delete_group(uuid) to authenticated;
