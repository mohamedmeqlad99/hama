-- Hama security hardening: member-scoped groups/chat/presence, server-validated
-- focus sessions and XP, privacy-safe profile discovery, real follows.
--
-- Additive and idempotent: safe to run on a project that already has
-- schema.sql (and optionally public_profiles_patch.sql) applied, and safe to
-- run again. It never deletes rows; existing data that violates the new
-- checks is left alone (constraints are added NOT VALID).
--
-- Deploy together with the app version that calls start_focus_session /
-- complete_focus_session: after this runs, clients can no longer insert
-- focus_sessions or write XP directly.

begin;

-- ---------------------------------------------------------------------------
-- Helpers (SECURITY DEFINER so policies can check membership without
-- recursing through group_members' own RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_group_member(p_group_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.group_members where group_id = p_group_id and user_id = auth.uid());
$$;

create or replace function public.can_join_group(p_group_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.groups g
    where g.id = p_group_id and g.is_public
      and (select count(*) from public.group_members m where m.group_id = g.id) < g.max_members
  );
$$;

create or replace function public.is_profile_followable(p_profile_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = p_profile_id and is_public);
$$;

revoke all on function public.is_group_member(uuid) from public, anon;
revoke all on function public.can_join_group(uuid) from public, anon;
revoke all on function public.is_profile_followable(uuid) from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.can_join_group(uuid) to authenticated;
grant execute on function public.is_profile_followable(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Profiles: no direct reads of other users' rows; discovery goes through
-- functions that return only public fields.
-- ---------------------------------------------------------------------------
drop policy if exists "Public discoverable profiles" on public.profiles;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_username_format') then
    alter table public.profiles add constraint profiles_username_format
      check (username is null or username ~ '^[A-Za-z0-9_]{3,24}$') not valid;
  end if;
  -- Case-insensitive uniqueness. Skipped (with a notice) if existing rows
  -- already collide, so the migration never fails on live data.
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'profiles_username_lower_key') then
    if exists (select 1 from public.profiles where username is not null group by lower(username) having count(*) > 1) then
      raise notice 'profiles_username_lower_key NOT created: case-insensitive duplicate usernames exist; resolve them and re-run';
    else
      create unique index profiles_username_lower_key on public.profiles (lower(username));
    end if;
  end if;
end $$;

create or replace function public.is_username_available(candidate text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(trim(candidate)));
$$;
revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- Save the username chosen at signup when it is valid and free; otherwise
-- leave it empty so onboarding asks for one. Never blocks signup.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_username text := nullif(btrim(new.raw_user_meta_data->>'username'), '');
begin
  if v_username is not null and (v_username !~ '^[A-Za-z0-9_]{3,24}$'
      or exists (select 1 from public.profiles where lower(username) = lower(v_username))) then
    v_username := null;
  end if;
  begin
    insert into public.profiles(id, display_name, username)
    values (new.id, coalesce(nullif(new.raw_user_meta_data->>'name', ''), v_username, ''), v_username)
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles(id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'name', ''))
    on conflict (id) do nothing;
  end;
  insert into public.user_settings(user_id) values (new.id) on conflict do nothing;
  return new;
end; $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Later migrations change this signature; drop so re-running in order works.
drop function if exists public.search_profiles(text);
create function public.search_profiles(p_query text default '') returns table(
  id uuid, username text, display_name text, avatar text, bio text, is_following boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar, p.bio,
         exists(select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = p.id)
  from public.profiles p
  where auth.uid() is not null and p.id <> auth.uid()
    and p.is_public and p.searchable and p.username is not null
    and (coalesce(btrim(p_query), '') = ''
         or position(lower(btrim(p_query)) in lower(p.username)) > 0
         or position(lower(btrim(p_query)) in lower(coalesce(p.display_name, ''))) > 0)
  order by p.username
  limit 20;
$$;

create or replace function public.list_following() returns table(
  id uuid, username text, display_name text, avatar text, bio text, is_following boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar,
         case when p.is_public then p.bio else '' end, true
  from public.follows f join public.profiles p on p.id = f.following_id
  where f.follower_id = auth.uid()
  order by f.created_at desc;
$$;

create or replace function public.my_follow_counts() returns table(following bigint, followers bigint)
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.follows where follower_id = auth.uid()),
         (select count(*) from public.follows where following_id = auth.uid());
$$;

revoke all on function public.search_profiles(text) from public, anon;
revoke all on function public.list_following() from public, anon;
revoke all on function public.my_follow_counts() from public, anon;
grant execute on function public.search_profiles(text) to authenticated;
grant execute on function public.list_following() to authenticated;
grant execute on function public.my_follow_counts() to authenticated;

-- ---------------------------------------------------------------------------
-- Follows: only the two people involved can see a relationship.
-- ---------------------------------------------------------------------------
drop policy if exists "Read follows" on public.follows;
drop policy if exists "Manage own follows" on public.follows;
drop policy if exists "Read own follows" on public.follows;
drop policy if exists "Follow public profiles" on public.follows;
drop policy if exists "Unfollow" on public.follows;
create policy "Read own follows" on public.follows for select to authenticated
  using (auth.uid() = follower_id or auth.uid() = following_id);
create policy "Follow public profiles" on public.follows for insert to authenticated
  with check (auth.uid() = follower_id and public.is_profile_followable(following_id));
create policy "Unfollow" on public.follows for delete to authenticated using (auth.uid() = follower_id);
revoke update on public.follows from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Groups
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'groups_name_length') then
    alter table public.groups add constraint groups_name_length check (char_length(btrim(name)) between 1 and 80) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'groups_max_members_range') then
    alter table public.groups add constraint groups_max_members_range check (max_members between 2 and 500) not valid;
  end if;
