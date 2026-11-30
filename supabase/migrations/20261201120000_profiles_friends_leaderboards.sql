-- Hama: public profiles, avatars (Storage), friendships, streaks,
-- achievements and leaderboards.
--
-- Requires 20261130120000_harden_social_and_progress.sql. Additive and
-- idempotent: safe to re-run; never deletes user rows (it only normalises
-- invalid timezone strings to 'UTC' and recomputes derived counters).
--
-- Integrity rule: anything competitive (leaderboards, streaks) counts only
-- server-verified sessions, i.e. ones created through start_focus_session
-- (planned_seconds is not null). Older client-inserted sessions still count
-- toward a user's own totals but can't move them up a ranking.

begin;

-- ---------------------------------------------------------------------------
-- Timezones: stored values are always valid, so per-row conversions are safe.
-- ---------------------------------------------------------------------------
create or replace function public.safe_tz(p_tz text) returns text
language sql stable set search_path = public as $$
  select case when p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;
$$;

update public.user_settings set timezone = 'UTC'
  where timezone is null or timezone not in (select name from pg_timezone_names);

create or replace function public.normalize_settings_timezone() returns trigger
language plpgsql set search_path = public as $$
begin new.timezone := public.safe_tz(new.timezone); return new; end; $$;
drop trigger if exists user_settings_timezone on public.user_settings;
create trigger user_settings_timezone before insert or update of timezone on public.user_settings
  for each row execute function public.normalize_settings_timezone();

-- ---------------------------------------------------------------------------
-- Profile fields
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists avatar_path text;
alter table public.profiles add column if not exists leaderboard_visibility text not null default 'public';
alter table public.profiles add column if not exists show_activity_status boolean not null default true;
alter table public.profiles add column if not exists last_seen_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_leaderboard_visibility') then
    alter table public.profiles add constraint profiles_leaderboard_visibility
      check (leaderboard_visibility in ('public', 'friends', 'hidden'));
  end if;
  -- Avatars must live in the owner's own Storage folder: "<user id>/<file>".
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_path_own_folder') then
    alter table public.profiles add constraint profiles_avatar_path_own_folder
      check (avatar_path is null or (avatar_path like id::text || '/%' and avatar_path !~ '\.\.' and char_length(avatar_path) <= 200));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_display_name_length') then
    alter table public.profiles add constraint profiles_display_name_length check (char_length(coalesce(display_name, '')) <= 40) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_bio_length') then
    alter table public.profiles add constraint profiles_bio_length check (char_length(coalesce(bio, '')) <= 280) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Avatar storage: public-read bucket, each user writes only their own folder.
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists "Avatar owners read own folder" on storage.objects';
    execute 'drop policy if exists "Avatar owners upload to own folder" on storage.objects';
    execute 'drop policy if exists "Avatar owners update own folder" on storage.objects';
    execute 'drop policy if exists "Avatar owners delete own folder" on storage.objects';
    execute $p$create policy "Avatar owners read own folder" on storage.objects for select to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "Avatar owners upload to own folder" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "Avatar owners update own folder" on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
    execute $p$create policy "Avatar owners delete own folder" on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  else
    raise notice 'storage schema not found: avatar bucket and policies skipped';
  end if;
exception when insufficient_privilege then
  -- Some projects don't let the SQL editor role manage storage policies.
  -- Don't abort the whole migration; create the bucket/policies in the dashboard instead.
  raise warning 'avatar storage setup skipped (%). Create a public "avatars" bucket and owner-folder policies in Storage.', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- Progress counters (maintained by complete_focus_session)
-- ---------------------------------------------------------------------------
alter table public.user_progress add column if not exists total_focus_seconds bigint not null default 0;
alter table public.user_progress add column if not exists session_count integer not null default 0;
alter table public.user_progress add column if not exists verified_focus_seconds bigint not null default 0;
alter table public.user_progress add column if not exists verified_xp bigint not null default 0;
alter table public.user_progress add column if not exists current_streak integer not null default 0;
alter table public.user_progress add column if not exists longest_streak integer not null default 0;
alter table public.user_progress add column if not exists last_focus_day date;

create index if not exists sessions_verified_started_idx on public.focus_sessions (started_at)
  where status = 'completed' and planned_seconds is not null;
create index if not exists sessions_running_idx on public.focus_sessions (user_id) where status = 'running';

