-- Hama progression engine: XP ledger, level curve, expanded achievements
-- (incl. friend milestones), daily quests / weekly challenges, unlockable
-- cosmetics and titles, reward history.
--
-- Requires the two previous migrations. Additive and idempotent: safe to
-- re-run; never deletes user rows.
--
-- Integrity model
--   * Every XP grant is a row in reward_events with a unique
--     (user_id, kind, key); grant_xp() inserts ON CONFLICT DO NOTHING and only
--     then adds to user_progress, so no reward can ever be paid twice.
--   * All grants happen in SECURITY DEFINER functions/triggers; clients can't
--     write any progression table.
--   * evaluate_user() takes a per-user advisory lock so concurrent events
--     (e.g. two friend requests accepted at once) are processed serially.
--   * Rewards that a client could farm (task completion) require a verified
--     focus session on the task and are capped per day; quest rewards are
--     bounded to once per period.

begin;

-- ---------------------------------------------------------------------------
-- Level curve: reaching level L needs 50·(L−1)·(L+2) XP in total, i.e. each
-- level costs 100 XP more than the previous one (200, 300, 400, …).
-- ---------------------------------------------------------------------------
create or replace function public.xp_for_level(p_level integer) returns bigint
language sql immutable as $$ select 50::bigint * (greatest(p_level, 1) - 1) * (greatest(p_level, 1) + 2) $$;

create or replace function public.level_for_xp(p_xp bigint) returns integer
language plpgsql immutable as $$
declare v integer;
begin
  v := greatest(1, floor((-1 + sqrt(9 + 0.08 * greatest(p_xp, 0))) / 2)::integer);
  -- Guard against floating-point edges.
  while public.xp_for_level(v + 1) <= p_xp loop v := v + 1; end loop;
  while v > 1 and public.xp_for_level(v) > p_xp loop v := v - 1; end loop;
  return v;
end; $$;

-- ---------------------------------------------------------------------------
-- Reward ledger (XP transactions + notification feed + reward history)
-- ---------------------------------------------------------------------------
create table if not exists public.reward_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('legacy', 'focus', 'streak', 'task', 'group', 'quest', 'quest_clear', 'achievement', 'level_up', 'unlock')),
  key text not null,
  xp integer not null default 0 check (xp >= 0),
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id, kind, key)
);
create index if not exists reward_events_user_idx on public.reward_events (user_id, id desc);
alter table public.reward_events enable row level security;
drop policy if exists "Read own reward events" on public.reward_events;
create policy "Read own reward events" on public.reward_events for select to authenticated using (auth.uid() = user_id);
revoke all on public.reward_events from anon, authenticated;
grant select on public.reward_events to authenticated;

-- Adds XP exactly once per (user, kind, key); records level-ups. Returns XP granted.
create or replace function public.grant_xp(p_user uuid, p_kind text, p_key text, p_xp integer, p_data jsonb default '{}')
returns integer language plpgsql security definer set search_path = public as $$
declare v_new bigint; v_old_level integer; v_level integer; l integer;
begin
  insert into public.reward_events (user_id, kind, key, xp, data) values (p_user, p_kind, p_key, greatest(p_xp, 0), coalesce(p_data, '{}'))
  on conflict (user_id, kind, key) do nothing;
  if not found or coalesce(p_xp, 0) <= 0 then return 0; end if;
  insert into public.user_progress (user_id) values (p_user) on conflict (user_id) do nothing;
  select level into v_old_level from public.user_progress where user_id = p_user;
  update public.user_progress set
    total_xp = total_xp + p_xp,
    verified_xp = verified_xp + case when p_kind = 'legacy' then 0 else p_xp end,
    level = public.level_for_xp(total_xp + p_xp), updated_at = now()
  where user_id = p_user returning total_xp, level into v_new, v_level;
  if v_level > v_old_level then
    for l in v_old_level + 1 .. v_level loop
      insert into public.reward_events (user_id, kind, key, data) values (p_user, 'level_up', 'L' || l, jsonb_build_object('level', l))
      on conflict do nothing;
    end loop;
  end if;
  return p_xp;
