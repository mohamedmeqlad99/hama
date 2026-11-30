-- Public profile discovery and username lookup
drop policy if exists "Public discoverable profiles" on public.profiles;
create policy "Public discoverable profiles"
  on public.profiles for select
  using (is_public = true and searchable = true);

create or replace function public.is_username_available(candidate text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select not exists (
    select 1 from public.profiles
    where lower(username) = lower(trim(candidate))
  );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;
