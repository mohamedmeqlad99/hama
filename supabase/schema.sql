create extension if not exists pgcrypto;
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  language text not null default 'ar' check (language in ('ar','en')),
  theme text not null default 'dark' check (theme in ('dark','light','system')),
  created_at timestamptz not null default now()
);
create table if not exists public.task_categories (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, name text not null, color text, created_at timestamptz not null default now());
create table if not exists public.tasks (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, title text not null, description text, priority text not null default 'medium' check (priority in ('low','medium','high')), category_id uuid references public.task_categories(id), due_at timestamptz, estimated_sessions integer not null default 1, completed boolean not null default false, completed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.focus_sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, task_id uuid references public.tasks(id) on delete set null, session_type text not null check (session_type in ('focus','short_break','long_break')), duration_seconds integer not null check (duration_seconds >= 0), status text not null default 'completed', started_at timestamptz not null, ended_at timestamptz, notes text, created_at timestamptz not null default now());
create table if not exists public.goals (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, type text not null check (type in ('daily_focus','weekly_focus','daily_sessions','daily_tasks','productive_days','weekly_tasks')), target integer not null check (target >= 0), created_at timestamptz not null default now(), unique(user_id,type));
create table if not exists public.distractions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, session_id uuid references public.focus_sessions(id) on delete cascade, description text not null, category text not null, created_at timestamptz not null default now());
create table if not exists public.daily_reviews (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, review_date date not null, accomplishments text, biggest_achievement text, unfinished text, distractions text, tomorrow_goal text, created_at timestamptz not null default now(), unique(user_id,review_date));
create table if not exists public.user_settings (user_id uuid primary key references auth.users(id) on delete cascade, language text not null default 'ar', theme text not null default 'dark', timezone text not null default 'UTC', focus_minutes integer not null default 25, short_break_minutes integer not null default 5, long_break_minutes integer not null default 15, long_break_interval integer not null default 4, notification_preferences jsonb not null default '{}', updated_at timestamptz not null default now());

alter table public.profiles enable row level security;
alter table public.task_categories enable row level security;
alter table public.tasks enable row level security;
alter table public.focus_sessions enable row level security;
alter table public.goals enable row level security;
alter table public.distractions enable row level security;
alter table public.daily_reviews enable row level security;
alter table public.user_settings enable row level security;

create policy "Own profiles" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Own categories" on public.task_categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own tasks" on public.tasks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own sessions" on public.focus_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own goals" on public.goals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own distractions" on public.distractions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own reviews" on public.daily_reviews for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own settings" on public.user_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists tasks_user_due_idx on public.tasks(user_id,due_at);
create index if not exists sessions_user_started_idx on public.focus_sessions(user_id,started_at);
create index if not exists distractions_session_idx on public.distractions(session_id);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id,display_name) values (new.id, coalesce(new.raw_user_meta_data->>'name','')) on conflict do nothing;
  insert into public.user_settings(user_id) values (new.id) on conflict do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Evolution: profiles, social, groups, realtime rooms, gamification
alter table public.profiles add column if not exists username text unique;
alter table public.profiles add column if not exists avatar text not null default '◉';
alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists is_public boolean not null default true;
alter table public.profiles add column if not exists show_focus_hours boolean not null default true;
alter table public.profiles add column if not exists show_achievements boolean not null default true;
alter table public.profiles add column if not exists show_activity boolean not null default true;
alter table public.profiles add column if not exists searchable boolean not null default true;
alter table public.profiles add column if not exists show_room_status boolean not null default false;

create table if not exists public.follows (follower_id uuid not null references auth.users(id) on delete cascade, following_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(), primary key(follower_id,following_id), check(follower_id <> following_id));
alter table public.follows enable row level security;
create policy "Read follows" on public.follows for select using (auth.uid() is not null);
create policy "Manage own follows" on public.follows for all using (auth.uid() = follower_id) with check (auth.uid() = follower_id);