end; $$;
revoke all on function public.grant_xp(uuid, text, text, integer, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Backfill the ledger so sum(reward_events.xp) = user_progress.total_xp:
-- verified focus sessions become 'focus' events; anything else already in
-- total_xp (older client-recorded sessions) becomes one 'legacy' event.
-- ---------------------------------------------------------------------------
insert into public.reward_events (user_id, kind, key, xp, data, created_at)
select s.user_id, 'focus', s.id::text, greatest(1, s.duration_seconds / 60), jsonb_build_object('seconds', s.duration_seconds), coalesce(s.ended_at, s.started_at)
from public.focus_sessions s
where s.status = 'completed' and s.planned_seconds is not null and s.duration_seconds >= 300
on conflict do nothing;

insert into public.reward_events (user_id, kind, key, xp)
select up.user_id, 'legacy', 'initial',
       greatest(0, up.total_xp - coalesce((select sum(e.xp) from public.reward_events e where e.user_id = up.user_id and e.kind <> 'legacy'), 0))
from public.user_progress up
on conflict do nothing;

-- Re-derive counters from the ledger and the new curve (idempotent).
update public.user_progress up set
  total_xp = coalesce(t.total, 0), verified_xp = coalesce(t.verified, 0), level = public.level_for_xp(coalesce(t.total, 0))
from (select user_id, sum(xp) total, sum(xp) filter (where kind <> 'legacy') verified from public.reward_events group by user_id) t
where t.user_id = up.user_id;

-- World progress only (XP now flows through grant_xp).
create or replace function public.apply_focus_rewards(p_user uuid, p_seconds integer) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_seconds is null or p_seconds < 300 then return 0; end if;
  insert into public.world_progress(user_id, focus_minutes, stage, updated_at) values (p_user, p_seconds / 60, 1, now())
  on conflict (user_id) do update set focus_minutes = public.world_progress.focus_minutes + excluded.focus_minutes,
    stage = case when public.world_progress.focus_minutes + excluded.focus_minutes >= 6000 then 5
                 when public.world_progress.focus_minutes + excluded.focus_minutes >= 3000 then 4
                 when public.world_progress.focus_minutes + excluded.focus_minutes >= 1200 then 3
                 when public.world_progress.focus_minutes + excluded.focus_minutes >= 300 then 2 else 1 end,
    updated_at = now();
  return greatest(1, p_seconds / 60);
end; $$;
revoke all on function public.apply_focus_rewards(uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Activity facts used by quests and achievements
-- ---------------------------------------------------------------------------
alter table public.focus_sessions add column if not exists group_id uuid references public.groups(id) on delete set null;

-- Tasks: the server stamps completion time so it can't be backdated.
create or replace function public.stamp_task_completion() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.completed and (tg_op = 'INSERT' or not old.completed) then new.completed_at := now();
  elsif not new.completed then new.completed_at := null;
  elsif tg_op = 'UPDATE' then new.completed_at := old.completed_at;
  end if;
  return new;
end; $$;
drop trigger if exists tasks_stamp_completion on public.tasks;
create trigger tasks_stamp_completion before insert or update of completed, completed_at on public.tasks
  for each row execute function public.stamp_task_completion();
revoke all on function public.stamp_task_completion() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Achievements: categories, rarity, XP rewards, secrets, more metrics
-- ---------------------------------------------------------------------------
alter table public.achievements add column if not exists category text not null default 'focus';
alter table public.achievements add column if not exists rarity text not null default 'common';
alter table public.achievements add column if not exists xp_reward integer not null default 0;
alter table public.achievements add column if not exists secret boolean not null default false;
alter table public.achievements drop constraint if exists achievements_metric_check;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'achievements_metric_valid') then
    alter table public.achievements add constraint achievements_metric_valid check (metric in (
      'sessions', 'focus_seconds', 'streak', 'level', 'single_session', 'friends', 'planned_tasks', 'group_member',
      'group_sessions', 'quests', 'challenges', 'early_session', 'late_session'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'achievements_rarity_valid') then
    alter table public.achievements add constraint achievements_rarity_valid check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'achievements_category_valid') then
    alter table public.achievements add constraint achievements_category_valid check (category in ('focus', 'consistency', 'productivity', 'social', 'community', 'challenges', 'special'));
  end if;
end $$;

insert into public.achievements (code, metric, threshold, sort, category, rarity, xp_reward, secret) values
  ('first_focus',       'sessions',        1,       10, 'focus',        'common',    20, false),
  ('sessions_10',       'sessions',        10,      11, 'focus',        'common',    50, false),
  ('sessions_50',       'sessions',        50,      12, 'focus',        'uncommon',  150, false),
  ('sessions_100',      'sessions',        100,     13, 'focus',        'rare',      300, false),
  ('sessions_500',      'sessions',        500,     14, 'focus',        'epic',      1000, false),
  ('hours_10',          'focus_seconds',   36000,   20, 'focus',        'uncommon',  100, false),
  ('hours_50',          'focus_seconds',   180000,  21, 'focus',        'rare',      300, false),
  ('hours_100',         'focus_seconds',   360000,  22, 'focus',        'epic',      600, false),
  ('hours_500',         'focus_seconds',   1800000, 23, 'focus',        'legendary', 2000, false),
  ('marathon',          'single_session',  5400,    24, 'focus',        'rare',      150, false),
  ('iron_will',         'single_session',  10800,   25, 'focus',        'epic',      300, true),
  ('streak_3',          'streak',          3,       30, 'consistency',  'common',    30, false),
  ('streak_7',          'streak',          7,       31, 'consistency',  'uncommon',  100, false),
  ('streak_14',         'streak',          14,      32, 'consistency',  'rare',      250, false),
  ('streak_30',         'streak',          30,      33, 'consistency',  'epic',      600, false),
  ('streak_100',        'streak',          100,     34, 'consistency',  'legendary', 2000, false),
  ('planner',           'planned_tasks',   1,       40, 'productivity', 'common',    25, false),
  ('executor',          'planned_tasks',   10,      41, 'productivity', 'uncommon',  100, false),
  ('achiever',          'planned_tasks',   50,      42, 'productivity', 'rare',      300, false),
  ('unstoppable',       'planned_tasks',   200,     43, 'productivity', 'epic',      800, false),
  ('social_beginner',   'friends',         1,       50, 'social',       'common',    25, false),
  ('friendly',          'friends',         2,       51, 'social',       'common',    40, false),
  ('social_circle',     'friends',         5,       52, 'social',       'uncommon',  100, false),
  ('popular',           'friends',         10,      53, 'social',       'rare',      250, false),
  ('community_builder', 'friends',         25,      54, 'social',       'epic',      600, false),
  ('first_group',       'group_member',    1,       60, 'community',    'common',    20, false),
  ('together',          'group_sessions',  1,       61, 'community',    'common',    30, false),
  ('study_buddy',       'group_sessions',  10,      62, 'community',    'uncommon',  120, false),
  ('pillar',            'group_sessions',  50,      63, 'community',    'rare',      400, false),
  ('quest_starter',     'quests',          1,       70, 'challenges',   'common',    20, false),
  ('questor',           'quests',          25,      71, 'challenges',   'uncommon',  150, false),
  ('quest_master',      'quests',          100,     72, 'challenges',   'rare',      500, false),
  ('weekly_victor',     'challenges',      1,       73, 'challenges',   'uncommon',  100, false),
  ('season_champion',   'challenges',      10,      74, 'challenges',   'epic',      700, false),
  ('level_5',           'level',           5,       80, 'special',      'uncommon',  100, false),
  ('level_10',          'level',           10,      81, 'special',      'rare',      300, false),
  ('level_20',          'level',           20,      82, 'special',      'epic',      800, false),
  ('level_30',          'level',           30,      83, 'special',      'legendary', 1500, false),
  ('early_bird',        'early_session',   1,       84, 'special',      'rare',      100, true),
  ('night_owl',         'late_session',    1,       85, 'special',      'rare',      100, true)
on conflict (code) do update set metric = excluded.metric, threshold = excluded.threshold, sort = excluded.sort,
  category = excluded.category, rarity = excluded.rarity, xp_reward = excluded.xp_reward, secret = excluded.secret;

-- ---------------------------------------------------------------------------
-- Unlockable rewards (titles + cosmetics) and inventory
-- ---------------------------------------------------------------------------
create table if not exists public.rewards (
  code text primary key,
  kind text not null check (kind in ('title', 'frame', 'effect', 'background', 'name_effect', 'layout')),
  unlock_type text not null check (unlock_type in ('level', 'achievement')),
  unlock_level integer,
  unlock_achievement text references public.achievements(code),
  rarity text not null default 'common' check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  sort integer not null default 0,
  check ((unlock_type = 'level' and unlock_level is not null) or (unlock_type = 'achievement' and unlock_achievement is not null))
);
insert into public.rewards (code, kind, unlock_type, unlock_level, unlock_achievement, rarity, sort) values
  ('title_novice',      'title', 'level', 1, null, 'common', 1),
  ('title_apprentice',  'title', 'level', 3, null, 'common', 2),
  ('title_persistent',  'title', 'level', 5, null, 'uncommon', 3),
  ('title_adept',       'title', 'level', 8, null, 'uncommon', 4),
  ('title_expert',      'title', 'level', 12, null, 'rare', 5),
  ('title_master',      'title', 'level', 20, null, 'epic', 6),
  ('title_social_star', 'title', 'achievement', null, 'popular', 'rare', 10),
  ('title_community',   'title', 'achievement', null, 'community_builder', 'epic', 11),
  ('title_unbroken',    'title', 'achievement', null, 'streak_30', 'epic', 12),
  ('title_time_master', 'title', 'achievement', null, 'hours_100', 'epic', 13),
  ('title_quest_master','title', 'achievement', null, 'quest_master', 'rare', 14),
  ('title_marathoner',  'title', 'achievement', null, 'marathon', 'rare', 15),
  ('title_iron_will',   'title', 'achievement', null, 'iron_will', 'epic', 16),
  ('title_night_owl',   'title', 'achievement', null, 'night_owl', 'rare', 17),
  ('title_early_bird',  'title', 'achievement', null, 'early_bird', 'rare', 18),
  ('title_legend',      'title', 'achievement', null, 'hours_500', 'legendary', 19),
  ('frame_bronze',      'frame', 'level', 3, null, 'common', 1),
  ('frame_silver',      'frame', 'level', 8, null, 'uncommon', 2),
  ('frame_gold',        'frame', 'level', 15, null, 'rare', 3),
  ('frame_aurora',      'frame', 'achievement', null, 'streak_30', 'epic', 4),
  ('frame_legend',      'frame', 'achievement', null, 'hours_500', 'legendary', 5),
  ('frame_circle',      'frame', 'achievement', null, 'social_circle', 'uncommon', 6),
  ('effect_glow',       'effect', 'level', 5, null, 'uncommon', 1),
  ('effect_embers',     'effect', 'achievement', null, 'streak_14', 'rare', 2),
  ('effect_stars',      'effect', 'level', 12, null, 'rare', 3),
  ('bg_night',          'background', 'level', 1, null, 'common', 1),
  ('bg_aurora',         'background', 'level', 3, null, 'common', 2),
  ('bg_dusk',           'background', 'level', 6, null, 'uncommon', 3),
  ('bg_nebula',         'background', 'level', 10, null, 'rare', 4),
  ('bg_royal',          'background', 'achievement', null, 'popular', 'rare', 5),
  ('name_gold',         'name_effect', 'level', 7, null, 'uncommon', 1),
  ('name_shimmer',      'name_effect', 'achievement', null, 'sessions_100', 'rare', 2),
  ('layout_grid',       'layout', 'level', 1, null, 'common', 1),
  ('layout_spotlight',  'layout', 'level', 4, null, 'uncommon', 2),
  ('layout_trophy',     'layout', 'achievement', null, 'quest_master', 'rare', 3)
on conflict (code) do update set kind = excluded.kind, unlock_type = excluded.unlock_type, unlock_level = excluded.unlock_level,
  unlock_achievement = excluded.unlock_achievement, rarity = excluded.rarity, sort = excluded.sort;

create table if not exists public.user_rewards (
  user_id uuid not null references auth.users(id) on delete cascade,
  reward_code text not null references public.rewards(code) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, reward_code)
);
alter table public.rewards enable row level security;
alter table public.user_rewards enable row level security;
drop policy if exists "Read rewards" on public.rewards;
drop policy if exists "Read own rewards" on public.user_rewards;
create policy "Read rewards" on public.rewards for select to authenticated using (true);
create policy "Read own rewards" on public.user_rewards for select to authenticated using (auth.uid() = user_id);
revoke all on public.rewards, public.user_rewards from anon, authenticated;
grant select on public.rewards, public.user_rewards to authenticated;

