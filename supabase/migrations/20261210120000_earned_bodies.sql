-- Earned galaxy bodies: not pickable; awarded automatically, one each time the
-- goal is met.
--   crystal  — a single focus session of 60+ minutes (one per such session)
--   aurora   — 3+ hours of focus in one day (one per day)
--   magnetar — a 7-day focus streak (one on day 7, 14, 21, …)
-- Additive and re-runnable.

create or replace function public.galaxy_kind_level(p_kind text) returns integer
language sql immutable set search_path = public as $$
  select case p_kind
    when 'star' then 1 when 'planet' then 2 when 'moon' then 4 when 'comet' then 6
    when 'ringed' then 8 when 'nebula' then 11 when 'binary' then 14 when 'pulsar' then 18
    when 'blackhole' then 22
    when 'supernova' then 1 when 'quasar' then 1 when 'wormhole' then 1
    when 'crystal' then 1 when 'aurora' then 1 when 'magnetar' then 1
    else null end;
$$;

create or replace function public.galaxy_kind_earned(p_kind text) returns boolean
language sql immutable set search_path = public as $$
  select p_kind in ('crystal', 'aurora', 'magnetar');
$$;

-- Idempotency key for earned bodies (e.g. 'magnetar:2026-12-10').
alter table public.galaxy_bodies add column if not exists award_key text;
do $$ begin
  alter table public.galaxy_bodies add constraint galaxy_bodies_award_key_key unique (award_key);
exception when duplicate_table or duplicate_object then null; end $$;

-- Earned kinds cannot be chosen for a session.
create or replace function public.set_session_galaxy_kind(p_session uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_need integer := public.galaxy_kind_level(p_kind); v_level integer;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if v_need is null or public.galaxy_kind_earned(p_kind) then raise exception 'unknown kind' using errcode = '22023'; end if;
  if public.galaxy_kind_premium(p_kind) and not public.is_premium(v_me) then raise exception 'premium kind' using errcode = '42501'; end if;
  select coalesce((select level from public.user_progress where user_id = v_me), 1) into v_level;
  if v_level < v_need then raise exception 'kind is locked' using errcode = '42501'; end if;
  update public.focus_sessions set galaxy_kind = p_kind
  where id = p_session and user_id = v_me and status = 'running' and session_type = 'focus';
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.galaxy_on_session_complete() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tz text; v_at timestamptz; v_today date; v_day_seconds bigint; v_days date[]; v_streak integer := 0; d date;
begin
  if not (new.status = 'completed' and old.status is distinct from 'completed' and new.session_type = 'focus') then
    return new;
  end if;
  v_at := coalesce(new.ended_at, now());

  -- The body the user picked for this session.
  insert into public.galaxy_bodies (user_id, session_id, kind, minutes, created_at)
  values (new.user_id, new.id, coalesce(new.galaxy_kind, 'star'), greatest(new.duration_seconds, 0) / 60, v_at)
  on conflict (session_id) do nothing;

  -- Crystal World: a full hour in one session.
  if new.duration_seconds >= 3600 then
    insert into public.galaxy_bodies (user_id, kind, minutes, created_at, award_key)
    values (new.user_id, 'crystal', new.duration_seconds / 60, v_at, 'crystal:' || new.id)
    on conflict (award_key) do nothing;
  end if;

  select coalesce((select timezone from public.user_settings where user_id = new.user_id), 'UTC') into v_tz;
  v_today := (v_at at time zone v_tz)::date;

  -- Aurora Giant: 3 hours of focus today.
  select coalesce(sum(duration_seconds), 0) into v_day_seconds from public.focus_sessions
  where user_id = new.user_id and status = 'completed' and session_type = 'focus'
    and (coalesce(ended_at, started_at) at time zone v_tz)::date = v_today;
  if v_day_seconds >= 10800 then
    insert into public.galaxy_bodies (user_id, kind, minutes, created_at, award_key)
    values (new.user_id, 'aurora', v_day_seconds / 60, v_at, 'aurora:' || new.user_id || ':' || v_today)
    on conflict (award_key) do nothing;
  end if;

  -- Magnetar: every 7th consecutive day of focus.
  select array_agg(distinct (coalesce(ended_at, started_at) at time zone v_tz)::date) into v_days from public.focus_sessions
  where user_id = new.user_id and status = 'completed' and session_type = 'focus'
    and coalesce(ended_at, started_at) > now() - interval '800 days';
  d := v_today;
  while v_days is not null and d = any(v_days) loop v_streak := v_streak + 1; d := d - 1; end loop;
  if v_streak > 0 and v_streak % 7 = 0 then
    insert into public.galaxy_bodies (user_id, kind, minutes, created_at, award_key)
    values (new.user_id, 'magnetar', v_streak, v_at, 'magnetar:' || new.user_id || ':' || v_today)
    on conflict (award_key) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.galaxy_on_session_complete() from public, anon, authenticated;

-- Past full-hour sessions earn their crystals too.
insert into public.galaxy_bodies (user_id, kind, minutes, created_at, award_key)
select s.user_id, 'crystal', s.duration_seconds / 60, coalesce(s.ended_at, s.started_at), 'crystal:' || s.id
from public.focus_sessions s
where s.status = 'completed' and s.session_type = 'focus' and s.duration_seconds >= 3600
on conflict (award_key) do nothing;
