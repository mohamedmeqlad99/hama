-- Hama groups v2: focusing status and per-member daily focus from real
-- sessions (not client presence), secret groups joined by invite code, and
-- overlap-based group sessions.
--
-- Requires the previous migrations. Additive and idempotent.

begin;

-- ---------------------------------------------------------------------------
-- Invite codes (all groups get one; secret groups can only be joined with it)
-- ---------------------------------------------------------------------------
create or replace function public.new_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare c text;
begin
  loop
    -- 8 chars from an unambiguous alphabet (no 0/O, 1/I/L).
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') into c from generate_series(1, 8);
    exit when not exists (select 1 from public.groups where invite_code = c);
  end loop;
  return c;
end; $$;
revoke all on function public.new_invite_code() from public, anon, authenticated;

update public.groups set invite_code = public.new_invite_code() where invite_code is null;

create or replace function public.create_group(p_name text, p_secret boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); v_id uuid; v_code text;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if char_length(v_name) not between 1 and 80 then raise exception 'name must be 1-80 characters' using errcode = '22023'; end if;
  if (select count(*) from public.groups where owner_id = v_me) >= 20 then raise exception 'too many groups' using errcode = '54000'; end if;
  v_code := public.new_invite_code();
  insert into public.groups (name, description, category, is_public, owner_id, invite_code)
  values (v_name, '', 'Study', not coalesce(p_secret, false), v_me, v_code) returning id into v_id;
  return jsonb_build_object('id', v_id, 'invite_code', v_code);
end; $$;

create or replace function public.join_group_by_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); g public.groups%rowtype;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into g from public.groups where invite_code = upper(btrim(coalesce(p_code, '')));
  if not found then raise exception 'invalid invite code' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.group_members where group_id = g.id and user_id = v_me) then
    if (select count(*) from public.group_members where group_id = g.id) >= g.max_members then
      raise exception 'group is full' using errcode = '54000';
    end if;
    insert into public.group_members (group_id, user_id, role) values (g.id, v_me, 'member') on conflict do nothing;
  end if;
  return jsonb_build_object('id', g.id, 'name', g.name);
end; $$;