-- Equipped cosmetics + achievement showcase on the profile.
alter table public.profiles add column if not exists title_code text;
alter table public.profiles add column if not exists frame_code text;
alter table public.profiles add column if not exists effect_code text;
alter table public.profiles add column if not exists background_code text;
alter table public.profiles add column if not exists name_effect_code text;
alter table public.profiles add column if not exists layout_code text;
alter table public.profiles add column if not exists showcase text[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_showcase_size') then
    alter table public.profiles add constraint profiles_showcase_size check (cardinality(showcase) <= 3);
  end if;
end $$;

-- Only owned rewards of the right kind / unlocked achievements may be equipped.
create or replace function public.validate_profile_equipment() returns trigger
language plpgsql security definer set search_path = public as $$
declare pair record; c text;
begin
  if cardinality(coalesce(new.showcase, '{}')) > 3 then
    raise exception 'showcase holds at most 3 achievements' using errcode = '23514';
  end if;
  for pair in select * from (values ('title', new.title_code), ('frame', new.frame_code), ('effect', new.effect_code),
      ('background', new.background_code), ('name_effect', new.name_effect_code), ('layout', new.layout_code)) v(kind, code) loop
    if pair.code is not null and not exists (
      select 1 from public.user_rewards ur join public.rewards r on r.code = ur.reward_code
      where ur.user_id = new.id and ur.reward_code = pair.code and r.kind = pair.kind) then
      raise exception '% "%" is not unlocked', pair.kind, pair.code using errcode = '42501';
    end if;
  end loop;
  foreach c in array coalesce(new.showcase, '{}') loop
    if not exists (select 1 from public.user_achievements where user_id = new.id and code = c) then
      raise exception 'achievement "%" is not unlocked', c using errcode = '42501';
    end if;
  end loop;
  if cardinality(array(select distinct unnest(new.showcase))) <> cardinality(new.showcase) then
    raise exception 'duplicate showcase entries' using errcode = '22023';
  end if;
  return new;
end; $$;
drop trigger if exists profiles_validate_equipment on public.profiles;
create trigger profiles_validate_equipment before insert or update of title_code, frame_code, effect_code, background_code, name_effect_code, layout_code, showcase
  on public.profiles for each row execute function public.validate_profile_equipment();
revoke all on function public.validate_profile_equipment() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Quests (reuses public.quests / public.user_quests)
-- ---------------------------------------------------------------------------
alter table public.quests add column if not exists metric text;
alter table public.quests add column if not exists difficulty text not null default 'easy';
alter table public.user_quests add column if not exists target integer;
alter table public.user_quests add column if not exists xp_reward integer;
alter table public.user_quests add column if not exists period text;
alter table public.user_quests add column if not exists period_end timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'quests_difficulty_valid') then
    alter table public.quests add constraint quests_difficulty_valid check (difficulty in ('easy', 'medium', 'hard'));
  end if;