-- Recompute counters from sessions (idempotent).
insert into public.user_progress (user_id)
  select distinct user_id from public.focus_sessions where status = 'completed'
  on conflict (user_id) do nothing;
update public.user_progress up set
  total_focus_seconds = s.total, session_count = s.cnt, verified_focus_seconds = s.vsec, verified_xp = s.vxp
from (
  select user_id, sum(duration_seconds)::bigint total, count(*)::int cnt,
         coalesce(sum(duration_seconds) filter (where planned_seconds is not null), 0)::bigint vsec,
         coalesce(sum(case when planned_seconds is not null and duration_seconds >= 300 then greatest(1, duration_seconds / 60) else 0 end), 0)::bigint vxp
  from public.focus_sessions where status = 'completed' group by user_id
) s where s.user_id = up.user_id;

-- Streaks from verified sessions, by calendar day in each user's timezone.
with days as (
  select distinct s.user_id, (s.started_at at time zone coalesce(us.timezone, 'UTC'))::date d
  from public.focus_sessions s left join public.user_settings us on us.user_id = s.user_id
  where s.status = 'completed' and s.planned_seconds is not null
), grp as (
  select user_id, d, d - (row_number() over (partition by user_id order by d))::int g from days
), runs as (
  select user_id, max(d) last_d, count(*)::int len from grp group by user_id, g
), agg as (
  select distinct on (user_id) user_id, last_d, len cur, max(len) over (partition by user_id) longest
  from runs order by user_id, last_d desc
)
update public.user_progress up set current_streak = agg.cur, longest_streak = agg.longest, last_focus_day = agg.last_d
from agg where agg.user_id = up.user_id;

-- Streak as of today: a streak survives until the end of the day after the last session.
create or replace function public.effective_streak(p_current integer, p_last_day date, p_tz text) returns integer
language sql stable set search_path = public as $$
  select case when p_last_day is not null and p_last_day >= (now() at time zone coalesce(p_tz, 'UTC'))::date - 1
              then coalesce(p_current, 0) else 0 end;
$$;

-- ---------------------------------------------------------------------------
-- Achievements
-- ---------------------------------------------------------------------------
create table if not exists public.achievements (
  code text primary key,
  metric text not null check (metric in ('sessions', 'focus_seconds', 'streak', 'level', 'single_session')),
  threshold bigint not null,
  sort integer not null default 0
);
insert into public.achievements (code, metric, threshold, sort) values
  ('first_focus', 'sessions', 1, 10), ('sessions_10', 'sessions', 10, 20), ('sessions_50', 'sessions', 50, 30), ('sessions_100', 'sessions', 100, 40),
  ('hours_10', 'focus_seconds', 36000, 50), ('hours_50', 'focus_seconds', 180000, 60), ('hours_100', 'focus_seconds', 360000, 70),
  ('streak_3', 'streak', 3, 80), ('streak_7', 'streak', 7, 90), ('streak_30', 'streak', 30, 100),
  ('level_5', 'level', 5, 110), ('level_10', 'level', 10, 120), ('marathon', 'single_session', 5400, 130)
on conflict (code) do update set metric = excluded.metric, threshold = excluded.threshold, sort = excluded.sort;

create table if not exists public.user_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null references public.achievements(code) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, code)
);
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
drop policy if exists "Read achievements" on public.achievements;
drop policy if exists "Read own achievements" on public.user_achievements;
create policy "Read achievements" on public.achievements for select to authenticated using (true);
create policy "Read own achievements" on public.user_achievements for select to authenticated using (auth.uid() = user_id);
revoke all on public.achievements, public.user_achievements from anon, authenticated;
grant select on public.achievements, public.user_achievements to authenticated;

create or replace function public.award_achievements(p_user uuid, p_session_seconds integer) returns text[]
language plpgsql security definer set search_path = public as $$
declare v_codes text[];
begin
  with ins as (
    insert into public.user_achievements (user_id, code)
    select p_user, a.code from public.achievements a join public.user_progress up on up.user_id = p_user
    where (a.metric = 'sessions' and up.session_count >= a.threshold)
       or (a.metric = 'focus_seconds' and up.total_focus_seconds >= a.threshold)
       or (a.metric = 'streak' and up.longest_streak >= a.threshold)
       or (a.metric = 'level' and up.level >= a.threshold)
       or (a.metric = 'single_session' and coalesce(p_session_seconds, 0) >= a.threshold)
    on conflict do nothing returning code
  ) select coalesce(array_agg(code), '{}') into v_codes from ins;
  return v_codes;
