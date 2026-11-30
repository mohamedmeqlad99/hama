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