end $$;

-- The original seed rows are kept (re-targeted); room_1 is retired.
insert into public.quests (code, period, name_ar, name_en, target, xp_reward, metric, difficulty, active) values
  ('sessions_2',  'daily',  'أكمل جلستي تركيز',           'Complete 2 focus sessions',     2,   40,  'sessions',       'easy',   true),
  ('tasks_3',     'daily',  'أنجز 3 مهام',                'Complete 3 tasks',              3,   30,  'tasks_done',     'easy',   true),
  ('planned_1',   'daily',  'أنجز مهمة عملت عليها',        'Finish a task you focused on',  1,   35,  'planned_tasks',  'easy',   true),
  ('focus_60',    'daily',  'ركّز لمدة 60 دقيقة',          'Focus for 60 minutes',          60,  60,  'focus_minutes',  'medium', true),
  ('deep_45',     'daily',  'جلسة عميقة لـ45 دقيقة',       'One deep 45-minute session',    1,   50,  'deep_sessions',  'medium', true),
  ('group_1',     'daily',  'ركّز مع مجموعة',              'Focus with a group',            1,   50,  'group_sessions', 'medium', true),
  ('focus_120',   'daily',  'ركّز لمدة ساعتين',            'Focus for 2 hours',             120, 100, 'focus_minutes',  'hard',   true),
  ('sessions_4',  'daily',  'أكمل 4 جلسات',               'Complete 4 sessions',           4,   90,  'sessions',       'hard',   true),
  ('focus_300',   'weekly', 'ركّز لمدة 5 ساعات',           'Focus for 5 hours',             300, 150, 'focus_minutes',  'easy',   true),
  ('streak_5',    'weekly', 'ركّز في 5 أيام مختلفة',       'Focus on 5 different days',     5,   250, 'active_days',    'medium', true),
  ('tasks_30',    'weekly', 'أنجز 30 مهمة',               'Complete 30 tasks',             30,  200, 'tasks_done',     'medium', true),
  ('group_3',     'weekly', '3 جلسات جماعية',             '3 group sessions',              3,   200, 'group_sessions', 'medium', true),
  ('focus_600',   'weekly', 'ركّز لمدة 10 ساعات',          'Focus for 10 hours',            600, 400, 'focus_minutes',  'hard',   true),
  ('sessions_20', 'weekly', 'أكمل 20 جلسة',               'Complete 20 sessions',          20,  350, 'sessions',       'hard',   true)
