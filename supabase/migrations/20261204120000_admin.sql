-- Hama admin: admin role, suspensions, anonymous visit analytics, admin-only
-- analytics and moderation RPCs, and an audit log of admin actions.
--
-- Requires the previous migrations. Additive and idempotent.
-- Granting admin is deliberately NOT possible from the app the first time;
-- run once in the SQL editor (replace the email):
--   insert into public.app_admins (user_id)
--   select id from auth.users where email = 'you@example.com' on conflict do nothing;

begin;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.user_suspensions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text not null default '',
  suspended_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
-- One row per browser per UTC day. visitor_id is a random id kept in the
-- browser (no personal data); user_id is filled when the visitor is signed in.
create table if not exists public.site_visits (
  day date not null,
  visitor_id uuid not null,
  user_id uuid references auth.users(id) on delete set null,
  first_seen_at timestamptz not null default now(),
  primary key (day, visitor_id)
);
create index if not exists site_visits_user_day_idx on public.site_visits (user_id, day);
create table if not exists public.admin_actions (
  id bigint generated always as identity primary key,
  admin_id uuid references auth.users(id) on delete set null,
  action text not null,
  target text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
alter table public.user_suspensions enable row level security;
alter table public.site_visits enable row level security;
alter table public.admin_actions enable row level security;
-- No client policies: everything goes through the functions below.
revoke all on public.app_admins, public.user_suspensions, public.site_visits, public.admin_actions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Role helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_admin(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user is not null and exists (select 1 from public.app_admins where user_id = p_user);
$$;
create or replace function public.is_suspended(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select p_user is not null and exists (select 1 from public.user_suspensions where user_id = p_user);
$$;
create or replace function public.assert_not_suspended() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_suspended(auth.uid()) then raise exception 'account suspended' using errcode = '42501'; end if;
end; $$;
create or replace function public.assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin(auth.uid()) then raise exception 'admin only' using errcode = '42501'; end if;
end; $$;
revoke all on function public.is_admin(uuid) from public, anon, authenticated;
revoke all on function public.is_suspended(uuid) from public, anon, authenticated;
revoke all on function public.assert_not_suspended() from public, anon, authenticated;
revoke all on function public.assert_admin() from public, anon, authenticated;

create or replace function public.my_account_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('admin', public.is_admin(auth.uid()), 'suspended', public.is_suspended(auth.uid()),
    'reason', (select reason from public.user_suspensions where user_id = auth.uid()));
$$;

-- ---------------------------------------------------------------------------
-- Suspended accounts can read but not write. Restrictive policies apply on
-- top of the existing permissive ones for direct table writes.
-- ---------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['tasks', 'group_messages', 'group_members', 'room_presence', 'groups', 'follows', 'profiles'] loop
    execute format('drop policy if exists "No inserts while suspended" on public.%I', t);
    execute format('drop policy if exists "No updates while suspended" on public.%I', t);
    execute format('create policy "No inserts while suspended" on public.%I as restrictive for insert to authenticated with check (not public.is_suspended(auth.uid()))', t);
    execute format('create policy "No updates while suspended" on public.%I as restrictive for update to authenticated using (not public.is_suspended(auth.uid())) with check (not public.is_suspended(auth.uid()))', t);
  end loop;
end $$;
grant execute on function public.is_suspended(uuid) to authenticated;

-- RPCs that write through SECURITY DEFINER get an explicit check
-- (same definitions as before plus perform public.assert_not_suspended()).
create or replace function public.start_focus_session(p_planned_seconds integer, p_task_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid := auth.uid(); v_task uuid := p_task_id; v_id uuid;
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.assert_not_suspended();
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

create or replace function public.send_friend_request(p_target uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); f public.friendships%rowtype;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.assert_not_suspended();
  if p_target is null or p_target = v_me then raise exception 'cannot befriend yourself' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_target and username is not null) then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  select * into f from public.friendships where user_low = least(v_me, p_target) and user_high = greatest(v_me, p_target) for update;
  if found then
    if f.status = 'pending' and f.requester_id = p_target then
      -- They already asked: sending back means yes.
      update public.friendships set status = 'accepted', responded_at = now() where user_low = f.user_low and user_high = f.user_high;
    end if;
    return public.friendship_state(v_me, p_target);
  end if;
  if (select count(*) from public.friendships where requester_id = v_me and status = 'pending') >= 100 then
    raise exception 'too many pending requests' using errcode = '54000';
  end if;
  insert into public.friendships (user_low, user_high, requester_id) values (least(v_me, p_target), greatest(v_me, p_target), v_me)
  on conflict do nothing;
  return public.friendship_state(v_me, p_target);
end; $$;

create or replace function public.create_group(p_name text, p_secret boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_name text := btrim(coalesce(p_name, '')); v_id uuid; v_code text;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.assert_not_suspended();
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
  perform public.assert_not_suspended();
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
-- Visit tracking (anonymous and signed-in)
-- ---------------------------------------------------------------------------
create or replace function public.record_visit(p_visitor uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.site_visits (day, visitor_id, user_id)
  values ((now() at time zone 'UTC')::date, p_visitor, auth.uid())
  on conflict (day, visitor_id) do update set user_id = coalesce(public.site_visits.user_id, excluded.user_id);
$$;

-- ---------------------------------------------------------------------------
-- Admin: analytics
-- ---------------------------------------------------------------------------
create or replace function public.admin_overview(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_days integer := least(greatest(coalesce(p_days, 30), 7), 180); v_today date := (now() at time zone 'UTC')::date;
begin
  perform public.assert_admin();
  return jsonb_build_object(
    'totals', jsonb_build_object(
      'users', (select count(*) from auth.users),
      'new_today', (select count(*) from auth.users where created_at >= v_today::timestamp at time zone 'UTC'),
      'new_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
      'dau', (select count(distinct user_id) from public.site_visits where day = v_today and user_id is not null),
      'wau', (select count(distinct user_id) from public.site_visits where day > v_today - 7 and user_id is not null),
      'mau', (select count(distinct user_id) from public.site_visits where day > v_today - 30 and user_id is not null),
      'visitors_today', (select count(*) from public.site_visits where day = v_today),
      'visitors_7d', (select count(distinct visitor_id) from public.site_visits where day > v_today - 7),
      'sessions_today', (select count(*) from public.focus_sessions where status = 'completed' and started_at >= v_today::timestamp at time zone 'UTC'),
      'sessions_7d', (select count(*) from public.focus_sessions where status = 'completed' and started_at > now() - interval '7 days'),
      'focusing_now', (select count(distinct user_id) from public.focus_sessions where status = 'running' and started_at > now() - interval '4 hours'
                         and started_at + make_interval(secs => coalesce(planned_seconds, 0)) > now()),
      'focus_hours_total', round(coalesce((select sum(duration_seconds) from public.focus_sessions where status = 'completed'), 0) / 3600.0, 1),
      'focus_hours_7d', round(coalesce((select sum(duration_seconds) from public.focus_sessions where status = 'completed' and started_at > now() - interval '7 days'), 0) / 3600.0, 1),
      'groups', (select count(*) from public.groups),
      'secret_groups', (select count(*) from public.groups where not is_public),
      'messages_7d', (select count(*) from public.group_messages where created_at > now() - interval '7 days'),
      'friendships', (select count(*) from public.friendships where status = 'accepted'),
      'tasks_done_7d', (select count(*) from public.tasks where completed and completed_at > now() - interval '7 days'),
      'suspended', (select count(*) from public.user_suspensions),
      'admins', (select count(*) from public.app_admins)),
    'series', (select jsonb_agg(jsonb_build_object(
        'day', d,
        'visitors', (select count(*) from public.site_visits v where v.day = d),
        'active_users', (select count(distinct user_id) from public.site_visits v where v.day = d and v.user_id is not null),
        'signups', (select count(*) from auth.users u where (u.created_at at time zone 'UTC')::date = d),
        'sessions', (select count(*) from public.focus_sessions s where s.status = 'completed' and (s.started_at at time zone 'UTC')::date = d),
        'focus_minutes', (select coalesce(sum(duration_seconds), 0) / 60 from public.focus_sessions s where s.status = 'completed' and (s.started_at at time zone 'UTC')::date = d)
      ) order by d) from generate_series(v_today - (v_days - 1), v_today, interval '1 day') g(dt), lateral (select g.dt::date d) x),
    'top_week', (select coalesce(jsonb_agg(t order by t.secs desc), '[]') from (
        select p.id, p.username, p.display_name, sum(s.duration_seconds)::bigint secs
        from public.focus_sessions s join public.profiles p on p.id = s.user_id
        where s.status = 'completed' and s.started_at > now() - interval '7 days'
        group by p.id order by secs desc limit 5) t)
  );
end; $$;

-- ---------------------------------------------------------------------------
-- Admin: users
-- ---------------------------------------------------------------------------
create or replace function public.admin_users(p_query text default '', p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(btrim(coalesce(p_query, '')));
begin
  perform public.assert_admin();
  return (
    with base as (
      select u.id, u.email, u.created_at, u.last_sign_in_at, p.username, p.display_name, p.avatar_path, p.avatar,
             p.last_seen_at, p.leaderboard_visibility, coalesce(up.level, 1) level, coalesce(up.total_xp, 0) total_xp,
             coalesce(up.session_count, 0) sessions, coalesce(up.total_focus_seconds, 0) focus_seconds,
             public.is_admin(u.id) is_admin, sus.reason suspended_reason, (sus.user_id is not null) suspended,
             (select array_agg(i.provider) from auth.identities i where i.user_id = u.id) providers
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.user_progress up on up.user_id = u.id
      left join public.user_suspensions sus on sus.user_id = u.id
      where q = '' or position(q in lower(coalesce(u.email, ''))) > 0 or position(q in lower(coalesce(p.username, ''))) > 0
         or position(q in lower(coalesce(p.display_name, ''))) > 0
    )
    select jsonb_build_object('total', (select count(*) from base),
      'users', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc) from (
        select * from base order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'))
  );
end; $$;

create or replace function public.admin_set_suspended(p_user uuid, p_suspended boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  if p_user = auth.uid() then raise exception 'you cannot suspend yourself' using errcode = '22023'; end if;
  if public.is_admin(p_user) and p_suspended then raise exception 'remove admin first' using errcode = '22023'; end if;
  if p_suspended then
    insert into public.user_suspensions (user_id, reason, suspended_by) values (p_user, left(coalesce(p_reason, ''), 300), auth.uid())
    on conflict (user_id) do update set reason = excluded.reason, suspended_by = excluded.suspended_by, created_at = now();
    -- Stop any running session and drop live presence.
    update public.focus_sessions set status = 'abandoned', ended_at = now() where user_id = p_user and status = 'running';
    delete from public.room_presence where user_id = p_user;
  else
    delete from public.user_suspensions where user_id = p_user;
  end if;
  insert into public.admin_actions (admin_id, action, target, details)
  values (auth.uid(), case when p_suspended then 'suspend' else 'unsuspend' end, p_user::text, jsonb_build_object('reason', p_reason));
end; $$;

create or replace function public.admin_set_admin(p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  if p_user = auth.uid() and not p_admin then raise exception 'you cannot remove your own admin role' using errcode = '22023'; end if;
  if p_admin then
    insert into public.app_admins (user_id) values (p_user) on conflict do nothing;
    delete from public.user_suspensions where user_id = p_user;
  else
    delete from public.app_admins where user_id = p_user;
  end if;
  insert into public.admin_actions (admin_id, action, target) values (auth.uid(), case when p_admin then 'grant_admin' else 'revoke_admin' end, p_user::text);
end; $$;

create or replace function public.admin_set_leaderboard_hidden(p_user uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  update public.profiles set leaderboard_visibility = case when p_hidden then 'hidden' else 'public' end where id = p_user;
  insert into public.admin_actions (admin_id, action, target) values (auth.uid(), case when p_hidden then 'hide_leaderboard' else 'show_leaderboard' end, p_user::text);
end; $$;

-- ---------------------------------------------------------------------------
-- Admin: groups and messages
-- ---------------------------------------------------------------------------
create or replace function public.admin_groups(p_query text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := lower(btrim(coalesce(p_query, '')));
begin
  perform public.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select g.id, g.name, g.is_public, g.created_at, p.username owner_username,
      (select count(*) from public.group_members m where m.group_id = g.id) members,
      (select count(*) from public.group_messages gm where gm.group_id = g.id) messages
    from public.groups g left join public.profiles p on p.id = g.owner_id
    where q = '' or position(q in lower(g.name)) > 0
    order by g.created_at desc limit 200) x), '[]');
end; $$;

create or replace function public.admin_delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  perform public.assert_admin();
  select name into v_name from public.groups where id = p_group;
  delete from public.groups where id = p_group;
  insert into public.admin_actions (admin_id, action, target, details) values (auth.uid(), 'delete_group', p_group::text, jsonb_build_object('name', v_name));
end; $$;

create or replace function public.admin_messages(p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select m.id, m.body, m.created_at, g.name group_name, g.id group_id, p.username, p.display_name, m.user_id
    from public.group_messages m join public.groups g on g.id = m.group_id left join public.profiles p on p.id = m.user_id
    order by m.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 300)) x), '[]');
end; $$;

create or replace function public.admin_delete_message(p_message uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  delete from public.group_messages where id = p_message;
  insert into public.admin_actions (admin_id, action, target) values (auth.uid(), 'delete_message', p_message::text);
end; $$;

create or replace function public.admin_recent_actions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select a.id, a.action, a.target, a.details, a.created_at, p.username admin_username,
      (select username from public.profiles where id::text = a.target) target_username
    from public.admin_actions a left join public.profiles p on p.id = a.admin_id
    order by a.created_at desc limit 50) x), '[]');
end; $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['public.my_account_status()', 'public.admin_overview(integer)', 'public.admin_users(text, integer, integer)',
    'public.admin_set_suspended(uuid, boolean, text)', 'public.admin_set_admin(uuid, boolean)', 'public.admin_set_leaderboard_hidden(uuid, boolean)',
    'public.admin_groups(text)', 'public.admin_delete_group(uuid)', 'public.admin_messages(integer)', 'public.admin_delete_message(uuid)',
    'public.admin_recent_actions()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.record_visit(uuid) from public;
grant execute on function public.record_visit(uuid) to anon, authenticated;

commit;
