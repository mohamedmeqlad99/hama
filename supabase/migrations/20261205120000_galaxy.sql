-- Galaxy: every completed focus session adds one celestial body to the user's
-- galaxy. The kind (star, planet, comet, ...) is picked on the Focus page when
-- the session starts; rarer kinds unlock with level. Additive and re-runnable.

-- Unlock level per kind. Keep in sync with lib/galaxy.ts (GALAXY_KINDS).
create or replace function public.galaxy_kind_level(p_kind text) returns integer
language sql immutable set search_path = public as $$
  select case p_kind
    when 'star' then 1 when 'planet' then 2 when 'moon' then 4 when 'comet' then 6
    when 'ringed' then 8 when 'nebula' then 11 when 'binary' then 14 when 'pulsar' then 18
    when 'blackhole' then 22 else null end;
$$;

alter table public.focus_sessions add column if not exists galaxy_kind text;

create table if not exists public.galaxy_bodies (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid unique references public.focus_sessions(id) on delete cascade,
  kind text not null check (public.galaxy_kind_level(kind) is not null),
  seed integer not null default (floor(random() * 2147483647))::integer,
  minutes integer not null default 25 check (minutes >= 0),
  created_at timestamptz not null default now()
);
create index if not exists galaxy_bodies_user_idx on public.galaxy_bodies (user_id, id);
alter table public.galaxy_bodies enable row level security;
drop policy if exists "Read own galaxy" on public.galaxy_bodies;
create policy "Read own galaxy" on public.galaxy_bodies for select to authenticated using (auth.uid() = user_id);
revoke insert, update, delete on public.galaxy_bodies from anon, authenticated;

-- Choose what the running session will become. Locked kinds are refused.
create or replace function public.set_session_galaxy_kind(p_session uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_need integer := public.galaxy_kind_level(p_kind); v_level integer;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if v_need is null then raise exception 'unknown kind' using errcode = '22023'; end if;
  select coalesce((select level from public.user_progress where user_id = v_me), 1) into v_level;
  if v_level < v_need then raise exception 'kind is locked' using errcode = '42501'; end if;
  update public.focus_sessions set galaxy_kind = p_kind
  where id = p_session and user_id = v_me and status = 'running' and session_type = 'focus';
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.set_session_galaxy_kind(uuid, text) from public, anon;
grant execute on function public.set_session_galaxy_kind(uuid, text) to authenticated;

-- A focus session turning 'completed' adds its body (once).
create or replace function public.galaxy_on_session_complete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.session_type = 'focus' then
    insert into public.galaxy_bodies (user_id, session_id, kind, minutes, created_at)
    values (new.user_id, new.id, coalesce(new.galaxy_kind, 'star'), greatest(new.duration_seconds, 0) / 60, coalesce(new.ended_at, now()))
    on conflict (session_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.galaxy_on_session_complete() from public, anon, authenticated;
drop trigger if exists galaxy_on_session_complete on public.focus_sessions;
create trigger galaxy_on_session_complete after update of status on public.focus_sessions
  for each row execute function public.galaxy_on_session_complete();

-- Past sessions become stars, so nobody starts with an empty sky.
insert into public.galaxy_bodies (user_id, session_id, kind, minutes, created_at)
select s.user_id, s.id, 'star', greatest(s.duration_seconds, 0) / 60, coalesce(s.ended_at, s.started_at)
from public.focus_sessions s
where s.status = 'completed' and s.session_type = 'focus'
on conflict (session_id) do nothing;

-- A user's galaxy, visible to themselves, friends, or anyone if the profile is public.
create or replace function public.get_galaxy(p_username text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := auth.uid(); p public.profiles%rowtype; v_state text;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_username is null then select * into p from public.profiles where id = v_me;
  else select * into p from public.profiles where lower(username) = lower(btrim(p_username)); end if;
  if not found then
    if p_username is not null then return null; end if;
    p.id := v_me;
  end if;
  v_state := case when p.id = v_me then 'self' else public.friendship_state(v_me, p.id) end;
  if not (v_state in ('self', 'friends') or coalesce(p.is_public, false)) then return null; end if;
  return jsonb_build_object(
    'level', coalesce((select level from public.user_progress where user_id = p.id), 1),
    'bodies', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'seed', b.seed, 'minutes', b.minutes, 'created_at', b.created_at) order by b.id)
      from (select * from public.galaxy_bodies where user_id = p.id order by id desc limit 2000) b), '[]'));
end $$;
revoke all on function public.get_galaxy(text) from public, anon;
grant execute on function public.get_galaxy(text) to authenticated;