on conflict (code) do update set period = excluded.period, name_ar = excluded.name_ar, name_en = excluded.name_en, target = excluded.target,
  xp_reward = excluded.xp_reward, metric = excluded.metric, difficulty = excluded.difficulty, active = excluded.active;
update public.quests set active = false where code in ('tasks_2', 'room_1');
update public.quests set metric = 'tasks_done', difficulty = 'easy' where code = 'tasks_2' and metric is null;
update public.quests set metric = 'group_sessions', difficulty = 'medium' where code = 'room_1' and metric is null;

-- Period window in the user's timezone.
create or replace function public.quest_window(p_period text, p_tz text, out p_start timestamptz, out p_end timestamptz, out p_day date)
language plpgsql stable set search_path = public as $$
begin
  if p_period = 'weekly' then
    p_start := date_trunc('week', now() at time zone p_tz) at time zone p_tz;
    p_end := (date_trunc('week', now() at time zone p_tz) + interval '1 week') at time zone p_tz;
  else
    p_start := date_trunc('day', now() at time zone p_tz) at time zone p_tz;
    p_end := (date_trunc('day', now() at time zone p_tz) + interval '1 day') at time zone p_tz;
  end if;
  p_day := (p_start at time zone p_tz)::date;
end; $$;

-- Assigns this period's quests once (deterministic per user and period: one
-- per difficulty for daily, medium + hard for weekly), snapshotting target and
-- reward so requirements never change mid-period.
create or replace function public.ensure_quests(p_user uuid, p_tz text) returns void
language plpgsql security definer set search_path = public as $$
declare w record; per text; diff text;
begin
  foreach per in array array['daily', 'weekly'] loop
    select * into w from public.quest_window(per, p_tz);
    if exists (select 1 from public.user_quests uq join public.quests q on q.id = uq.quest_id
               where uq.user_id = p_user and uq.period_start = w.p_day and q.period = per) then continue; end if;
    foreach diff in array case when per = 'daily' then array['easy', 'medium', 'hard'] else array['medium', 'hard'] end loop
      insert into public.user_quests (user_id, quest_id, period_start, period, period_end, target, xp_reward)
      select p_user, q.id, w.p_day, per, w.p_end, q.target, q.xp_reward from public.quests q
      where q.active and q.period = per and q.difficulty = diff and q.metric is not null
      order by md5(p_user::text || w.p_day::text || q.code) limit 1
      on conflict do nothing;
    end loop;
  end loop;
end; $$;

-- Value of a quest metric for a user in [p_start, p_end).
create or replace function public.quest_metric(p_user uuid, p_metric text, p_start timestamptz, p_end timestamptz, p_tz text) returns integer
language sql stable security definer set search_path = public as $$
  select case p_metric
    when 'focus_minutes' then (select coalesce(sum(duration_seconds), 0) / 60 from public.focus_sessions
      where user_id = p_user and status = 'completed' and planned_seconds is not null and started_at >= p_start and started_at < p_end)
    when 'sessions' then (select count(*) from public.focus_sessions
      where user_id = p_user and status = 'completed' and planned_seconds is not null and started_at >= p_start and started_at < p_end)
    when 'deep_sessions' then (select count(*) from public.focus_sessions
      where user_id = p_user and status = 'completed' and planned_seconds >= 2700 and started_at >= p_start and started_at < p_end)
    when 'group_sessions' then (select count(*) from public.focus_sessions
      where user_id = p_user and status = 'completed' and group_id is not null and started_at >= p_start and started_at < p_end)
    when 'active_days' then (select count(distinct (started_at at time zone p_tz)::date) from public.focus_sessions
      where user_id = p_user and status = 'completed' and planned_seconds is not null and started_at >= p_start and started_at < p_end)
    when 'tasks_done' then (select count(*) from public.tasks where user_id = p_user and completed and completed_at >= p_start and completed_at < p_end)
    when 'planned_tasks' then (select count(*) from public.tasks t where t.user_id = p_user and t.completed and t.completed_at >= p_start and t.completed_at < p_end
      and exists (select 1 from public.focus_sessions s where s.task_id = t.id and s.status = 'completed'))
    else 0 end::integer;
