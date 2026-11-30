-- Access-control tests for the hardening migration. Run via
-- supabase/tests/run.sh against a throwaway local Postgres only.
\set ON_ERROR_STOP 1
\set QUIET 1

create schema if not exists hama_test;
grant usage on schema hama_test to anon, authenticated;

-- Runs a statement as the current role; returns 'ok' or the SQLSTATE.
create or replace function hama_test.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok';
exception when others then return sqlstate; end $$;
-- Runs a statement and returns how many rows it affected (or -1 on error).
create or replace function hama_test.rows(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin execute p_sql; get diagnostics n = row_count; return n;
exception when others then return -1; end $$;
create or replace function hama_test.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAIL: %', p_label; end if;
  raise notice 'pass: %', p_label;
end $$;
create or replace function hama_test.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
$$;
grant execute on all functions in schema hama_test to anon, authenticated;

\set alice '''00000000-0000-0000-0000-00000000000a'''
\set bob '''00000000-0000-0000-0000-00000000000b'''
\set mallory '''00000000-0000-0000-0000-00000000000c'''

-- Fresh fixtures (test database only).
delete from public.groups where name like 'test-%';
delete from public.focus_sessions;
delete from public.user_progress;
delete from public.world_progress;
delete from public.follows;

-- ---------------------------------------------------------------- signup
select hama_test.ok((select username from profiles where id = :alice) = 'alice', 'signup username saved by trigger');
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'dup@test.local', '{"username":"ALICE"}'),
  ('00000000-0000-0000-0000-0000000000d2', 'bad@test.local', '{"username":"x y"}')
on conflict do nothing;
select hama_test.ok((select username from profiles where id = '00000000-0000-0000-0000-0000000000d1') is null,
  'case-insensitive duplicate username is not taken at signup (signup still succeeds)');
select hama_test.ok((select username from profiles where id = '00000000-0000-0000-0000-0000000000d2') is null,
  'invalid username is dropped at signup');

set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok(hama_test.try($$update profiles set username = 'Alice' where id = auth.uid()$$) = '23505',
  'cannot claim a username differing only in case');
select hama_test.ok(hama_test.try($$update profiles set username = 'bad name!' where id = auth.uid()$$) = '23514',
  'username format enforced');
reset role;

-- ---------------------------------------------------------------- profiles
set role anon;
select hama_test.as_user(null);
select hama_test.ok((select count(*) from profiles) = 0, 'anon cannot read profile rows');
select hama_test.ok(hama_test.try($$select * from search_profiles('')$$) = '42501', 'anon cannot search profiles');
select hama_test.ok(is_username_available('nobody_here'), 'anon can check username availability');
select hama_test.ok(not is_username_available('ALICE'), 'availability check is case-insensitive');
reset role;

update profiles set is_public = false where id = :bob;
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from profiles where id <> auth.uid()) = 0, 'users cannot read other profile rows directly');
select hama_test.ok((select count(*) from search_profiles('ali')) = 1, 'search finds public profiles');
select hama_test.ok((select count(*) from search_profiles('bob')) = 0, 'search hides private profiles');

-- ---------------------------------------------------------------- follows
select hama_test.ok(hama_test.try($$insert into follows values (auth.uid(), '00000000-0000-0000-0000-00000000000a')$$) = 'ok',
  'can follow a public profile');
select hama_test.ok(hama_test.try($$insert into follows values (auth.uid(), '00000000-0000-0000-0000-00000000000b')$$) = '42501',
  'cannot follow a private profile');
select hama_test.ok(hama_test.try($$insert into follows values ('00000000-0000-0000-0000-00000000000a', auth.uid())$$) = '42501',
  'cannot create a follow on behalf of someone else');
select hama_test.ok((select count(*) from list_following()) = 1 and (select is_following from search_profiles('alice')),
  'following list and search reflect the real relationship');
select hama_test.as_user(:bob);
select hama_test.ok((select count(*) from follows) = 0, 'third parties cannot see others'' follows');
select hama_test.as_user(:alice);
select hama_test.ok((select followers from my_follow_counts()) = 1, 'followed user sees follower count');
reset role;
update profiles set is_public = true where id = :bob;