-- ---------------------------------------------------------------------------
-- Group list and room roster from real focus sessions
-- ---------------------------------------------------------------------------
drop function if exists public.list_groups();
create function public.list_groups() returns table(
  id uuid, name text, description text, category text, is_public boolean,
  member_count bigint, focusing_count bigint, is_member boolean, is_owner boolean, invite_code text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description, g.category, g.is_public,
    (select count(*) from public.group_members m where m.group_id = g.id),
    (select count(*) from public.group_members m join public.profiles p on p.id = m.user_id
      where m.group_id = g.id and p.show_activity_status and public.is_focusing(m.user_id)),
    exists(select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid()),
    g.owner_id = auth.uid(),
    -- Members can see (and share) the code; others never see it.
    case when exists(select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid()) then g.invite_code end
  from public.groups g
  where auth.uid() is not null
    and (g.is_public or exists(select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid()))
  order by 8 desc, g.created_at desc
  limit 50;
$$;

drop function if exists public.group_room_members(uuid);
create function public.group_room_members(p_group_id uuid) returns table(
  user_id uuid, username text, display_name text, avatar text, avatar_path text, role text, status text,
  presence_updated_at timestamptz, today_seconds bigint, frame text, effect text)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.username, p.display_name, p.avatar, p.avatar_path, m.role,
    case
      when m.user_id = auth.uid() or p.show_activity_status then
        case when public.is_focusing(m.user_id) then 'focusing'
             when rp.updated_at > now() - interval '3 minutes' and rp.status in ('break', 'idle') then rp.status
             else 'offline' end
      else 'offline' end,
    rp.updated_at,
    -- Today in the member's own timezone; hidden if they don't share focus stats.
    case when m.user_id = auth.uid() or p.show_focus_hours then
      (select coalesce(sum(case when s.status = 'completed' then s.duration_seconds
                                else least(extract(epoch from now() - s.started_at)::bigint, coalesce(s.planned_seconds, 0)) end), 0)
       from public.focus_sessions s, lateral (select coalesce((select timezone from public.user_settings where user_id = m.user_id), 'UTC') tz) z
       where s.user_id = m.user_id and s.planned_seconds is not null
         and (s.status = 'completed' or (s.status = 'running' and s.started_at > now() - interval '4 hours'))
         and s.started_at >= date_trunc('day', now() at time zone z.tz) at time zone z.tz)::bigint
    end,
    p.frame_code, p.effect_code
  from public.group_members m
  left join public.profiles p on p.id = m.user_id
  left join public.room_presence rp on rp.group_id = m.group_id and rp.user_id = m.user_id
  where m.group_id = p_group_id and public.is_group_member(p_group_id)
  order by m.joined_at;
$$;

do $$ declare f text; begin
  foreach f in array array['public.create_group(text, boolean)', 'public.join_group_by_code(text)', 'public.list_groups()', 'public.group_room_members(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Focus completion: group sessions detected from overlapping real sessions.
-- ---------------------------------------------------------------------------
create or replace function public.complete_focus_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid(); s public.focus_sessions%rowtype; up public.user_progress%rowtype;
  v_prev_level integer := 1; v_prev_stage integer := 1; v_stage integer := 1; v_prev_xp bigint := 0;
  v_tz text; v_today date; v_streak integer; v_group uuid; v_before bigint; v_events jsonb; v_gain integer;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into s from public.focus_sessions where id = p_session_id and user_id = v_user for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
  if s.status = 'completed' then
    return jsonb_build_object('session_id', s.id, 'duration_seconds', s.duration_seconds, 'xp', 0, 'already_completed', true);
  end if;
  if s.status <> 'running' then raise exception 'session is %', s.status using errcode = '22023'; end if;
  if extract(epoch from now() - s.started_at) + 5 < s.planned_seconds then
    raise exception 'session has not run for its planned duration' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('hama.evaluate.' || v_user::text, 0));
  select coalesce(max(id), 0) into v_before from public.reward_events where user_id = v_user;

  -- Group session: another member of one of your groups had a focus session
  -- that overlapped this one (real sessions, not client-reported presence).
  select gm.group_id into v_group
  from public.group_members gm
  join public.group_members other on other.group_id = gm.group_id and other.user_id <> v_user
  join public.focus_sessions o on o.user_id = other.user_id and o.status in ('running', 'completed')
    and o.started_at < now() and coalesce(o.ended_at, now()) > s.started_at
  where gm.user_id = v_user
  order by gm.joined_at limit 1;

  update public.focus_sessions set status = 'completed', ended_at = now(), duration_seconds = s.planned_seconds, xp_awarded = true, group_id = v_group
  where id = s.id;

  insert into public.user_progress (user_id) values (v_user) on conflict (user_id) do nothing;
  select level, total_xp into v_prev_level, v_prev_xp from public.user_progress where user_id = v_user;
  select coalesce((select stage from public.world_progress where user_id = v_user), 1) into v_prev_stage;
  perform public.apply_focus_rewards(v_user, s.planned_seconds);
  select coalesce((select stage from public.world_progress where user_id = v_user), 1) into v_stage;

  -- Counters + streak (user's own calendar day).
  select coalesce((select timezone from public.user_settings where user_id = v_user), 'UTC') into v_tz;
  v_today := (now() at time zone v_tz)::date;
  select * into up from public.user_progress where user_id = v_user for update;
  v_streak := case when up.last_focus_day = v_today then greatest(up.current_streak, 1)
                   when up.last_focus_day = v_today - 1 then up.current_streak + 1 else 1 end;
  update public.user_progress set
    total_focus_seconds = total_focus_seconds + s.planned_seconds, session_count = session_count + 1,
    verified_focus_seconds = verified_focus_seconds + s.planned_seconds,
    current_streak = v_streak, longest_streak = greatest(longest_streak, v_streak),
    last_focus_day = greatest(coalesce(last_focus_day, v_today), v_today), updated_at = now()
  where user_id = v_user;

  -- XP: focus time, a daily streak bonus, group bonus.
  if s.planned_seconds >= 300 then
    perform public.grant_xp(v_user, 'focus', s.id::text, greatest(1, s.planned_seconds / 60), jsonb_build_object('seconds', s.planned_seconds));
  end if;
  if v_streak >= 2 then
    perform public.grant_xp(v_user, 'streak', v_today::text, 5 * least(v_streak, 10), jsonb_build_object('streak', v_streak));
  end if;
  if v_group is not null and s.planned_seconds >= 300 then
    perform public.grant_xp(v_user, 'group', s.id::text, 10, jsonb_build_object('group', v_group));
  end if;

  perform public.evaluate_user(v_user);

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'key', key, 'xp', xp, 'data', data) order by id), '[]'), coalesce(sum(xp), 0)
    into v_events, v_gain from public.reward_events where user_id = v_user and id > v_before;
  select * into up from public.user_progress where user_id = v_user;

  return jsonb_build_object(
    'session_id', s.id, 'duration_seconds', s.planned_seconds, 'xp', v_gain, 'already_completed', false,
    'previous_level', v_prev_level, 'level', up.level, 'total_xp', up.total_xp, 'previous_total_xp', v_prev_xp,
    'streak', v_streak, 'previous_stage', v_prev_stage, 'stage', v_stage, 'group', v_group is not null,
    'achievements', coalesce((select jsonb_agg(e->'data'->>'code') from jsonb_array_elements(v_events) e where e->>'kind' = 'achievement'), '[]'),
    'events', v_events,
    'task_id', s.task_id,
    'task_sessions', case when s.task_id is null then 0 else
      (select count(*) from public.focus_sessions t where t.task_id = s.task_id and t.user_id = v_user and t.status = 'completed') end,
    'today_seconds', (select coalesce(sum(duration_seconds), 0) from public.focus_sessions t
      where t.user_id = v_user and t.status = 'completed' and t.started_at >= date_trunc('day', now() at time zone v_tz) at time zone v_tz)
  );
end; $$;
revoke all on function public.complete_focus_session(uuid) from public, anon;
grant execute on function public.complete_focus_session(uuid) to authenticated;

commit;