end $$;

drop policy if exists "Public or member groups" on public.groups;
create policy "Public or member groups" on public.groups for select to authenticated
  using (is_public or owner_id = auth.uid() or public.is_group_member(id));
-- Owners may edit descriptive fields only; xp/level/owner are server-managed.
revoke insert, update on public.groups from anon, authenticated;
grant insert (id, name, description, avatar, cover_url, category, is_public, max_members, focus_goal_minutes, owner_id)
  on public.groups to authenticated;
grant update (name, description, avatar, cover_url, category, is_public, max_members, focus_goal_minutes, updated_at)
  on public.groups to authenticated;

create or replace function public.add_group_owner_membership() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.group_members(group_id, user_id, role) values (new.id, new.owner_id, 'owner')
  on conflict (group_id, user_id) do update set role = 'owner';
  return new;
end; $$;
revoke all on function public.add_group_owner_membership() from public, anon, authenticated;
drop trigger if exists on_group_created on public.groups;
create trigger on_group_created after insert on public.groups
  for each row execute function public.add_group_owner_membership();

-- Membership
drop policy if exists "Members read membership" on public.group_members;
drop policy if exists "Users join groups" on public.group_members;
drop policy if exists "Users join public groups" on public.group_members;
drop policy if exists "Users leave or owners manage" on public.group_members;
create policy "Members read membership" on public.group_members for select to authenticated
  using (user_id = auth.uid() or public.is_group_member(group_id));
create policy "Users join public groups" on public.group_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'member' and public.can_join_group(group_id));
-- Members can leave; owners can remove others but not their own owner row.
create policy "Users leave or owners manage" on public.group_members for delete to authenticated
  using ((group_members.user_id = auth.uid() and group_members.role <> 'owner')
      or (group_members.user_id <> auth.uid()
          and exists (select 1 from public.groups g where g.id = group_members.group_id and g.owner_id = auth.uid())));
revoke update on public.group_members from anon, authenticated;

create or replace function public.clear_presence_on_leave() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.room_presence where group_id = old.group_id and user_id = old.user_id;
  return old;
end; $$;
revoke all on function public.clear_presence_on_leave() from public, anon, authenticated;
drop trigger if exists on_group_member_removed on public.group_members;
create trigger on_group_member_removed after delete on public.group_members
  for each row execute function public.clear_presence_on_leave();

-- Messages: members only, both read and write.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'group_messages_body_length') then
    alter table public.group_messages add constraint group_messages_body_length
      check (char_length(btrim(body)) between 1 and 1000) not valid;
  end if;
end $$;
drop policy if exists "Members read messages" on public.group_messages;
drop policy if exists "Members send messages" on public.group_messages;
create policy "Members read messages" on public.group_messages for select to authenticated
  using (public.is_group_member(group_id));
create policy "Members send messages" on public.group_messages for insert to authenticated
  with check (user_id = auth.uid() and kind <> 'system' and public.is_group_member(group_messages.group_id));
revoke update on public.group_messages from anon, authenticated;

-- Presence: members only; each user writes only their own row.
drop policy if exists "Members read presence" on public.room_presence;
drop policy if exists "Users manage presence" on public.room_presence;
drop policy if exists "Members set own presence" on public.room_presence;
drop policy if exists "Members update own presence" on public.room_presence;
drop policy if exists "Users clear own presence" on public.room_presence;
create policy "Members read presence" on public.room_presence for select to authenticated
  using (public.is_group_member(group_id));