create table if not exists public.groups (id uuid primary key default gen_random_uuid(), name text not null, description text not null default '', avatar text not null default 'library', cover_url text, category text not null default 'Study', is_public boolean not null default true, invite_code text unique, max_members integer not null default 100, owner_id uuid not null references auth.users(id) on delete cascade, focus_goal_minutes integer not null default 240, xp bigint not null default 0, level integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.group_members (group_id uuid not null references public.groups(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, role text not null default 'member' check(role in ('owner','moderator','member')), joined_at timestamptz not null default now(), primary key(group_id,user_id));
create table if not exists public.group_messages (id uuid primary key default gen_random_uuid(), group_id uuid not null references public.groups(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, body text not null, kind text not null default 'message' check(kind in ('message','encouragement','system')), created_at timestamptz not null default now());
create table if not exists public.room_presence (group_id uuid not null references public.groups(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, status text not null default 'idle' check(status in ('idle','focusing','break','offline')), task_visible boolean not null default false, timer_visible boolean not null default true, session_started_at timestamptz, remaining_seconds integer, updated_at timestamptz not null default now(), primary key(group_id,user_id));

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;
alter table public.room_presence enable row level security;
create policy "Public or member groups" on public.groups for select using (is_public or exists(select 1 from public.group_members gm where gm.group_id=id and gm.user_id=auth.uid()));
create policy "Authenticated creates groups" on public.groups for insert to authenticated with check(owner_id=auth.uid());
create policy "Owners update groups" on public.groups for update using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy "Members read membership" on public.group_members for select using(auth.uid() is not null);
create policy "Users join groups" on public.group_members for insert to authenticated with check(user_id=auth.uid());
create policy "Users leave or owners manage" on public.group_members for delete using(user_id=auth.uid() or exists(select 1 from public.groups g where g.id=group_id and g.owner_id=auth.uid()));
create policy "Members read messages" on public.group_messages for select using(auth.uid() is not null);
create policy "Members send messages" on public.group_messages for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.group_members gm where gm.group_id=group_id and gm.user_id=auth.uid()));
create policy "Members read presence" on public.room_presence for select using(auth.uid() is not null);
create policy "Users manage presence" on public.room_presence for all using(auth.uid()=user_id) with check(auth.uid()=user_id);

create table if not exists public.user_progress (user_id uuid primary key references auth.users(id) on delete cascade, total_xp bigint not null default 0, level integer not null default 1, coins integer not null default 0, updated_at timestamptz not null default now());
create table if not exists public.quests (id uuid primary key default gen_random_uuid(), code text unique not null, period text not null check(period in ('daily','weekly')), name_ar text not null, name_en text not null, target integer not null, xp_reward integer not null, coin_reward integer not null default 0, active boolean not null default true);
create table if not exists public.user_quests (user_id uuid not null references auth.users(id) on delete cascade, quest_id uuid not null references public.quests(id) on delete cascade, progress integer not null default 0, completed boolean not null default false, period_start date not null, completed_at timestamptz, primary key(user_id,quest_id,period_start));
create table if not exists public.world_progress (user_id uuid primary key references auth.users(id) on delete cascade, stage integer not null default 1, focus_minutes integer not null default 0, current_xp bigint not null default 0, inventory jsonb not null default '[]', placements jsonb not null default '{}', updated_at timestamptz not null default now());

alter table public.user_progress enable row level security;
alter table public.quests enable row level security;
alter table public.user_quests enable row level security;
alter table public.world_progress enable row level security;
create policy "Read own progress" on public.user_progress for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy "Read quests" on public.quests for select using(active);
create policy "Own quests" on public.user_quests for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
create policy "Own world" on public.world_progress for all using(auth.uid()=user_id) with check(auth.uid()=user_id);

insert into public.quests(code,period,name_ar,name_en,target,xp_reward,coin_reward) values
('focus_60','daily','ركّز لمدة 60 دقيقة','Focus for 60 minutes',60,120,10),
('tasks_2','daily','أنجز مهمتين','Complete 2 tasks',2,80,8),
('room_1','daily','حضُر غرفة دراسة','Join a study room',1,60,5),
('focus_300','weekly','ركّز لمدة 5 ساعات','Focus for 5 hours',300,400,30)
ON CONFLICT(code) do nothing;

alter publication supabase_realtime add table public.group_messages, public.room_presence, public.group_members;

create or replace function public.award_focus_xp(p_session_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare v_user uuid; v_seconds integer; v_xp integer;
begin
  select user_id,duration_seconds into v_user,v_seconds from public.focus_sessions where id=p_session_id and status='completed';
  if v_user is null or v_seconds is null or v_seconds < 300 then return; end if;
  v_xp := greatest(1,v_seconds/60);
  insert into public.user_progress(user_id,total_xp,level,updated_at) values(v_user,v_xp,1+floor(v_xp/500),now())
  on conflict(user_id) do update set total_xp=public.user_progress.total_xp + v_xp, level=1+floor((public.user_progress.total_xp+v_xp)/500),updated_at=now();
  insert into public.world_progress(user_id,focus_minutes,stage,updated_at) values(v_user,v_seconds/60,1,now())
  on conflict(user_id) do update set focus_minutes=public.world_progress.focus_minutes+excluded.focus_minutes,
    stage=case when public.world_progress.focus_minutes+excluded.focus_minutes>=6000 then 5 when public.world_progress.focus_minutes+excluded.focus_minutes>=3000 then 4 when public.world_progress.focus_minutes+excluded.focus_minutes>=1200 then 3 when public.world_progress.focus_minutes+excluded.focus_minutes>=300 then 2 else 1 end,
    updated_at=now();
end; $$;