end; $$;
revoke all on function public.award_achievements(uuid, integer) from public, anon, authenticated;

select public.award_achievements(up.user_id,
  (select max(duration_seconds) from public.focus_sessions s where s.user_id = up.user_id and s.status = 'completed' and s.planned_seconds is not null))
from public.user_progress up;

-- ---------------------------------------------------------------------------
-- Focus completion: rewards + counters + streak + achievements, atomically.
-- ---------------------------------------------------------------------------
create or replace function public.complete_focus_session(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid(); s public.focus_sessions%rowtype; up public.user_progress%rowtype;
  v_xp integer := 0; v_prev_level integer := 1; v_prev_stage integer := 1; v_stage integer := 1;
  v_tz text; v_today date; v_streak integer; v_codes text[] := '{}';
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

  update public.focus_sessions set status = 'completed', ended_at = now(), duration_seconds = s.planned_seconds, xp_awarded = true where id = s.id;

  insert into public.user_progress (user_id) values (v_user) on conflict (user_id) do nothing;
  select level into v_prev_level from public.user_progress where user_id = v_user;
  select coalesce((select stage from public.world_progress where user_id = v_user), 1) into v_prev_stage;
  v_xp := public.apply_focus_rewards(v_user, s.planned_seconds);
  select coalesce((select stage from public.world_progress where user_id = v_user), 1) into v_stage;

  select coalesce((select timezone from public.user_settings where user_id = v_user), 'UTC') into v_tz;
  v_today := (now() at time zone v_tz)::date;
  select * into up from public.user_progress where user_id = v_user for update;
  v_streak := case when up.last_focus_day = v_today then greatest(up.current_streak, 1)
                   when up.last_focus_day = v_today - 1 then up.current_streak + 1 else 1 end;
  update public.user_progress set
    total_focus_seconds = total_focus_seconds + s.planned_seconds, session_count = session_count + 1,
    verified_focus_seconds = verified_focus_seconds + s.planned_seconds, verified_xp = verified_xp + v_xp,
    current_streak = v_streak, longest_streak = greatest(longest_streak, v_streak),
    last_focus_day = greatest(coalesce(last_focus_day, v_today), v_today), updated_at = now()
  where user_id = v_user returning * into up;

  v_codes := public.award_achievements(v_user, s.planned_seconds);

  return jsonb_build_object(
    'session_id', s.id, 'duration_seconds', s.planned_seconds, 'xp', v_xp, 'already_completed', false,
    'previous_level', v_prev_level, 'level', up.level, 'total_xp', up.total_xp,
    'streak', v_streak, 'previous_stage', v_prev_stage, 'stage', v_stage, 'achievements', to_jsonb(v_codes),
    'task_id', s.task_id,
    'task_sessions', case when s.task_id is null then 0 else
      (select count(*) from public.focus_sessions t where t.task_id = s.task_id and t.user_id = v_user and t.status = 'completed') end,
    'today_seconds', (select coalesce(sum(duration_seconds), 0) from public.focus_sessions t
      where t.user_id = v_user and t.status = 'completed'
        and t.started_at >= date_trunc('day', now() at time zone v_tz) at time zone v_tz)
  );
end; $$;
revoke all on function public.complete_focus_session(uuid) from public, anon;
grant execute on function public.complete_focus_session(uuid) to authenticated;

-- Ending a session early marks it abandoned so it stops showing as "focusing".
create or replace function public.cancel_focus_session(p_session_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.focus_sessions set status = 'abandoned', ended_at = now()
  where id = p_session_id and user_id = auth.uid() and status = 'running';
$$;

-- ---------------------------------------------------------------------------
-- Friendships: one row per pair; changed only through the RPCs below.
-- ---------------------------------------------------------------------------
create table if not exists public.friendships (
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (user_low, user_high),
  check (user_low < user_high),
  check (requester_id in (user_low, user_high))
);
create index if not exists friendships_high_idx on public.friendships (user_high);
alter table public.friendships enable row level security;
drop policy if exists "Read own friendships" on public.friendships;
create policy "Read own friendships" on public.friendships for select to authenticated
  using (auth.uid() = user_low or auth.uid() = user_high);
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

create or replace function public.are_friends(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friendships
                 where user_low = least(p_a, p_b) and user_high = greatest(p_a, p_b) and status = 'accepted');
$$;

-- 'self' | 'friends' | 'outgoing' | 'incoming' | 'none', from p_viewer's side.
create or replace function public.friendship_state(p_viewer uuid, p_target uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_viewer = p_target then 'self'
    when f.status = 'accepted' then 'friends'
    when f.status = 'pending' and f.requester_id = p_viewer then 'outgoing'
    when f.status = 'pending' then 'incoming'
    else 'none' end
  from (select 1) one
  left join public.friendships f on f.user_low = least(p_viewer, p_target) and f.user_high = greatest(p_viewer, p_target);
$$;
revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;
revoke all on function public.friendship_state(uuid, uuid) from public, anon, authenticated;

create or replace function public.send_friend_request(p_target uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); f public.friendships%rowtype;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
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

create or replace function public.cancel_friend_request(p_target uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  delete from public.friendships where user_low = least(v_me, p_target) and user_high = greatest(v_me, p_target)
    and status = 'pending' and requester_id = v_me;
  return public.friendship_state(v_me, p_target);
end; $$;

create or replace function public.respond_friend_request(p_target uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.friendships where user_low = least(v_me, p_target) and user_high = greatest(v_me, p_target)
                 and status = 'pending' and requester_id = p_target) then
    raise exception 'no pending request from this user' using errcode = '22023';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted', responded_at = now()
      where user_low = least(v_me, p_target) and user_high = greatest(v_me, p_target);
  else
    delete from public.friendships where user_low = least(v_me, p_target) and user_high = greatest(v_me, p_target);
  end if;
  return public.friendship_state(v_me, p_target);
end; $$;

create or replace function public.remove_friend(p_target uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  delete from public.friendships where user_low = least(v_me, p_target) and user_high = greatest(v_me, p_target) and status = 'accepted';
  return public.friendship_state(v_me, p_target);
end; $$;

-- ---------------------------------------------------------------------------
-- Activity status
-- ---------------------------------------------------------------------------
create or replace function public.touch_last_seen() returns void
language sql security definer set search_path = public as $$
  update public.profiles set last_seen_at = now()
  where id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
$$;

create or replace function public.is_focusing(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.focus_sessions
                 where user_id = p_user and status = 'running' and started_at > now() - interval '4 hours'
                   and started_at + make_interval(secs => coalesce(planned_seconds, 0)) > now());
$$;
revoke all on function public.is_focusing(uuid) from public, anon, authenticated;

-- Card fields safe to show anywhere a user is listed.
create or replace function public.profile_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
    'avatar_path', p.avatar_path, 'avatar', p.avatar,
    'level', coalesce((select level from public.user_progress where user_id = p.id), 1));
$$;
revoke all on function public.profile_card(public.profiles) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Profile page. Visibility: self sees everything; others see full details only
-- if the profile is public or they are friends, and each section honours its
-- show_* flag. Private profiles still show the card so friends can be added.
-- ---------------------------------------------------------------------------
create or replace function public.profile_json(p_target uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid(); p public.profiles%rowtype; up public.user_progress%rowtype; w public.world_progress%rowtype;
  v_state text; v_self boolean; v_full boolean; v_tz text; result jsonb;
begin
  select * into p from public.profiles where id = p_target and username is not null;
  if not found then return null; end if;
  select * into up from public.user_progress where user_id = p.id;
  select * into w from public.world_progress where user_id = p.id;
  select coalesce((select timezone from public.user_settings where user_id = p.id), 'UTC') into v_tz;
  v_state := public.friendship_state(v_me, p.id);
  v_self := v_state = 'self';
  v_full := v_self or p.is_public or v_state = 'friends';

  result := public.profile_card(p) || jsonb_build_object(
    'bio', case when v_full then p.bio else '' end,
    'joined_at', p.created_at, 'total_xp', coalesce(up.total_xp, 0),
    'relationship', v_state, 'private', not v_full,
    'friend_count', (select count(*) from public.friendships where status = 'accepted' and p.id in (user_low, user_high)),
    'world', jsonb_build_object('stage', coalesce(w.stage, 1), 'minutes', coalesce(w.focus_minutes, 0)));

  if v_self then
    result := result || jsonb_build_object('settings', jsonb_build_object(
      'is_public', p.is_public, 'searchable', p.searchable, 'leaderboard_visibility', p.leaderboard_visibility,
      'show_focus_hours', p.show_focus_hours, 'show_achievements', p.show_achievements,
      'show_activity', p.show_activity, 'show_activity_status', p.show_activity_status));
  end if;

  if v_full and (v_self or p.show_focus_hours) then
    result := result || jsonb_build_object('stats', jsonb_build_object(
      'total_focus_seconds', coalesce(up.total_focus_seconds, 0),
      'session_count', coalesce(up.session_count, 0),
      'completed_tasks', (select count(*) from public.tasks where user_id = p.id and completed),
      'current_streak', public.effective_streak(up.current_streak, up.last_focus_day, v_tz),
      'longest_streak', coalesce(up.longest_streak, 0),
      'week_focus_seconds', (select coalesce(sum(duration_seconds), 0) from public.focus_sessions
        where user_id = p.id and status = 'completed' and started_at >= date_trunc('week', now() at time zone v_tz) at time zone v_tz),
      'today_focus_seconds', (select coalesce(sum(duration_seconds), 0) from public.focus_sessions
        where user_id = p.id and status = 'completed' and started_at >= date_trunc('day', now() at time zone v_tz) at time zone v_tz)));
  end if;

  if v_full and (v_self or p.show_achievements) then
    result := result || jsonb_build_object('achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at) order by ua.unlocked_at desc)
      from public.user_achievements ua where ua.user_id = p.id), '[]'::jsonb));
  end if;

  if v_full and (v_self or p.show_activity) then
    result := result || jsonb_build_object('heatmap', coalesce((
      select jsonb_agg(jsonb_build_object('day', d, 'seconds', secs) order by d)
      from (select (started_at at time zone v_tz)::date d, sum(duration_seconds)::bigint secs
            from public.focus_sessions where user_id = p.id and status = 'completed' and started_at > now() - interval '183 days'
            group by 1) h), '[]'::jsonb),
      'timezone', v_tz);
  end if;

  if v_self or (v_full and p.show_activity_status) then
    result := result || jsonb_build_object(
      'online', p.last_seen_at > now() - interval '5 minutes',
      'focusing', public.is_focusing(p.id));
  end if;

  if v_full then
    result := result || jsonb_build_object('groups', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by g.name)
      from public.group_members m join public.groups g on g.id = m.group_id
      where m.user_id = p.id and (g.is_public or public.is_group_member(g.id))), '[]'::jsonb));
  end if;
  return result;
