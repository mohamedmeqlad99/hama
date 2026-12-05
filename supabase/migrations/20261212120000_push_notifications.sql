-- Push notifications: device subscriptions, per-user preferences, and the
-- daily reminder picker used by the scheduled job (/api/cron/reminders).
-- The job authenticates with a shared secret whose SHA-256 is stored in a
-- private table — no service-role key is needed. Additive and re-runnable.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_secrets (name text primary key, sha256_hex text not null, updated_at timestamptz not null default now());

create or replace function public.check_job_secret(p_name text, p_secret text) returns boolean
language sql stable security definer set search_path = public, private as $$
  select coalesce(p_secret, '') <> '' and exists (
    select 1 from private.app_secrets where name = p_name and sha256_hex = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'));
$$;
revoke all on function public.check_job_secret(text, text) from public, anon, authenticated;

create table if not exists public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) between 10 and 1000),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "Read own push subscriptions" on public.push_subscriptions;
create policy "Read own push subscriptions" on public.push_subscriptions for select to authenticated using (auth.uid() = user_id);
revoke insert, update, delete on public.push_subscriptions from anon, authenticated;

create table if not exists public.push_reminders_sent (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  kind text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.push_reminders_sent enable row level security;
revoke all on public.push_reminders_sent from anon, authenticated;

-- A device subscribes (or re-subscribes after switching account).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_endpoint !~ '^https://' then raise exception 'invalid endpoint' using errcode = '22023'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, created_at = now();
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

create or replace function public.delete_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end $$;
revoke all on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- Preferences live in user_settings.notification_preferences: {"reminders": bool, "sessions": bool}.
create or replace function public.set_notification_prefs(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  v := jsonb_build_object('reminders', coalesce((p_prefs->>'reminders')::boolean, true), 'sessions', coalesce((p_prefs->>'sessions')::boolean, true));
  insert into public.user_settings (user_id, notification_preferences) values (auth.uid(), v)
  on conflict (user_id) do update set notification_preferences = v, updated_at = now();
  return v;
end $$;
revoke all on function public.set_notification_prefs(jsonb) from public, anon;
grant execute on function public.set_notification_prefs(jsonb) to authenticated;

create or replace function public.my_notification_prefs() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'reminders', coalesce((select (notification_preferences->>'reminders')::boolean from public.user_settings where user_id = auth.uid()), true),
    'sessions', coalesce((select (notification_preferences->>'sessions')::boolean from public.user_settings where user_id = auth.uid()), true),
    'devices', (select count(*) from public.push_subscriptions where user_id = auth.uid()));
$$;
revoke all on function public.my_notification_prefs() from public, anon;
grant execute on function public.my_notification_prefs() to authenticated;

-- Called by the daily job. Picks at most one reminder per user per day:
--   streak   — focused yesterday (streak ≥ 1) but not yet today
--   inactive — last focus 3, 7, 14 or 30 days ago (or signed up 2/7 days ago and never focused)
-- Marks each user as reminded today and returns their devices.
create or replace function public.push_due_reminders(p_secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_out jsonb := '[]'::jsonb; v_today date; v_kind text; v_days integer;
begin
  if not public.check_job_secret('cron', p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in
    select u.id, u.created_at, coalesce(s.timezone, 'UTC') tz, coalesce(s.language, 'ar') lang,
           up.last_focus_day, coalesce(up.current_streak, 0) streak
    from auth.users u
    left join public.user_settings s on s.user_id = u.id
    left join public.user_progress up on up.user_id = u.id
    where exists (select 1 from public.push_subscriptions ps where ps.user_id = u.id)
      and coalesce((s.notification_preferences->>'reminders')::boolean, true)
      and not public.is_suspended(u.id)
  loop
    v_today := (now() at time zone r.tz)::date;
    continue when exists (select 1 from public.push_reminders_sent where user_id = r.id and day = v_today);
    v_kind := null; v_days := null;
    if r.last_focus_day = v_today then continue; end if;
    if r.last_focus_day = v_today - 1 and r.streak >= 1 then
      v_kind := 'streak';
    elsif r.last_focus_day is not null then
      v_days := v_today - r.last_focus_day;
      if v_days in (3, 7, 14, 30) then v_kind := 'inactive'; end if;
    else
      v_days := v_today - (r.created_at at time zone r.tz)::date;
      if v_days in (2, 7) then v_kind := 'start'; end if;
    end if;
    continue when v_kind is null;
    insert into public.push_reminders_sent (user_id, day, kind) values (r.id, v_today, v_kind) on conflict do nothing;
    v_out := v_out || coalesce((select jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth,
      'kind', v_kind, 'streak', r.streak, 'days', v_days, 'lang', r.lang))
      from public.push_subscriptions ps where ps.user_id = r.id), '[]'::jsonb);
  end loop;
  return v_out;
end $$;
revoke all on function public.push_due_reminders(text) from public;
grant execute on function public.push_due_reminders(text) to anon, authenticated;

-- The job removes subscriptions the push service reports as gone.
create or replace function public.push_drop_subscription(p_secret text, p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.check_job_secret('cron', p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end $$;
revoke all on function public.push_drop_subscription(text, text) from public;
grant execute on function public.push_drop_subscription(text, text) to anon, authenticated;