-- ---------------------------------------------------------------- groups
set role authenticated;
select hama_test.as_user(:bob);
insert into groups(id, name, is_public, owner_id) values
  ('11111111-1111-1111-1111-111111111111', 'test-private', false, auth.uid()),
  ('22222222-2222-2222-2222-222222222222', 'test-public', true, auth.uid());
select hama_test.ok((select role from group_members where group_id = '11111111-1111-1111-1111-111111111111' and user_id = auth.uid()) = 'owner',
  'creating a group makes the creator its owner member');
insert into group_messages(group_id, user_id, body) values ('11111111-1111-1111-1111-111111111111', auth.uid(), 'secret plan');
select hama_test.ok(hama_test.try($$update groups set xp = 999999 where owner_id = auth.uid()$$) = '42501',
  'owners cannot write group xp');
select hama_test.ok(hama_test.try($$insert into groups(name, owner_id) values ('test-hijack', '00000000-0000-0000-0000-00000000000a')$$) = '42501',
  'cannot create a group owned by someone else');

select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from groups where id = '11111111-1111-1111-1111-111111111111') = 0, 'private group invisible to non-members');
select hama_test.ok((select count(*) from list_groups() where name = 'test-private') = 0, 'list_groups hides private groups from non-members');
select hama_test.ok(hama_test.try($$insert into group_members(group_id, user_id) values ('11111111-1111-1111-1111-111111111111', auth.uid())$$) = '42501',
  'cannot join a private group');
select hama_test.ok(hama_test.try($$insert into group_members(group_id, user_id, role) values ('22222222-2222-2222-2222-222222222222', auth.uid(), 'owner')$$) = '42501',
  'cannot join as owner');