end; $$;
revoke all on function public.profile_json(uuid) from public, anon, authenticated;

create or replace function public.get_profile(p_username text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select id into v_id from public.profiles where lower(username) = lower(btrim(p_username));
  if v_id is null then return null; end if;
  return public.profile_json(v_id);
end; $$;

create or replace function public.get_my_profile() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return public.profile_json(auth.uid());
end; $$;

-- ---------------------------------------------------------------------------
-- Friends page
-- ---------------------------------------------------------------------------
create or replace function public.friends_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return (
    with f as (
      select case when user_low = v_me then user_high else user_low end fid, status, requester_id, created_at, responded_at
      from public.friendships where v_me in (user_low, user_high)
    ), people as (
      select f.*, p, public.profile_card(p) card,
        case when p.show_activity_status then p.last_seen_at > now() - interval '5 minutes' else null end online,
        case when p.show_activity_status and f.status = 'accepted' then public.is_focusing(p.id) else null end focusing
      from f join public.profiles p on p.id = f.fid
    )
    select jsonb_build_object(
      'friends', coalesce((select jsonb_agg(card || jsonb_build_object('online', online, 'focusing', focusing, 'since', responded_at)
        order by coalesce(focusing, false) desc, coalesce(online, false) desc, (p).username) from people where status = 'accepted'), '[]'::jsonb),
      'incoming', coalesce((select jsonb_agg(card || jsonb_build_object('since', created_at) order by created_at desc)
        from people where status = 'pending' and requester_id <> v_me), '[]'::jsonb),
      'outgoing', coalesce((select jsonb_agg(card || jsonb_build_object('since', created_at) order by created_at desc)
        from people where status = 'pending' and requester_id = v_me), '[]'::jsonb),
      'achievements', coalesce((select jsonb_agg(x.item order by x.unlocked_at desc) from (
        select pe.card || jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at) item, ua.unlocked_at
        from people pe join public.user_achievements ua on ua.user_id = pe.fid
        where pe.status = 'accepted' and (pe.p).show_achievements and ua.unlocked_at > now() - interval '14 days'
        order by ua.unlocked_at desc limit 20) x), '[]'::jsonb)
    )
  );
