-- Premium, step 1: a premium status per user that admins grant by hand
-- (optionally for a number of days), a premium badge on profile cards, and
-- premium-only galaxy kinds. Payments come later and will write the same table.
-- Additive and re-runnable.

create table if not exists public.premium_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'manual',
  expires_at timestamptz,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.premium_users enable row level security;
drop policy if exists "Read own premium" on public.premium_users;
create policy "Read own premium" on public.premium_users for select to authenticated using (auth.uid() = user_id);
revoke insert, update, delete on public.premium_users from anon, authenticated;

create or replace function public.is_premium(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.premium_users where user_id = p_user and (expires_at is null or expires_at > now()));
$$;
revoke all on function public.is_premium(uuid) from public, anon;
grant execute on function public.is_premium(uuid) to authenticated;

create or replace function public.my_account_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('admin', public.is_admin(auth.uid()), 'suspended', public.is_suspended(auth.uid()),
    'reason', (select reason from public.user_suspensions where user_id = auth.uid()),
    'premium', public.is_premium(auth.uid()),
    'premium_until', (select expires_at from public.premium_users where user_id = auth.uid()));
$$;

-- Profile cards (friends, leaderboards, search, profile pages) carry the badge.
create or replace function public.profile_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
    'avatar_path', p.avatar_path, 'avatar', p.avatar,
    'level', coalesce((select level from public.user_progress where user_id = p.id), 1),
    'title', p.title_code, 'frame', p.frame_code, 'effect', p.effect_code, 'name_effect', p.name_effect_code,
    'premium', public.is_premium(p.id));
$$;
revoke all on function public.profile_card(public.profiles) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Premium galaxy kinds. Keep in sync with lib/galaxy.ts (GALAXY_KINDS).
-- ---------------------------------------------------------------------------
create or replace function public.galaxy_kind_level(p_kind text) returns integer
language sql immutable set search_path = public as $$
  select case p_kind
    when 'star' then 1 when 'planet' then 2 when 'moon' then 4 when 'comet' then 6
    when 'ringed' then 8 when 'nebula' then 11 when 'binary' then 14 when 'pulsar' then 18
    when 'blackhole' then 22
    when 'supernova' then 1 when 'quasar' then 1 when 'wormhole' then 1
    else null end;
$$;

create or replace function public.galaxy_kind_premium(p_kind text) returns boolean
language sql immutable set search_path = public as $$
  select p_kind in ('supernova', 'quasar', 'wormhole');
$$;

create or replace function public.set_session_galaxy_kind(p_session uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_need integer := public.galaxy_kind_level(p_kind); v_level integer;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if v_need is null then raise exception 'unknown kind' using errcode = '22023'; end if;
  if public.galaxy_kind_premium(p_kind) and not public.is_premium(v_me) then raise exception 'premium kind' using errcode = '42501'; end if;
  select coalesce((select level from public.user_progress where user_id = v_me), 1) into v_level;
  if v_level < v_need then raise exception 'kind is locked' using errcode = '42501'; end if;
  update public.focus_sessions set galaxy_kind = p_kind
  where id = p_session and user_id = v_me and status = 'running' and session_type = 'focus';
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.set_session_galaxy_kind(uuid, text) from public, anon;
grant execute on function public.set_session_galaxy_kind(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_premium(p_user uuid, p_premium boolean, p_days integer default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  if p_premium then
    if p_days is not null and (p_days < 1 or p_days > 3650) then raise exception 'days out of range' using errcode = '22023'; end if;
    insert into public.premium_users (user_id, plan, expires_at, granted_by)
    values (p_user, 'manual', case when p_days is null then null else now() + make_interval(days => p_days) end, auth.uid())
    on conflict (user_id) do update set plan = 'manual', expires_at = excluded.expires_at, granted_by = excluded.granted_by, created_at = now();
  else
    delete from public.premium_users where user_id = p_user;
  end if;
  insert into public.admin_actions (admin_id, action, target, details)
  values (auth.uid(), case when p_premium then 'grant_premium' else 'revoke_premium' end, p_user::text,
          case when p_premium then jsonb_build_object('days', p_days) else '{}'::jsonb end);
end; $$;
revoke all on function public.admin_set_premium(uuid, boolean, integer) from public, anon;
grant execute on function public.admin_set_premium(uuid, boolean, integer) to authenticated;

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
             public.is_premium(u.id) is_premium, pr.expires_at premium_until,
             (select array_agg(i.provider) from auth.identities i where i.user_id = u.id) providers
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.user_progress up on up.user_id = u.id
      left join public.user_suspensions sus on sus.user_id = u.id
      left join public.premium_users pr on pr.user_id = u.id
      where q = '' or position(q in lower(coalesce(u.email, ''))) > 0 or position(q in lower(coalesce(p.username, ''))) > 0
         or position(q in lower(coalesce(p.display_name, ''))) > 0
    )
    select jsonb_build_object('total', (select count(*) from base),
      'premium', (select count(*) from public.premium_users where expires_at is null or expires_at > now()),
      'users', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc) from (
        select * from base order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'))
  );
end; $$;