create policy "Members set own presence" on public.room_presence for insert to authenticated
  with check (user_id = auth.uid() and public.is_group_member(group_id));
create policy "Members update own presence" on public.room_presence for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_group_member(group_id));
create policy "Users clear own presence" on public.room_presence for delete to authenticated
  using (user_id = auth.uid());

-- Group list with real counts. "Focusing" only counts presence refreshed in
-- the last 3 minutes, so closed tabs stop counting on their own.
drop function if exists public.list_groups();
create function public.list_groups() returns table(
  id uuid, name text, description text, category text, is_public boolean,
  member_count bigint, focusing_count bigint, is_member boolean, is_owner boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description, g.category, g.is_public,
    (select count(*) from public.group_members m where m.group_id = g.id),
    (select count(*) from public.room_presence p
      where p.group_id = g.id and p.status = 'focusing' and p.updated_at > now() - interval '3 minutes'),
    exists(select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid()),
    g.owner_id = auth.uid()
  from public.groups g
  where auth.uid() is not null
    and (g.is_public or exists(select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid()))
  order by 8 desc, g.created_at desc
  limit 50;
$$;

drop function if exists public.group_room_members(uuid);
create function public.group_room_members(p_group_id uuid) returns table(
  user_id uuid, username text, display_name text, avatar text, role text, status text, presence_updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.username, p.display_name, p.avatar, m.role,
    case when rp.updated_at > now() - interval '3 minutes' then rp.status else 'offline' end,
    rp.updated_at
  from public.group_members m
  left join public.profiles p on p.id = m.user_id
  left join public.room_presence rp on rp.group_id = m.group_id and rp.user_id = m.user_id
  where m.group_id = p_group_id and public.is_group_member(p_group_id)
  order by m.joined_at;
$$;

revoke all on function public.list_groups() from public, anon;
revoke all on function public.group_room_members(uuid) from public, anon;
grant execute on function public.list_groups() to authenticated;
grant execute on function public.group_room_members(uuid) to authenticated;

-- Realtime: postgres_changes enforces the SELECT policies above per subscriber.
do $$ declare t text; begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['group_messages', 'room_presence', 'group_members'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Progress: read-only for clients; written only by complete_focus_session.
-- ---------------------------------------------------------------------------
drop policy if exists "Read own progress" on public.user_progress;
drop policy if exists "Own world" on public.world_progress;
drop policy if exists "Read own world" on public.world_progress;
drop policy if exists "Own quests" on public.user_quests;
drop policy if exists "Read own quests" on public.user_quests;
create policy "Read own progress" on public.user_progress for select to authenticated using (auth.uid() = user_id);
create policy "Read own world" on public.world_progress for select to authenticated using (auth.uid() = user_id);
create policy "Read own quests" on public.user_quests for select to authenticated using (auth.uid() = user_id);
revoke all on public.user_progress, public.world_progress, public.user_quests from anon, authenticated;
grant select on public.user_progress, public.world_progress, public.user_quests to authenticated;

-- ---------------------------------------------------------------------------
-- Focus sessions: the server timestamps the start and validates elapsed time
-- at completion, so XP can't be earned faster than real time.
-- ---------------------------------------------------------------------------
alter table public.focus_sessions add column if not exists planned_seconds integer;
alter table public.focus_sessions add column if not exists xp_awarded boolean not null default false;
-- Legacy rows (pre-migration, no planned_seconds) may already have been
-- awarded through the old RPC; mark them so nothing can award them again.
update public.focus_sessions set xp_awarded = true
  where planned_seconds is null and status = 'completed' and not xp_awarded;
create index if not exists sessions_user_status_idx on public.focus_sessions(user_id, status);

drop policy if exists "Own sessions" on public.focus_sessions;
drop policy if exists "Read own sessions" on public.focus_sessions;
drop policy if exists "Delete own sessions" on public.focus_sessions;
create policy "Read own sessions" on public.focus_sessions for select to authenticated using (auth.uid() = user_id);
create policy "Delete own sessions" on public.focus_sessions for delete to authenticated using (auth.uid() = user_id);
revoke insert, update on public.focus_sessions from anon, authenticated;

-- Internal: adds XP / journey minutes. Same rules as the original
-- award_focus_xp (sessions under 5 minutes earn nothing; 1 XP per minute;
-- level every 500 XP; journey stages at 5/20/50/100 hours).
create or replace function public.apply_focus_rewards(p_user uuid, p_seconds integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v_xp integer;
begin
  if p_user is null or p_seconds is null or p_seconds < 300 then return 0; end if;
  v_xp := greatest(1, p_seconds / 60);
  insert into public.user_progress(user_id, total_xp, level, updated_at) values (p_user, v_xp, 1 + floor(v_xp / 500), now())
  on conflict (user_id) do update set total_xp = public.user_progress.total_xp + v_xp,
    level = 1 + floor((public.user_progress.total_xp + v_xp) / 500), updated_at = now();
  insert into public.world_progress(user_id, focus_minutes, stage, updated_at) values (p_user, p_seconds / 60, 1, now())
  on conflict (user_id) do update set focus_minutes = public.world_progress.focus_minutes + excluded.focus_minutes,
    stage = case when public.world_progress.focus_minutes + excluded.focus_minutes >= 6000 then 5
                 when public.world_progress.focus_minutes + excluded.focus_minutes >= 3000 then 4
                 when public.world_progress.focus_minutes + excluded.focus_minutes >= 1200 then 3
                 when public.world_progress.focus_minutes + excluded.focus_minutes >= 300 then 2 else 1 end,
    updated_at = now();
  return v_xp;
end; $$;
revoke all on function public.apply_focus_rewards(uuid, integer) from public, anon, authenticated;

-- Legacy RPC: no longer callable by clients; awards at most once per session.
create or replace function public.award_focus_xp(p_session_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.focus_sessions%rowtype;
begin
  select * into s from public.focus_sessions where id = p_session_id and status = 'completed' and not xp_awarded for update;
  if not found then return; end if;
  update public.focus_sessions set xp_awarded = true where id = s.id;
  perform public.apply_focus_rewards(s.user_id, s.duration_seconds);
end; $$;
revoke all on function public.award_focus_xp(uuid) from public, anon, authenticated;

create or replace function public.start_focus_session(p_planned_seconds integer, p_task_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); v_task uuid := p_task_id; v_id uuid;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_planned_seconds is null or p_planned_seconds < 60 or p_planned_seconds > 10800 then
    raise exception 'planned duration must be 60..10800 seconds' using errcode = '22023';
  end if;
  if v_task is not null and not exists (select 1 from public.tasks where id = v_task and user_id = v_user) then v_task := null; end if;
  -- One running session per user: starting a new one abandons the old.
  update public.focus_sessions set status = 'abandoned', ended_at = now() where user_id = v_user and status = 'running';
  insert into public.focus_sessions(user_id, task_id, session_type, duration_seconds, planned_seconds, status, started_at)
  values (v_user, v_task, 'focus', 0, p_planned_seconds, 'running', now()) returning id into v_id;
  return v_id;
end; $$;

-- Completes the caller's running session if enough real time has passed.
-- Idempotent: completing an already-completed session awards nothing more.
create or replace function public.complete_focus_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); s public.focus_sessions%rowtype; v_xp integer := 0;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into s from public.focus_sessions where id = p_session_id and user_id = v_user for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.status = 'completed' then
    return jsonb_build_object('session_id', s.id, 'duration_seconds', s.duration_seconds, 'xp', 0, 'already_completed', true);
  end if;
  if s.status <> 'running' then raise exception 'session is %', s.status using errcode = '22023'; end if;
  -- 5s tolerance for request latency between the client's start and the server's.
  if extract(epoch from now() - s.started_at) + 5 < s.planned_seconds then
    raise exception 'session has not run for its planned duration' using errcode = '22023';
  end if;
  update public.focus_sessions set status = 'completed', ended_at = now(), duration_seconds = s.planned_seconds, xp_awarded = true
  where id = s.id;
  v_xp := public.apply_focus_rewards(v_user, s.planned_seconds);
  return jsonb_build_object('session_id', s.id, 'duration_seconds', s.planned_seconds, 'xp', v_xp, 'already_completed', false);
end; $$;

revoke all on function public.start_focus_session(integer, uuid) from public, anon;
revoke all on function public.complete_focus_session(uuid) from public, anon;
grant execute on function public.start_focus_session(integer, uuid) to authenticated;
grant execute on function public.complete_focus_session(uuid) to authenticated;

-- Tasks: keep the existing own-row policy; bound the title.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_title_length') then
    alter table public.tasks add constraint tasks_title_length check (char_length(btrim(title)) between 1 and 300) not valid;
  end if;
end $$;

commit;