end; $$;

create or replace function public.incoming_friend_request_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.friendships
  where auth.uid() in (user_low, user_high) and status = 'pending' and requester_id <> auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Leaderboards. Day/week/month windows use the viewer's timezone; streaks use
-- each user's own timezone. Only verified sessions count.
-- ---------------------------------------------------------------------------
create or replace function public.leaderboard(p_metric text, p_period text, p_scope text, p_tz text default 'UTC', p_limit integer default 50)
returns table (rank bigint, user_id uuid, username text, display_name text, avatar_path text, avatar text,
               level integer, score bigint, streak integer, is_self boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_me uuid := auth.uid(); v_tz text := public.safe_tz(p_tz); v_start timestamptz;
        v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_metric not in ('focus', 'xp', 'streak') or p_period not in ('day', 'week', 'month', 'all') or p_scope not in ('global', 'friends') then
    raise exception 'invalid leaderboard' using errcode = '22023';
  end if;
  v_start := case p_period
    when 'day' then date_trunc('day', now() at time zone v_tz) at time zone v_tz
    when 'week' then date_trunc('week', now() at time zone v_tz) at time zone v_tz
    when 'month' then date_trunc('month', now() at time zone v_tz) at time zone v_tz end;
  return query
  with friend_ids as (
    select case when f.user_low = v_me then f.user_high else f.user_low end fid
    from public.friendships f where f.status = 'accepted' and v_me in (f.user_low, f.user_high)
  ), eligible as (
    select p.* from public.profiles p
    where p.username is not null and (
      (p_scope = 'global' and p.is_public and p.leaderboard_visibility = 'public')
      or (p_scope = 'friends' and (p.id = v_me or (p.leaderboard_visibility <> 'hidden' and p.id in (select fid from friend_ids)))))
  ), period_focus as (
    select s.user_id uid, sum(s.duration_seconds)::bigint secs from public.focus_sessions s
    where p_metric = 'focus' and v_start is not null and s.status = 'completed' and s.planned_seconds is not null and s.started_at >= v_start
    group by s.user_id
  ), scored as (
    select e.id, e.username, e.display_name, e.avatar_path, e.avatar, coalesce(up.level, 1) lvl,
      public.effective_streak(up.current_streak, up.last_focus_day, us.timezone) cur_streak,
      case p_metric
        when 'focus' then case when v_start is null then coalesce(up.verified_focus_seconds, 0) else coalesce(pf.secs, 0) end
        when 'xp' then coalesce(up.verified_xp, 0)
        else public.effective_streak(up.current_streak, up.last_focus_day, us.timezone)::bigint end sc
    from eligible e
    left join public.user_progress up on up.user_id = e.id
    left join public.user_settings us on us.user_id = e.id
    left join period_focus pf on pf.uid = e.id
  ), ranked as (
    select rank() over (order by s.sc desc) rk, s.* from scored s where s.sc > 0
  )
  select r.rk, r.id, r.username, r.display_name, r.avatar_path, r.avatar, r.lvl, r.sc, r.cur_streak, r.id = v_me
  from ranked r where r.rk <= v_limit or r.id = v_me
  order by r.rk, r.username;
end; $$;

-- Discovery lists (no relationship actions; the UI links to profiles).
create or replace function public.discover_users(p_category text, p_tz text default 'UTC')
returns table (user_id uuid, username text, display_name text, avatar_path text, avatar text, level integer,
               week_focus_seconds bigint, streak integer, achievement_count integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_me uuid := auth.uid(); v_tz text := public.safe_tz(p_tz); v_week timestamptz;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_category not in ('focused', 'rising', 'consistent', 'achievers', 'active') then
    raise exception 'invalid category' using errcode = '22023';
  end if;
  v_week := date_trunc('week', now() at time zone v_tz) at time zone v_tz;
  return query
  with base as (
    select p.*, up.level lvl, up.current_streak, up.last_focus_day, us.timezone tz,
      (select coalesce(sum(s.duration_seconds), 0) from public.focus_sessions s
        where s.user_id = p.id and s.status = 'completed' and s.planned_seconds is not null and s.started_at >= v_week)::bigint wk,
      (select count(*) from public.user_achievements ua where ua.user_id = p.id)::int ach,
      (select count(*) from public.group_messages gm where gm.user_id = p.id and gm.created_at > now() - interval '30 days')::int msgs
    from public.profiles p
    left join public.user_progress up on up.user_id = p.id
    left join public.user_settings us on us.user_id = p.id
    where p.username is not null and p.is_public and p.searchable and p.id <> v_me
  ), scored as (
    select b.*, public.effective_streak(b.current_streak, b.last_focus_day, b.tz) st,
      case p_category
        when 'focused' then case when b.show_focus_hours then b.wk else 0 end
        when 'rising' then case when b.show_focus_hours and b.created_at > now() - interval '30 days' then b.wk else 0 end
        when 'consistent' then case when b.show_focus_hours then public.effective_streak(b.current_streak, b.last_focus_day, b.tz) else 0 end
        when 'achievers' then case when b.show_achievements then b.ach else 0 end
        else b.msgs end::bigint sc
    from base b
  )
  select s.id, s.username, s.display_name, s.avatar_path, s.avatar, coalesce(s.lvl, 1),
    case when s.show_focus_hours then s.wk end, case when s.show_focus_hours then s.st end,
    case when s.show_achievements then s.ach end
  from scored s where s.sc > 0 order by s.sc desc, s.username limit 12;
end; $$;

-- ---------------------------------------------------------------------------
-- Replace earlier list functions so they carry avatar_path (return types changed).
-- ---------------------------------------------------------------------------
drop function if exists public.search_profiles(text);
create function public.search_profiles(p_query text default '') returns table (
  id uuid, username text, display_name text, avatar_path text, avatar text, level integer, bio text)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_path, p.avatar,
         coalesce((select level from public.user_progress where user_id = p.id), 1), p.bio
  from public.profiles p
  where auth.uid() is not null and p.id <> auth.uid()
    and p.is_public and p.searchable and p.username is not null
    and (coalesce(btrim(p_query), '') = ''
         or position(lower(btrim(p_query)) in lower(p.username)) > 0
         or position(lower(btrim(p_query)) in lower(coalesce(p.display_name, ''))) > 0)
  order by p.username
  limit 20;
$$;

drop function if exists public.group_room_members(uuid);
create function public.group_room_members(p_group_id uuid) returns table (
  user_id uuid, username text, display_name text, avatar text, avatar_path text, role text, status text, presence_updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.username, p.display_name, p.avatar, p.avatar_path, m.role,
    case when rp.updated_at > now() - interval '3 minutes' then rp.status else 'offline' end,
    rp.updated_at
  from public.group_members m
  left join public.profiles p on p.id = m.user_id
  left join public.room_presence rp on rp.group_id = m.group_id and rp.user_id = m.user_id
  where m.group_id = p_group_id and public.is_group_member(p_group_id)
  order by m.joined_at;
$$;

-- ---------------------------------------------------------------------------
-- Grants for client-callable functions
-- ---------------------------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array[
    'public.send_friend_request(uuid)', 'public.cancel_friend_request(uuid)', 'public.respond_friend_request(uuid, boolean)',
    'public.remove_friend(uuid)', 'public.touch_last_seen()', 'public.cancel_focus_session(uuid)', 'public.get_profile(text)', 'public.get_my_profile()',
    'public.friends_overview()', 'public.incoming_friend_request_count()',
    'public.leaderboard(text, text, text, text, integer)', 'public.discover_users(text, text)',
    'public.search_profiles(text)', 'public.group_room_members(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.safe_tz(text) from public, anon;
revoke all on function public.effective_streak(integer, date, text) from public, anon;
grant execute on function public.safe_tz(text) to authenticated;
grant execute on function public.effective_streak(integer, date, text) to authenticated;
revoke all on function public.normalize_settings_timezone() from public, anon, authenticated;

commit;
