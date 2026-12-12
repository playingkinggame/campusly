-- ============================================================================
-- Phase 12 - Study rooms: PUBLIC / PRIVATE, join code, members, room chat
--
--   * public room  : anyone can join with one tap
--   * private room : hidden from Browse; join only with the room's 6-character code
--   * members only : chat, notes and the member list are visible to members only
--   * owner        : can remove people, reset the private code, delete the room
--
-- Existing rooms stay PUBLIC. Their creators become owners, and everyone who
-- uploaded a note there becomes a member, so nobody loses their notes.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================================

-- 1. a study room has a chat -> allow conversations of type 'study' ----------
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.conversations'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%''dm''%'
  loop
    execute format('alter table public.conversations drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.conversations add constraint conversations_type_check
  check (type in ('dm', 'group', 'study'));
alter table public.conversations add constraint conversations_dm_key_chk
  check ((type = 'dm' and dm_key is not null) or (type <> 'dm' and dm_key is null));

-- 2. new columns + tables -----------------------------------------------------
alter table public.study_rooms add column if not exists visibility text not null default 'public'
  check (visibility in ('public', 'private'));
alter table public.study_rooms add column if not exists member_count integer not null default 0;

create table if not exists public.study_room_members (
  room_id   uuid not null references public.study_rooms(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists study_room_members_user_idx on public.study_room_members (user_id);

create table if not exists public.study_room_codes (
  room_id uuid primary key references public.study_rooms(id) on delete cascade,
  code    text not null unique
);

-- 3. helpers ---------------------------------------------------------------------
create or replace function public.is_room_member(rid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.study_room_members where room_id = rid and user_id = auth.uid())
$$;

create or replace function public.room_role(rid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.study_room_members where room_id = rid and user_id = auth.uid()
$$;

-- a study room chat works like a group chat: any member may send
create or replace function public.can_send(cid uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare t text; other uuid;
begin
  select type into t from public.conversations where id = cid;
  if t is null or not public.is_member(cid) then return false; end if;
  if t in ('group', 'study') then return true; end if;
  select user_id into other from public.conversation_members
    where conversation_id = cid and user_id <> auth.uid() limit 1;
  return other is not null
     and public.are_connected(auth.uid(), other)
     and not public.is_blocked(auth.uid(), other);
end $$;

-- 4. members -> keep conversation_members + member_count in sync ------------------
create or replace function public.study_room_members_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.conversation_members (conversation_id, user_id)
      values (new.room_id, new.user_id) on conflict do nothing;
    update public.study_rooms set member_count = member_count + 1 where id = new.room_id;
  elsif tg_op = 'DELETE' then
    delete from public.conversation_members where conversation_id = old.room_id and user_id = old.user_id;
    update public.study_rooms set member_count = greatest(member_count - 1, 0) where id = old.room_id;
  end if;
  return null;
end $$;
revoke all on function public.study_room_members_after() from public, anon, authenticated;

drop trigger if exists trg_study_room_members_sync on public.study_room_members;
create trigger trg_study_room_members_sync
  after insert or delete on public.study_room_members
  for each row execute function public.study_room_members_after();

-- 5. migrate existing rooms ----------------------------------------------------------
insert into public.conversations (id, type, created_by)
  select r.id, 'study', r.creator_id from public.study_rooms r
  on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'study_rooms_conversation_fk') then
    alter table public.study_rooms
      add constraint study_rooms_conversation_fk foreign key (id) references public.conversations(id) on delete cascade;
  end if;
end $$;

insert into public.study_room_members (room_id, user_id, role)
  select r.id, r.creator_id, 'owner' from public.study_rooms r
  on conflict do nothing;
insert into public.study_room_members (room_id, user_id, role)
  select distinct n.room_id, n.uploader_id, 'member' from public.study_notes n
  on conflict do nothing;

-- 6. security: who can see / change what --------------------------------------------
alter table public.study_room_members enable row level security;
alter table public.study_room_codes   enable row level security;

drop policy if exists study_room_members_select on public.study_room_members;
create policy study_room_members_select on public.study_room_members for select to authenticated
  using (public.is_room_member(room_id));

drop policy if exists study_room_codes_select on public.study_room_codes;
create policy study_room_codes_select on public.study_room_codes for select to authenticated
  using (public.is_room_member(room_id));

revoke insert, update, delete on public.study_room_members from authenticated;
revoke insert, update, delete on public.study_room_codes   from authenticated;
grant select on public.study_room_members, public.study_room_codes to authenticated;

-- rooms: public ones are visible to all; private ones only to members. Created/deleted via functions.
drop policy if exists study_rooms_select on public.study_rooms;
drop policy if exists study_rooms_insert on public.study_rooms;
drop policy if exists study_rooms_delete on public.study_rooms;
create policy study_rooms_select on public.study_rooms for select to authenticated
  using ((visibility = 'public' or public.is_room_member(id)) and not public.is_blocked(auth.uid(), creator_id));
revoke insert, update, delete on public.study_rooms from authenticated;
grant update (name, subject, description) on public.study_rooms to authenticated;

-- notes: members only (read + add); uploader, room owner or an admin can delete
drop policy if exists study_notes_select on public.study_notes;
drop policy if exists study_notes_insert on public.study_notes;
drop policy if exists study_notes_delete on public.study_notes;
create policy study_notes_select on public.study_notes for select to authenticated
  using (public.is_room_member(room_id) and not public.is_blocked(auth.uid(), uploader_id));
create policy study_notes_insert on public.study_notes for insert to authenticated
  with check (uploader_id = auth.uid() and public.is_room_member(room_id));
create policy study_notes_delete on public.study_notes for delete to authenticated
  using (uploader_id = auth.uid() or public.room_role(room_id) = 'owner' or public.is_admin());

-- note files in storage: only members of that room (folder 1 = room id)
drop policy if exists campusly_notes_read   on storage.objects;
drop policy if exists campusly_notes_insert on storage.objects;
create policy campusly_notes_read on storage.objects for select to authenticated
  using (bucket_id = 'notes' and exists (
    select 1 from public.study_room_members m
     where m.room_id::text = (storage.foldername(name))[1] and m.user_id = auth.uid()));
create policy campusly_notes_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'notes'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (
      select 1 from public.study_room_members m
       where m.room_id::text = (storage.foldername(name))[1] and m.user_id = auth.uid()));

-- 7. the actions the app calls ---------------------------------------------------------
create or replace function public.make_room_code(rid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- 32 symbols, no I / O / 0 / 1
  b bytea; c text; i integer;
begin
  loop
    b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    c := '';
    for i in 0..5 loop c := c || substr(alphabet, 1 + (get_byte(b, i) % 32), 1); end loop;
    begin
      insert into public.study_room_codes (room_id, code) values (rid, c)
        on conflict (room_id) do update set code = excluded.code;
      return c;
    exception when unique_violation then null;
    end;
  end loop;
end $$;
revoke all on function public.make_room_code(uuid) from public, anon, authenticated;

create or replace function public.create_study_room(
  p_name text, p_subject text default null, p_description text default null, p_visibility text default 'public'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; code text;
begin
  if me is null then raise exception 'Please log in again.'; end if;
  if p_visibility not in ('public', 'private') then raise exception 'Choose public or private.'; end if;
  insert into public.conversations (type, created_by) values ('study', me) returning id into rid;
  insert into public.study_rooms (id, creator_id, name, subject, description, visibility)
    values (rid, me, btrim(p_name), nullif(btrim(coalesce(p_subject, '')), ''),
            nullif(btrim(coalesce(p_description, '')), ''), p_visibility);
  insert into public.study_room_members (room_id, user_id, role) values (rid, me, 'owner');
  if p_visibility = 'private' then code := public.make_room_code(rid); end if;
  return jsonb_build_object('id', rid, 'code', code);
end $$;

create or replace function public.join_public_study_room(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please log in again.'; end if;
  if not exists (select 1 from public.study_rooms where id = p_room and visibility = 'public') then
    raise exception 'This room is private. Ask the owner for its code.';
  end if;
  insert into public.study_room_members (room_id, user_id, role)
    values (p_room, auth.uid(), 'member') on conflict do nothing;
end $$;

create or replace function public.join_study_room_by_code(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Please log in again.'; end if;
  select c.room_id into rid from public.study_room_codes c where c.code = upper(btrim(p_code));
  if rid is null then raise exception 'That code is not valid. Check it and try again.'; end if;
  insert into public.study_room_members (room_id, user_id, role)
    values (rid, auth.uid(), 'member') on conflict do nothing;
  return rid;
end $$;

create or replace function public.leave_study_room(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.room_role(p_room) = 'owner' then
    raise exception 'The owner cannot leave. Delete the room instead.';
  end if;
  delete from public.study_room_members where room_id = p_room and user_id = auth.uid();
end $$;

create or replace function public.remove_study_room_member(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.room_role(p_room), '') <> 'owner' then
    raise exception 'Only the room owner can remove people.';
  end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself.'; end if;
  delete from public.study_room_members where room_id = p_room and user_id = p_user and role <> 'owner';
end $$;

create or replace function public.reset_study_room_code(p_room uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.room_role(p_room), '') <> 'owner' then
    raise exception 'Only the room owner can change the code.';
  end if;
  if not exists (select 1 from public.study_rooms where id = p_room and visibility = 'private') then
    raise exception 'Only private rooms have a code.';
  end if;
  return public.make_room_code(p_room);
end $$;

create or replace function public.delete_study_room(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please log in again.'; end if;
  if not (coalesce(public.room_role(p_room), '') = 'owner' or public.is_admin()) then
    raise exception 'Only the room owner can delete this room.';
  end if;
  begin   -- free the stored files; never block the delete if this part fails
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects
     where (bucket_id in ('notes', 'chat-files', 'voice-notes') and (storage.foldername(name))[1] = p_room::text);
  exception when others then null;
  end;
  delete from public.conversations where id = p_room;   -- cascades to the room, members, notes, chat
end $$;

revoke all on function public.create_study_room(text, text, text, text) from public, anon;
revoke all on function public.join_public_study_room(uuid)              from public, anon;
revoke all on function public.join_study_room_by_code(text)             from public, anon;
revoke all on function public.leave_study_room(uuid)                    from public, anon;
revoke all on function public.remove_study_room_member(uuid, uuid)      from public, anon;
revoke all on function public.reset_study_room_code(uuid)               from public, anon;
revoke all on function public.delete_study_room(uuid)                   from public, anon;
grant execute on function public.create_study_room(text, text, text, text) to authenticated;
grant execute on function public.join_public_study_room(uuid)              to authenticated;
grant execute on function public.join_study_room_by_code(text)             to authenticated;
grant execute on function public.leave_study_room(uuid)                    to authenticated;
grant execute on function public.remove_study_room_member(uuid, uuid)      to authenticated;
grant execute on function public.reset_study_room_code(uuid)               to authenticated;
grant execute on function public.delete_study_room(uuid)                   to authenticated;

notify pgrst, 'reload schema';
