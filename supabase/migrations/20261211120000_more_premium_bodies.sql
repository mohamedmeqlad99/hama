-- Three more premium bodies (Dyson Sphere, Spiral Galaxy, Cosmic Eye), and a
-- harder Crystal World: a single 2-hour session (was 1 hour). Crystals already
-- awarded are kept. Additive and re-runnable.

create or replace function public.galaxy_kind_level(p_kind text) returns integer
language sql immutable set search_path = public as $$
  select case p_kind
    when 'star' then 1 when 'planet' then 2 when 'moon' then 4 when 'comet' then 6
    when 'ringed' then 8 when 'nebula' then 11 when 'binary' then 14 when 'pulsar' then 18
    when 'blackhole' then 22
    when 'supernova' then 1 when 'quasar' then 1 when 'wormhole' then 1
    when 'dyson' then 1 when 'spiral' then 1 when 'eye' then 1
    when 'crystal' then 1 when 'aurora' then 1 when 'magnetar' then 1
    else null end;
$$;

create or replace function public.galaxy_kind_premium(p_kind text) returns boolean
language sql immutable set search_path = public as $$
  select p_kind in ('supernova', 'quasar', 'wormhole', 'dyson', 'spiral', 'eye');
$$;

create or replace function public.galaxy_on_session_complete() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tz text; v_at timestamptz; v_today date; v_day_seconds bigint; v_days date[]; v_streak integer := 0; d date;
begin
  if not (new.status = 'completed' and old.status is distinct from 'completed' and new.session_type = 'focus') then
    return new;
  end if;
  v_at := coalesce(new.ended_at, now());

  insert into public.galaxy_bodies (user_id, session_id, kind, minutes, created_at)
  values (new.user_id, new.id, coalesce(new.galaxy_kind, 'star'), greatest(new.duration_seconds, 0) / 60, v_at)
  on conflict (session_id) do nothing;

  -- Crystal World: two unbroken hours in one session.
  if new.duration_seconds >= 7200 then
    insert into public.galaxy_bodies (user_id, kind, minutes, created_at, award_key)
    values (new.user_id, 'crystal', new.duration_seconds / 60, v_at, 'crystal:' || new.id)
    on conflict (award_key) do nothing;
  end if;

  select coalesce((select timezone from public.user_settings where user_id = new.user_id), 'UTC') into v_tz;
  v_today := (v_at at time zone v_tz)::date;

  select coalesce(sum(duration_seconds), 0) into v_day_seconds from public.focus_sessions
  where user_id = new.user_id and status = 'completed' and session_type = 'focus'
    and (coalesce(ended_at, started_at) at time zone v_tz)::date = v_today;
  if v_day_seconds >= 10800 then
    insert into public.galaxy_bodies (user_id, kind, minutes, created_at, award_key)
    values (new.user_id, 'aurora', v_day_seconds / 60, v_at, 'aurora:' || new.user_id || ':' || v_today)
    on conflict (award_key) do nothing;
  end if;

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