select hama_test.ok(hama_test.try($$insert into group_members(group_id, user_id) values ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-00000000000a')$$) = '42501',
  'cannot add someone else to a group');
select hama_test.ok(hama_test.try($$insert into group_members(group_id, user_id) values ('22222222-2222-2222-2222-222222222222', auth.uid())$$) = 'ok',
  'can join a public group as member');
select hama_test.ok(hama_test.try($$update group_members set role = 'owner' where user_id = auth.uid()$$) = '42501',
  'cannot promote self');
select hama_test.ok((select count(*) from group_messages where group_id = '11111111-1111-1111-1111-111111111111') = 0,
  'cannot read private group messages');
select hama_test.ok(hama_test.try($$insert into group_messages(group_id, user_id, body) values ('11111111-1111-1111-1111-111111111111', auth.uid(), 'injected')$$) = '42501',
  'cannot post into a group you are not in (was possible before)');
select hama_test.ok(hama_test.try($$insert into group_messages(group_id, user_id, body) values ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-00000000000b', 'spoof')$$) = '42501',
  'cannot post as another user');
select hama_test.ok(hama_test.try($$insert into group_messages(group_id, user_id, body, kind) values ('22222222-2222-2222-2222-222222222222', auth.uid(), 'x', 'system')$$) = '42501',
  'cannot post system messages');
select hama_test.ok(hama_test.try($$insert into group_messages(group_id, user_id, body) values ('22222222-2222-2222-2222-222222222222', auth.uid(), 'hello')$$) = 'ok',
  'members can post in their group');
select hama_test.ok(hama_test.try($$insert into room_presence(group_id, user_id, status) values ('11111111-1111-1111-1111-111111111111', auth.uid(), 'focusing')$$) = '42501',
  'cannot set presence in a group you are not in');
select hama_test.ok(hama_test.try($$insert into room_presence(group_id, user_id, status) values ('22222222-2222-2222-2222-222222222222', auth.uid(), 'focusing')$$) = 'ok',
  'members can set their presence');
select hama_test.ok((select count(*) from group_room_members('11111111-1111-1111-1111-111111111111')) = 0,
  'group_room_members returns nothing to non-members');
select hama_test.ok((select member_count = 2 and focusing_count = 1 and is_member from list_groups() where name = 'test-public'),
  'list_groups reports real member and focusing counts');
select hama_test.ok(hama_test.rows($$delete from group_members where group_id = '22222222-2222-2222-2222-222222222222' and user_id = '00000000-0000-0000-0000-00000000000b'$$) = 0,
  'members cannot remove others');

select hama_test.as_user(:bob);
select hama_test.ok((select count(*) from group_room_members('22222222-2222-2222-2222-222222222222') where status = 'focusing') = 1,
  'members see each other''s live presence');
select hama_test.ok(hama_test.rows($$delete from group_members where group_id = '22222222-2222-2222-2222-222222222222' and user_id = auth.uid()$$) = 0,
  'owner cannot orphan the group by leaving');
select hama_test.ok(hama_test.rows($$delete from group_members where group_id = '22222222-2222-2222-2222-222222222222' and user_id = '00000000-0000-0000-0000-00000000000c'$$) = 1,
  'owner can remove a member');
select hama_test.ok((select count(*) from room_presence where group_id = '22222222-2222-2222-2222-222222222222' and user_id = '00000000-0000-0000-0000-00000000000c') = 0,
  'removed member''s presence is cleared');
reset role;

-- ---------------------------------------------------------------- XP
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok(hama_test.try($$insert into user_progress(user_id, total_xp) values (auth.uid(), 999999)$$) = '42501', 'cannot insert own XP');
select hama_test.ok(hama_test.try($$update world_progress set stage = 5 where user_id = auth.uid()$$) = '42501', 'cannot edit own world progress');
select hama_test.ok(hama_test.try($$insert into focus_sessions(user_id, session_type, duration_seconds, status, started_at) values (auth.uid(), 'focus', 10800, 'completed', now())$$) = '42501',
  'cannot insert a forged completed session');
select hama_test.ok(hama_test.try($$select award_focus_xp(gen_random_uuid())$$) = '42501', 'legacy award_focus_xp not callable');
select hama_test.ok(hama_test.try($$select start_focus_session(5)$$) = '22023', 'planned duration below 1 minute rejected');
select hama_test.ok(hama_test.try($$select start_focus_session(99999)$$) = '22023', 'planned duration above 3 hours rejected');
reset role;

set role anon;
select hama_test.as_user(null);
select hama_test.ok(hama_test.try($$select start_focus_session(1500)$$) = '42501', 'anon cannot start sessions');
reset role;

set role authenticated;
select hama_test.as_user(:mallory);
create temp table s1 as select start_focus_session(1500) as id;
select hama_test.ok(hama_test.try($$select complete_focus_session((select id from s1))$$) = '22023',
  'completing before the planned time has elapsed is rejected');
reset role;
-- Simulate 25 real minutes passing.
update focus_sessions set started_at = now() - interval '25 minutes' where id = (select id from s1);

set role authenticated;
select hama_test.as_user(:alice);
select hama_test.ok(hama_test.try($$select complete_focus_session((select id from s1))$$) = 'P0002',
  'cannot complete another user''s session');
select hama_test.as_user(:mallory);
select hama_test.ok((select (complete_focus_session(id)->>'xp')::int = 25 from s1), 'completed 25 min session awards 25 XP');
select hama_test.ok((select (complete_focus_session(id)->>'xp')::int = 0 from s1), 'replaying completion awards nothing');
select hama_test.ok((select total_xp = 25 and level = 1 from user_progress where user_id = auth.uid()), 'XP total is exactly 25');
select hama_test.ok((select focus_minutes = 25 and stage = 1 from world_progress where user_id = auth.uid()), 'world minutes recorded');

create temp table s2 as select start_focus_session(1500) as id;
create temp table s3 as select start_focus_session(1500) as id;
select hama_test.ok((select status from focus_sessions where id = (select id from s2)) = 'abandoned',
  'starting a new session abandons the previous one (no parallel farming)');
reset role;

\echo 'ALL ACCESS-CONTROL TESTS PASSED'
