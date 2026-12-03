-- Galaxy: bodies can carry a name (set by their owner); the owner also sees
-- the task the session was for. Additive and re-runnable.

alter table public.galaxy_bodies add column if not exists name text;
do $$ begin
  alter table public.galaxy_bodies add constraint galaxy_bodies_name_len check (name is null or char_length(name) between 1 and 40);
exception when duplicate_object then null; end $$;

create or replace function public.name_galaxy_body(p_body bigint, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.assert_not_suspended();
  if v_name is not null and char_length(v_name) > 40 then raise exception 'name too long' using errcode = '22023'; end if;
  update public.galaxy_bodies set name = v_name where id = p_body and user_id = v_me;
  if not found then raise exception 'body not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.name_galaxy_body(bigint, text) from public, anon;
grant execute on function public.name_galaxy_body(bigint, text) to authenticated;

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
    'mine', v_state = 'self',
    'bodies', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'seed', b.seed, 'minutes', b.minutes, 'created_at', b.created_at,
        'name', b.name, 'task', case when v_state = 'self' then b.task end) order by b.id)
      from (select gb.*, t.title as task from public.galaxy_bodies gb
            left join public.focus_sessions s on s.id = gb.session_id
            left join public.tasks t on t.id = s.task_id
            where gb.user_id = p.id order by gb.id desc limit 2000) b), '[]'));
end $$;
revoke all on function public.get_galaxy(text) from public, anon;
grant execute on function public.get_galaxy(text) to authenticated;