$$;
revoke all on function public.quest_window(text, text) from public, anon, authenticated;
revoke all on function public.ensure_quests(uuid, text) from public, anon, authenticated;
revoke all on function public.quest_metric(uuid, text, timestamptz, timestamptz, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The evaluator: achievements, quests and unlocks for one user.
-- ---------------------------------------------------------------------------
create or replace function public.achievement_metric(p_user uuid, p_metric text, p_tz text) returns bigint
language sql stable security definer set search_path = public as $$
  select case p_metric
    when 'sessions' then (select coalesce(session_count, 0) from public.user_progress where user_id = p_user)
    when 'focus_seconds' then (select coalesce(total_focus_seconds, 0) from public.user_progress where user_id = p_user)
    when 'streak' then (select coalesce(longest_streak, 0) from public.user_progress where user_id = p_user)
    when 'level' then (select coalesce(level, 1) from public.user_progress where user_id = p_user)
    when 'single_session' then (select coalesce(max(duration_seconds), 0) from public.focus_sessions where user_id = p_user and status = 'completed' and planned_seconds is not null)
    when 'friends' then (select count(*) from public.friendships where status = 'accepted' and p_user in (user_low, user_high))
    when 'planned_tasks' then (select count(*) from public.tasks t where t.user_id = p_user and t.completed
      and exists (select 1 from public.focus_sessions s where s.task_id = t.id and s.status = 'completed'))
    when 'group_member' then (select count(*) from public.group_members where user_id = p_user)
    when 'group_sessions' then (select count(*) from public.focus_sessions where user_id = p_user and status = 'completed' and group_id is not null)
    when 'quests' then (select count(*) from public.user_quests where user_id = p_user and completed and coalesce(period, 'daily') = 'daily')
    when 'challenges' then (select count(*) from public.user_quests where user_id = p_user and completed and period = 'weekly')
    when 'early_session' then (select count(*) from public.focus_sessions where user_id = p_user and status = 'completed' and planned_seconds >= 1500
      and extract(hour from started_at at time zone p_tz) between 4 and 6)
    when 'late_session' then (select count(*) from public.focus_sessions where user_id = p_user and status = 'completed' and planned_seconds >= 1500
      and extract(hour from started_at at time zone p_tz) between 0 and 3)
    else 0 end::bigint;
$$;
revoke all on function public.achievement_metric(uuid, text, text) from public, anon, authenticated;

create or replace function public.evaluate_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_tz text; a record; qr record; v_value integer; v_new integer; v_round integer := 0; v_day date; v_open integer;
begin
  if p_user is null then return; end if;
  -- One evaluation per user at a time (concurrent accepts, sessions, tasks).
  perform pg_advisory_xact_lock(hashtextextended('hama.evaluate.' || p_user::text, 0));
  insert into public.user_progress (user_id) values (p_user) on conflict (user_id) do nothing;
  select coalesce((select timezone from public.user_settings where user_id = p_user), 'UTC') into v_tz;

  -- Quests for the current periods.
  perform public.ensure_quests(p_user, v_tz);
  for qr in
    select uq.*, q.metric, q.code, q.period qperiod, q.name_ar, q.name_en from public.user_quests uq join public.quests q on q.id = uq.quest_id
    where uq.user_id = p_user and not uq.completed and uq.period_end is not null and uq.period_end > now()
  loop
    v_value := public.quest_metric(p_user, qr.metric, qr.period_end - case when qr.qperiod = 'weekly' then interval '1 week' else interval '1 day' end, qr.period_end, v_tz);
    update public.user_quests set progress = least(v_value, qr.target) where user_id = p_user and quest_id = qr.quest_id and period_start = qr.period_start;
    if v_value >= qr.target then
      update public.user_quests set completed = true, completed_at = now() where user_id = p_user and quest_id = qr.quest_id and period_start = qr.period_start;
      perform public.grant_xp(p_user, 'quest', qr.code || ':' || qr.period_start, qr.xp_reward,
        jsonb_build_object('quest', qr.code, 'period', qr.qperiod, 'name_ar', qr.name_ar, 'name_en', qr.name_en));
    end if;
  end loop;
  -- Clearing every daily quest pays a bonus once per day.
  select (quest_window('daily', v_tz)).p_day into v_day;
  select count(*) filter (where not uq.completed) into v_open from public.user_quests uq join public.quests q on q.id = uq.quest_id
  where uq.user_id = p_user and uq.period_start = v_day and q.period = 'daily';
  if v_open = 0 and exists (select 1 from public.user_quests uq join public.quests q on q.id = uq.quest_id where uq.user_id = p_user and uq.period_start = v_day and q.period = 'daily') then
    perform public.grant_xp(p_user, 'quest_clear', v_day::text, 50, jsonb_build_object('day', v_day));
  end if;

  -- Achievements and unlocks; repeat while unlocking raises the level.
  loop
    v_round := v_round + 1;
    v_new := 0;
    for a in select * from public.achievements ac
             where not exists (select 1 from public.user_achievements ua where ua.user_id = p_user and ua.code = ac.code) loop
      if public.achievement_metric(p_user, a.metric, v_tz) >= a.threshold then
        insert into public.user_achievements (user_id, code) values (p_user, a.code) on conflict do nothing;
        if found then
          v_new := v_new + 1;
          perform public.grant_xp(p_user, 'achievement', a.code, a.xp_reward,
            jsonb_build_object('code', a.code, 'rarity', a.rarity, 'category', a.category));
        end if;
      end if;
    end loop;
    with ins as (
      insert into public.user_rewards (user_id, reward_code)
      select p_user, r.code from public.rewards r
      where (r.unlock_type = 'level' and r.unlock_level <= (select level from public.user_progress where user_id = p_user))
         or (r.unlock_type = 'achievement' and exists (select 1 from public.user_achievements ua where ua.user_id = p_user and ua.code = r.unlock_achievement))
      on conflict do nothing returning reward_code
    )
    insert into public.reward_events (user_id, kind, key, data)
    select p_user, 'unlock', ins.reward_code, jsonb_build_object('code', ins.reward_code, 'kind', r.kind, 'rarity', r.rarity)
    from ins join public.rewards r on r.code = ins.reward_code
    on conflict do nothing;
    exit when v_new = 0 or v_round >= 6;
  end loop;
end; $$;
revoke all on function public.evaluate_user(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Event sources
-- ---------------------------------------------------------------------------
-- Friendships: milestones update immediately on accept / remove.
create or replace function public.on_friendship_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.friendships%rowtype;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'DELETE' or r.status = 'accepted' then
    perform public.evaluate_user(r.user_low);
    perform public.evaluate_user(r.user_high);
  end if;
  return null;
end; $$;
drop trigger if exists friendships_progress on public.friendships;
create trigger friendships_progress after insert or update of status or delete on public.friendships
  for each row execute function public.on_friendship_change();
revoke all on function public.on_friendship_change() from public, anon, authenticated;

-- Joining a group.
create or replace function public.on_group_join() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.evaluate_user(new.user_id); return null; end; $$;
drop trigger if exists group_members_progress on public.group_members;
create trigger group_members_progress after insert on public.group_members
  for each row execute function public.on_group_join();
revoke all on function public.on_group_join() from public, anon, authenticated;

-- Completing a task: bonus XP only for tasks with a completed focus session
-- on them ("planned" work), at most 10 per day, once per task ever.
create or replace function public.on_task_completed() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_tz text; v_today_start timestamptz;
begin
  if new.completed and not coalesce(old.completed, false) then
    if exists (select 1 from public.focus_sessions s where s.task_id = new.id and s.status = 'completed') then
      select coalesce((select timezone from public.user_settings where user_id = new.user_id), 'UTC') into v_tz;
      v_today_start := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
      if (select count(*) from public.reward_events where user_id = new.user_id and kind = 'task' and created_at >= v_today_start) < 10 then
        perform public.grant_xp(new.user_id, 'task', new.id::text, 10, jsonb_build_object('title', left(new.title, 80)));
      end if;
    end if;
    perform public.evaluate_user(new.user_id);
  end if;
  return null;
end; $$;
drop trigger if exists tasks_progress on public.tasks;
create trigger tasks_progress after update of completed on public.tasks
  for each row execute function public.on_task_completed();
revoke all on function public.on_task_completed() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Focus completion (replaces the previous version; same signature).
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

  -- Group session: the user was focusing in a room with at least one other member.
  select rp.group_id into v_group from public.room_presence rp
  where rp.user_id = v_user and rp.status = 'focusing' and rp.updated_at > now() - interval '5 minutes'
    and (select count(*) from public.group_members m where m.group_id = rp.group_id) >= 2
  order by rp.updated_at desc limit 1;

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

-- ---------------------------------------------------------------------------
-- Client reads
-- ---------------------------------------------------------------------------
-- Everything the dashboard / achievements page needs, after a fresh evaluation
-- (so time-based quests roll over and pending unlocks are applied).
create or replace function public.get_my_progress() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_tz text; up public.user_progress%rowtype; p public.profiles%rowtype;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.evaluate_user(v_me);
  select coalesce((select timezone from public.user_settings where user_id = v_me), 'UTC') into v_tz;
  select * into up from public.user_progress where user_id = v_me;
  select * into p from public.profiles where id = v_me;
  return jsonb_build_object(
    'level', coalesce(up.level, 1), 'total_xp', coalesce(up.total_xp, 0),
    'level_floor', public.xp_for_level(coalesce(up.level, 1)), 'level_next', public.xp_for_level(coalesce(up.level, 1) + 1),
    'streak', public.effective_streak(up.current_streak, up.last_focus_day, v_tz),
    'quests', coalesce((select jsonb_agg(jsonb_build_object('code', q.code, 'period', q.period, 'metric', q.metric, 'difficulty', q.difficulty,
        'name_ar', q.name_ar, 'name_en', q.name_en, 'progress', uq.progress, 'target', uq.target, 'xp', uq.xp_reward,
        'completed', uq.completed, 'completed_at', uq.completed_at, 'expires_at', uq.period_end) order by q.period, uq.xp_reward)
      from public.user_quests uq join public.quests q on q.id = uq.quest_id
      where uq.user_id = v_me and uq.period_end > now()), '[]'),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('code', a.code, 'category', a.category, 'rarity', a.rarity, 'xp', a.xp_reward,
        'secret', a.secret, 'threshold', a.threshold, 'metric', a.metric, 'unlocked_at', ua.unlocked_at,
        'value', case when ua.code is null and a.secret then null else least(public.achievement_metric(v_me, a.metric, v_tz), a.threshold) end) order by a.sort)
      from public.achievements a left join public.user_achievements ua on ua.code = a.code and ua.user_id = v_me), '[]'),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('code', r.code, 'kind', r.kind, 'rarity', r.rarity, 'unlock_type', r.unlock_type,
        'unlock_level', r.unlock_level, 'unlock_achievement', r.unlock_achievement, 'unlocked_at', ur.unlocked_at) order by r.kind, r.sort)
      from public.rewards r left join public.user_rewards ur on ur.reward_code = r.code and ur.user_id = v_me), '[]'),
    'equipped', jsonb_build_object('title', p.title_code, 'frame', p.frame_code, 'effect', p.effect_code, 'background', p.background_code,
      'name_effect', p.name_effect_code, 'layout', p.layout_code, 'showcase', to_jsonb(p.showcase)),
    'recent', coalesce((select jsonb_agg(x order by (x->>'id')::bigint desc) from (
        select jsonb_build_object('id', id, 'kind', kind, 'key', key, 'xp', xp, 'data', data, 'created_at', created_at) x
        from public.reward_events where user_id = v_me and kind <> 'legacy' order by id desc limit 30) r), '[]')
  );
end; $$;

-- Reward notifications newer than a cursor (for toasts).
create or replace function public.my_reward_events(p_after bigint default 0) returns table (
  id bigint, kind text, key text, xp integer, data jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.kind, e.key, e.xp, e.data, e.created_at from public.reward_events e
  where e.user_id = auth.uid() and e.id > coalesce(p_after, 0) and e.kind <> 'legacy'
  order by e.id desc limit 50;
$$;

-- Profile cards / profile pages carry equipped cosmetics and the showcase.
create or replace function public.profile_card(p public.profiles) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
    'avatar_path', p.avatar_path, 'avatar', p.avatar,
    'level', coalesce((select level from public.user_progress where user_id = p.id), 1),
    'title', p.title_code, 'frame', p.frame_code, 'effect', p.effect_code, 'name_effect', p.name_effect_code);
$$;
revoke all on function public.profile_card(public.profiles) from public, anon, authenticated;

create or replace function public.get_profile_extras(p_username text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := auth.uid(); p public.profiles%rowtype; v_state text; v_full boolean; up public.user_progress%rowtype;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into p from public.profiles where lower(username) = lower(btrim(p_username));
  if not found then return null; end if;
  select * into up from public.user_progress where user_id = p.id;
  v_state := public.friendship_state(v_me, p.id);
  v_full := v_state in ('self', 'friends') or p.is_public;
  return jsonb_build_object(
    'background', p.background_code, 'layout', p.layout_code,
    'level_floor', public.xp_for_level(coalesce(up.level, 1)), 'level_next', public.xp_for_level(coalesce(up.level, 1) + 1),
    'showcase', case when v_full and (v_state = 'self' or p.show_achievements) then coalesce((
      select jsonb_agg(jsonb_build_object('code', a.code, 'rarity', a.rarity, 'category', a.category, 'unlocked_at', ua.unlocked_at) order by array_position(p.showcase, a.code))
      from public.achievements a join public.user_achievements ua on ua.code = a.code and ua.user_id = p.id where a.code = any(p.showcase)), '[]') else null end,
    'rare', case when v_full and (v_state = 'self' or p.show_achievements) then coalesce((
      select jsonb_agg(jsonb_build_object('code', a.code, 'rarity', a.rarity, 'unlocked_at', ua.unlocked_at) order by a.sort desc)
      from public.achievements a join public.user_achievements ua on ua.code = a.code and ua.user_id = p.id
      where a.rarity in ('rare', 'epic', 'legendary')), '[]') else null end,
    'achievement_count', case when v_full and (v_state = 'self' or p.show_achievements) then (select count(*) from public.user_achievements where user_id = p.id) end
  );
end; $$;

do $$ declare f text; begin
  foreach f in array array['public.get_my_progress()', 'public.my_reward_events(bigint)', 'public.get_profile_extras(text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.xp_for_level(integer) from public, anon;
revoke all on function public.level_for_xp(bigint) from public, anon;
grant execute on function public.xp_for_level(integer) to authenticated;
grant execute on function public.level_for_xp(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- OAuth sign-ups (Google, X): use the provider's name and a username
-- suggestion when valid and free. Username stays empty otherwise and
-- onboarding asks for one, exactly like email sign-ups.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}');
  v_username text := nullif(btrim(coalesce(m->>'username', m->>'preferred_username', m->>'user_name')), '');
  v_name text := left(nullif(btrim(coalesce(m->>'name', m->>'full_name', '')), ''), 40);
begin
  if v_username is not null and (v_username !~ '^[A-Za-z0-9_]{3,24}$'
      or exists (select 1 from public.profiles where lower(username) = lower(v_username))) then
    v_username := null;
  end if;
  begin
    insert into public.profiles(id, display_name, username)
    values (new.id, coalesce(v_name, v_username, ''), v_username)
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles(id, display_name) values (new.id, coalesce(v_name, '')) on conflict (id) do nothing;
  end;
  insert into public.user_settings(user_id) values (new.id) on conflict do nothing;
  return new;
end; $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Award anything existing users already qualify for (idempotent). Older
-- achievements predate XP rewards; their XP is granted once here.
-- ---------------------------------------------------------------------------
select public.grant_xp(ua.user_id, 'achievement', ua.code, a.xp_reward, jsonb_build_object('code', a.code, 'rarity', a.rarity, 'category', a.category, 'backfill', true))
from public.user_achievements ua join public.achievements a on a.code = ua.code;
select public.evaluate_user(u.user_id) from (select user_id from public.user_progress union select id from public.profiles) u;

commit;
