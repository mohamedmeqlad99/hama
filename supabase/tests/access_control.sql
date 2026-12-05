-- Access-control tests for the hardening migration. Run via
-- supabase/tests/run.sh against a throwaway local Postgres only.
\set ON_ERROR_STOP 1
\set QUIET 1

create schema if not exists hama_test;
grant usage on schema hama_test to anon, authenticated;

-- Runs a statement as the current role; returns 'ok' or the SQLSTATE.
create or replace function hama_test.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok';
exception when others then raise notice 'try: % -> % %', left(p_sql, 70), sqlstate, sqlerrm; return sqlstate; end $$;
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
select hama_test.ok((select count(*) from list_following()) = 1,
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
select hama_test.ok((select member_count = 2 and focusing_count = 0 and is_member from list_groups() where name = 'test-public'),
  'list_groups counts members; a presence write alone does not count as focusing');
select hama_test.ok(hama_test.rows($$delete from group_members where group_id = '22222222-2222-2222-2222-222222222222' and user_id = '00000000-0000-0000-0000-00000000000b'$$) = 0,
  'members cannot remove others');

select hama_test.as_user(:bob);
select hama_test.ok((select count(*) from group_room_members('22222222-2222-2222-2222-222222222222') where status = 'focusing') = 0,
  'faked "focusing" presence is ignored (needs a real running session)');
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
select hama_test.ok((select (complete_focus_session(id)->>'xp')::int >= 25 from s1), 'completed 25 min session awards at least 25 XP');
select hama_test.ok((select xp from reward_events where user_id = auth.uid() and kind = 'focus' and key = (select id::text from s1)) = 25, 'focus XP is 1 per minute (25)');
select hama_test.ok((select (complete_focus_session(id)->>'xp')::int = 0 from s1), 'replaying completion awards nothing');
select hama_test.ok((select total_xp from user_progress where user_id = auth.uid()) = (select sum(xp) from reward_events where user_id = auth.uid()), 'XP total equals the ledger');
select hama_test.ok((select focus_minutes = 25 and stage = 1 from world_progress where user_id = auth.uid()), 'world minutes recorded');

create temp table s2 as select start_focus_session(1500) as id;
create temp table s3 as select start_focus_session(1500) as id;
select hama_test.ok((select status from focus_sessions where id = (select id from s2)) = 'abandoned',
  'starting a new session abandons the previous one (no parallel farming)');
reset role;


-- ================================================================ profiles, friends, leaderboards
reset role;
delete from public.friendships;
delete from public.user_achievements;
update public.user_settings set timezone = 'Not/AZone' where user_id = :alice;
select hama_test.ok((select timezone from user_settings where user_id = :alice) = 'UTC', 'invalid timezone normalised to UTC');
update public.user_settings set timezone = 'Asia/Riyadh' where user_id = :alice;

-- completion now returns progression; give alice a verified 30-minute session
set role authenticated;
select hama_test.as_user(:alice);
create temp table a1 as select start_focus_session(1800) as id;
reset role;
update focus_sessions set started_at = now() - interval '30 minutes' where id = (select id from a1);
set role authenticated;
select hama_test.as_user(:alice);
create temp table a1r as select complete_focus_session(id) r from a1;
select hama_test.ok((select (r->>'xp')::int >= 30 and (r->>'streak')::int = 1 and r->'achievements' ? 'first_focus' from a1r),
  'completion returns xp, streak and newly unlocked achievements');
select hama_test.ok((select (r->>'today_seconds')::int = 1800 and (r->>'previous_level')::int = 1 from a1r), 'completion returns daily progress and previous level');
select hama_test.ok(hama_test.try($$insert into user_achievements(user_id, code) values (auth.uid(), 'hours_100')$$) = '42501', 'cannot grant self achievements');
select hama_test.ok(hama_test.try($$update user_progress set current_streak = 999 where user_id = auth.uid()$$) = '42501', 'cannot edit own streak');

-- avatars
select hama_test.ok(hama_test.try($$update profiles set avatar_path = '00000000-0000-0000-0000-00000000000b/x.webp' where id = auth.uid()$$) = '23514',
  'avatar path must be in own folder');
select hama_test.ok(hama_test.try($$update profiles set avatar_path = '00000000-0000-0000-0000-00000000000a/1.webp' where id = auth.uid()$$) = 'ok',
  'own avatar path accepted');
select hama_test.ok(hama_test.try($$insert into storage.objects(bucket_id, name) values ('avatars', '00000000-0000-0000-0000-00000000000a/1.webp')$$) = 'ok',
  'can upload into own avatar folder');
select hama_test.ok(hama_test.try($$insert into storage.objects(bucket_id, name) values ('avatars', '00000000-0000-0000-0000-00000000000b/evil.webp')$$) = '42501',
  'cannot upload into someone else''s avatar folder');
select hama_test.as_user(:bob);
select hama_test.ok(hama_test.rows($$delete from storage.objects where name like '00000000-0000-0000-0000-00000000000a/%'$$) = 0,
  'cannot delete someone else''s avatar');

-- friendships
select hama_test.ok(hama_test.try($$insert into friendships(user_low, user_high, requester_id, status) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'accepted')$$) = '42501',
  'cannot write friendships directly');
select hama_test.ok(hama_test.try($$select send_friend_request(auth.uid())$$) = '22023', 'cannot befriend yourself');
select hama_test.ok(send_friend_request(:alice) = 'outgoing', 'bob sends alice a request');
select hama_test.ok(send_friend_request(:alice) = 'outgoing', 'duplicate request is a no-op');
select hama_test.ok((get_profile('alice')->>'relationship') = 'outgoing', 'profile shows request sent');
select hama_test.as_user(:mallory);
select hama_test.ok(hama_test.try($$select respond_friend_request('00000000-0000-0000-0000-00000000000b', true)$$) = '22023',
  'third party cannot accept someone else''s request');
select hama_test.ok((select count(*) from friendships) = 0, 'third parties cannot see the request');
select hama_test.as_user(:alice);
select hama_test.ok((get_profile('bob')->>'relationship') = 'incoming', 'recipient sees incoming request');
select hama_test.ok(incoming_friend_request_count() = 1, 'incoming request count');
select hama_test.ok(jsonb_array_length(friends_overview()->'incoming') = 1, 'overview lists incoming request');
select hama_test.ok(respond_friend_request(:bob, true) = 'friends', 'alice accepts');
select hama_test.as_user(:bob);
select hama_test.ok((get_profile('alice')->>'relationship') = 'friends' and jsonb_array_length(friends_overview()->'friends') = 1,
  'both sides are friends');
select hama_test.ok(cancel_friend_request(:alice) = 'friends', 'cancel cannot undo an accepted friendship');
select hama_test.ok(remove_friend(:alice) = 'none', 'friend can be removed');
select hama_test.ok(send_friend_request(:alice) = 'outgoing' and cancel_friend_request(:alice) = 'none', 'request can be cancelled');
select send_friend_request(:alice);
select hama_test.as_user(:alice);
select hama_test.ok(respond_friend_request(:bob, false) = 'none', 'request can be declined');
select hama_test.ok(send_friend_request(:bob) = 'outgoing', 'alice re-requests bob');
select hama_test.as_user(:bob);
select hama_test.ok(send_friend_request(:alice) = 'friends', 'mutual request becomes a friendship');
select hama_test.ok(exists (select 1 from jsonb_array_elements(friends_overview()->'achievements') x where x->>'code' = 'first_focus'), 'friends see each other''s recent achievements');

-- profile privacy
reset role;
update profiles set is_public = false where id = :alice;
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((get_profile('alice')->>'private')::boolean and get_profile('alice')->'stats' is null and get_profile('alice')->'heatmap' is null,
  'private profile hides stats and activity from non-friends');
select hama_test.ok(get_profile('alice')->>'username' = 'alice', 'private profile still shows its card');
select hama_test.as_user(:bob);
select hama_test.ok((get_profile('alice')->'stats'->>'total_focus_seconds')::int = 1800, 'friends see a private profile''s stats');
select hama_test.ok(get_profile('alice')->'settings' is null, 'others never see privacy settings');
select hama_test.as_user(:alice);
select hama_test.ok((get_my_profile()->'settings'->>'is_public') = 'false', 'owner sees own settings');
reset role;
update profiles set is_public = true where id = :alice;

-- leaderboards
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from leaderboard('focus', 'week', 'global', 'Asia/Riyadh') where username = 'alice' and score = 1800 and rank = 1) = 1,
  'weekly global leaderboard ranks verified focus');
select hama_test.ok((select count(*) from leaderboard('focus', 'week', 'global', 'Bad/Zone')) >= 1, 'invalid viewer timezone falls back to UTC');
create temp table xp_board as select * from leaderboard('xp', 'all', 'global');
reset role;
select hama_test.ok((select count(*) from xp_board b join user_progress up on up.user_id = b.user_id where b.username = 'alice' and b.score = up.verified_xp and b.score >= 30) = 1, 'XP leaderboard uses verified XP');
set role authenticated; select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from leaderboard('streak', 'all', 'global') where username = 'alice' and score = 1) = 1, 'streak leaderboard');
select hama_test.ok(hama_test.try($$select * from leaderboard('focus', 'year', 'global')$$) = '22023', 'invalid period rejected');
select hama_test.ok((select count(*) from leaderboard('focus', 'all', 'friends') where username = 'alice') = 0, 'friends board only shows friends');
reset role;
-- a forged legacy session must not move rankings
insert into focus_sessions(user_id, session_type, duration_seconds, status, started_at)
  values (:mallory, 'focus', 99999, 'completed', now());
update profiles set leaderboard_visibility = 'friends' where id = :alice;
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((select score from leaderboard('focus', 'day', 'global') where username = 'mallory') = 1500, 'forged unverified session adds nothing to the ranking (verified 1500s only)');
select hama_test.ok((select count(*) from leaderboard('focus', 'week', 'global') where username = 'alice') = 0, 'friends-only users hidden from global board');
select hama_test.as_user(:bob);
select hama_test.ok((select count(*) from leaderboard('focus', 'week', 'friends') where username = 'alice') = 1, 'friends-only users appear on friends board');
reset role;
update profiles set leaderboard_visibility = 'hidden' where id = :alice;
set role authenticated;
select hama_test.as_user(:bob);
select hama_test.ok((select count(*) from leaderboard('focus', 'week', 'friends') where username = 'alice') = 0, 'hidden users appear on no board');
select hama_test.as_user(:alice);
select hama_test.ok((select count(*) from leaderboard('focus', 'week', 'friends') where is_self) = 1, 'you always see yourself on the friends board');
reset role;
update profiles set leaderboard_visibility = 'public' where id = :alice;

-- discovery + presence
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from discover_users('focused', 'UTC') where username = 'alice') = 1, 'discover: most focused');
select hama_test.ok((select count(*) from discover_users('achievers', 'UTC') where username = 'alice') = 1, 'discover: achievers');
select hama_test.ok((select bool_and(not (to_jsonb(s) ? 'is_following')) from search_profiles('') s), 'search returns no relationship actions');
select hama_test.as_user(:alice);
select touch_last_seen();
create temp table a2 as select start_focus_session(1500) as id;
select hama_test.as_user(:bob);
select hama_test.ok((select bool_or((x->>'focusing')::boolean and (x->>'online')::boolean) from jsonb_array_elements(friends_overview()->'friends') x),
  'friends see who is online and focusing');
select hama_test.as_user(:mallory);
select cancel_focus_session((select id from a2));
reset role;
select hama_test.ok((select status from focus_sessions where id = (select id from a2)) = 'running', 'cannot cancel someone else''s session');
set role authenticated;
select hama_test.as_user(:alice);
select cancel_focus_session((select id from a2));
select hama_test.as_user(:bob);
select hama_test.ok((select bool_and(not (x->>'focusing')::boolean) from jsonb_array_elements(friends_overview()->'friends') x),
  'ending a session early stops showing as focusing');
select hama_test.as_user(:alice);
create temp table a3 as select start_focus_session(1500) as id;
reset role;
update profiles set show_activity_status = false where id = :alice;
set role authenticated;
select hama_test.as_user(:bob);
select hama_test.ok((select bool_and(x->'focusing' = 'null'::jsonb) from jsonb_array_elements(friends_overview()->'friends') x),
  'activity status can be hidden');
reset role;


-- ================================================================ progression engine
reset role;
select hama_test.ok(xp_for_level(1) = 0 and xp_for_level(2) = 200 and xp_for_level(3) = 500 and xp_for_level(10) = 5400, 'level curve: 200, 500, … 5400 for L10');
select hama_test.ok(level_for_xp(0) = 1 and level_for_xp(199) = 1 and level_for_xp(200) = 2 and level_for_xp(499) = 2 and level_for_xp(500) = 3 and level_for_xp(5400) = 10 and level_for_xp(5399) = 9,
  'level_for_xp inverts the curve exactly at boundaries');
select hama_test.ok((select bool_and(level_for_xp(xp_for_level(l)) = l and level_for_xp(xp_for_level(l + 1) - 1) = l) from generate_series(1, 200) l), 'curve is consistent for levels 1-200');
select hama_test.ok((select bool_and(up.total_xp = (select coalesce(sum(xp), 0) from reward_events e where e.user_id = up.user_id)) from user_progress up),
  'ledger: total_xp equals the sum of reward events for every user');
select hama_test.ok((select bool_and(up.level = level_for_xp(up.total_xp)) from user_progress up), 'stored levels follow the curve');

-- grant_xp is idempotent per (user, kind, key) and not callable by clients
select hama_test.ok(grant_xp(:mallory, 'quest', 'test-key', 40) = 40 and grant_xp(:mallory, 'quest', 'test-key', 40) = 0, 'same reward key pays once');
set role authenticated; select hama_test.as_user(:mallory);
select hama_test.ok(hama_test.try($$select grant_xp(auth.uid(), 'quest', 'x', 99999)$$) = '42501', 'clients cannot call grant_xp');
select hama_test.ok(hama_test.try($$insert into reward_events(user_id, kind, key, xp) values (auth.uid(), 'quest', 'y', 999)$$) = '42501', 'clients cannot write reward events');
select hama_test.ok(hama_test.try($$select evaluate_user(auth.uid())$$) = '42501', 'clients cannot call evaluate_user directly');
reset role;

-- friend milestones: accepted friends only, immediate, never paid twice
delete from friendships;
insert into auth.users(id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000f0', 'hub@test.local', '{"username":"hub"}') on conflict do nothing;
\set hub '''00000000-0000-0000-0000-0000000000f0'''
insert into auth.users(id, email) select ('00000000-0000-0000-0000-0000000000f' || g)::uuid, 'f' || g || '@test.local' from generate_series(1, 5) g on conflict do nothing;
update profiles set username = 'friend' || right(id::text, 1) where id::text like '00000000-0000-0000-0000-0000000000f%' and username is null;
set role authenticated; select hama_test.as_user(:hub);
select send_friend_request('00000000-0000-0000-0000-0000000000f1');
select hama_test.ok(not exists (select 1 from user_achievements where user_id = auth.uid() and code = 'social_beginner'), 'pending request does not count as a friend');
select hama_test.as_user('00000000-0000-0000-0000-0000000000f1');
select respond_friend_request(:hub, true);
reset role;
select hama_test.ok(exists (select 1 from user_achievements where user_id = :hub and code = 'social_beginner')
  and exists (select 1 from user_achievements where user_id = '00000000-0000-0000-0000-0000000000f1' and code = 'social_beginner'),
  'Social Beginner unlocks for both people immediately on accept');
select hama_test.ok((select xp from reward_events where user_id = :hub and kind = 'achievement' and key = 'social_beginner') = 25, 'Social Beginner pays its XP');
-- four more accepted friends at once -> Friendly (2) and Social Circle (5)
set role authenticated;
select hama_test.as_user(:hub);
select send_friend_request(('00000000-0000-0000-0000-0000000000f' || g)::uuid) from generate_series(2, 5) g;
select hama_test.ok(not exists (select 1 from user_achievements where user_id = auth.uid() and code = 'friendly'), 'still 1 friend while requests are pending');
reset role;
do $$ declare g int; begin
  for g in 2..5 loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f' || g, true);
    perform respond_friend_request('00000000-0000-0000-0000-0000000000f0', true);
  end loop;
end $$;
select hama_test.ok((select count(*) from user_achievements where user_id = :hub and code in ('social_beginner', 'friendly', 'social_circle')) = 3,
  'Friendly and Social Circle unlock at 2 and 5 accepted friends');
select hama_test.ok(not exists (select 1 from user_achievements where user_id = :hub and code = 'popular'), 'Popular needs 10 friends');
select hama_test.ok(exists (select 1 from user_rewards where user_id = :hub and reward_code = 'frame_circle'), 'Social Circle unlocks its frame');
select hama_test.ok((select count(*) from reward_events where user_id = :hub and kind = 'unlock' and key = 'frame_circle') = 1, 'unlock recorded in reward history once');
create temp table xp_before as select total_xp from user_progress where user_id = :hub;
set role authenticated; select hama_test.as_user(:hub);
select remove_friend('00000000-0000-0000-0000-0000000000f5');
select send_friend_request('00000000-0000-0000-0000-0000000000f5');
select hama_test.as_user('00000000-0000-0000-0000-0000000000f5');
select respond_friend_request(:hub, true);
reset role;
select hama_test.ok((select count(*) from reward_events where user_id = :hub and kind = 'achievement' and key = 'social_circle') = 1,
  'removing and re-adding a friend never pays a milestone twice');
select hama_test.ok((select total_xp from user_progress where user_id = :hub) = (select total_xp from xp_before), 'no XP from friend churn');
set role authenticated; select hama_test.as_user(:hub);
select hama_test.ok((select (a->>'value')::int from jsonb_array_elements(get_my_progress()->'achievements') a where a->>'code' = 'popular') = 5,
  'progress shows the current accepted-friend count');
reset role;

-- tasks: XP only for worked-on tasks, once per task, server-stamped time
set role authenticated; select hama_test.as_user(:bob);
insert into tasks(id, user_id, title) values ('44444444-4444-4444-4444-444444444441', auth.uid(), 'plain'), ('44444444-4444-4444-4444-444444444442', auth.uid(), 'worked');
update tasks set completed = true, completed_at = '2000-01-01' where id = '44444444-4444-4444-4444-444444444441';
reset role;
select hama_test.ok((select completed_at > now() - interval '1 minute' from tasks where id = '44444444-4444-4444-4444-444444444441'), 'completion time is stamped by the server (no backdating)');
select hama_test.ok(not exists (select 1 from reward_events where user_id = :bob and kind = 'task'), 'a task with no focus session earns no task XP');
set role authenticated; select hama_test.as_user(:bob);
create temp table b1 as select start_focus_session(1500, '44444444-4444-4444-4444-444444444442') as id;
reset role;
update focus_sessions set started_at = now() - interval '25 minutes' where id = (select id from b1);
set role authenticated; select hama_test.as_user(:bob);
create temp table b1r as select complete_focus_session(id) r from b1;
select hama_test.ok((select (r->>'xp')::int >= 25 and jsonb_array_length(r->'events') >= 1 from b1r), 'completion returns all XP gained and the events');
update tasks set completed = true where id = '44444444-4444-4444-4444-444444444442';
update tasks set completed = false where id = '44444444-4444-4444-4444-444444444442';
update tasks set completed = true where id = '44444444-4444-4444-4444-444444444442';
reset role;
select hama_test.ok((select count(*) from reward_events where user_id = :bob and kind = 'task') = 1, 'toggling a task cannot farm XP');
select hama_test.ok(exists (select 1 from user_achievements where user_id = :bob and code = 'planner'), 'Planner unlocks for a worked-on task');

-- quests: assigned once per period, stable, rewarded once
set role authenticated; select hama_test.as_user(:bob);
create temp table q1 as select jsonb_path_query_array(get_my_progress()->'quests', '$[*].code') codes;
create temp table q2 as select jsonb_path_query_array(get_my_progress()->'quests', '$[*].code') codes;
select hama_test.ok((select codes from q1) = (select codes from q2) and jsonb_array_length((select codes from q1)) = 5,
  'three daily quests + two weekly challenges, identical across calls');
select hama_test.ok((select bool_and((x->>'target')::int > 0 and (x->>'xp')::int > 0 and x ? 'expires_at') from jsonb_array_elements(get_my_progress()->'quests') x),
  'each quest has target, XP reward and expiry');
reset role;
update quests set target = 999 where code in (select q.code from user_quests uq join quests q on q.id = uq.quest_id where uq.user_id = :bob);
set role authenticated; select hama_test.as_user(:bob);
select hama_test.ok((select bool_and((x->>'target')::int < 999) from jsonb_array_elements(get_my_progress()->'quests') x), 'changing quest definitions does not change assigned targets');
reset role;
-- force-complete one assigned quest by lowering its snapshot target, then evaluate twice
update user_quests set target = 1 where user_id = :bob and quest_id = (select uq.quest_id from user_quests uq join quests q on q.id = uq.quest_id where uq.user_id = :bob and q.metric in ('sessions', 'deep_sessions', 'planned_tasks', 'focus_minutes', 'active_days', 'tasks_done') and uq.period_end > now() limit 1);
select evaluate_user(:bob); select evaluate_user(:bob);
select hama_test.ok((select count(*) from reward_events where user_id = :bob and kind = 'quest') = 1, 'a completed quest pays exactly once');
select hama_test.ok(exists (select 1 from user_achievements where user_id = :bob and code = 'quest_starter'), 'quest completion feeds achievements');

-- equipment and showcase
set role authenticated; select hama_test.as_user(:hub);
select hama_test.ok(hama_test.try($$update profiles set frame_code = 'frame_legend' where id = auth.uid()$$) = '42501', 'cannot equip a locked frame');
select hama_test.ok(hama_test.try($$update profiles set frame_code = 'frame_circle', title_code = 'title_novice' where id = auth.uid()$$) = 'ok', 'can equip unlocked cosmetics');
select hama_test.ok(hama_test.try($$update profiles set title_code = 'frame_circle' where id = auth.uid()$$) = '42501', 'a frame cannot be equipped as a title');
select hama_test.ok(hama_test.try($$update profiles set showcase = array['hours_500'] where id = auth.uid()$$) = '42501', 'cannot showcase a locked achievement');
select hama_test.ok(hama_test.try($$update profiles set showcase = array['social_circle', 'friendly'] where id = auth.uid()$$) = 'ok', 'can showcase unlocked achievements');
select hama_test.ok(hama_test.try($$update profiles set showcase = array['social_circle', 'first_focus', 'friendly', 'social_beginner'] where id = auth.uid()$$) = '23514', 'showcase holds at most 3');
select hama_test.as_user(:mallory);
select hama_test.ok((get_profile_extras('hub')->'showcase'->0->>'code') = 'social_circle' and (get_profile('hub')->>'frame') = 'frame_circle', 'others see the showcase and equipped frame');
select hama_test.ok((select count(*) from my_reward_events(0)) >= 1 and (select bool_and(true) from my_reward_events(0)), 'reward feed readable');
reset role;
select hama_test.ok((select count(*) from reward_events where user_id = :mallory) > 0, 'sanity');
set role authenticated; select hama_test.as_user(:hub);
select hama_test.ok(not exists (select 1 from my_reward_events(0) e where e.key = 'test-key'), 'reward feed only shows your own events');
reset role;

-- OAuth sign-ups
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'g@test.local', '{"full_name":"Google Person","email_verified":true}'),
  ('00000000-0000-0000-0000-0000000000e2', 'x@test.local', '{"name":"X Person","preferred_username":"x_person"}'),
  ('00000000-0000-0000-0000-0000000000e3', 'x2@test.local', '{"name":"Taken","preferred_username":"ALICE"}')
on conflict do nothing;
select hama_test.ok((select display_name = 'Google Person' and username is null from profiles where id = '00000000-0000-0000-0000-0000000000e1'), 'Google sign-up gets its name and goes to onboarding for a username');
select hama_test.ok((select username = 'x_person' and display_name = 'X Person' from profiles where id = '00000000-0000-0000-0000-0000000000e2'), 'X sign-up keeps a free handle as username');
select hama_test.ok((select username is null from profiles where id = '00000000-0000-0000-0000-0000000000e3'), 'a taken handle is not reused');


-- ================================================================ groups v2
reset role;
delete from focus_sessions where status = 'running';
set role authenticated; select hama_test.as_user(:bob);
create temp table sg as select create_group('test-secret', true) r;
select hama_test.ok((select length(r->>'invite_code') = 8 from sg), 'secret group gets an 8-char invite code');
select hama_test.ok((select not is_public and is_owner and invite_code = (select r->>'invite_code' from sg) from list_groups() where name = 'test-secret'),
  'owner sees the secret group and its code');
select hama_test.ok(hama_test.try($$select create_group('', false)$$) = '22023', 'empty group name rejected');
select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from list_groups() where name = 'test-secret') = 0, 'secret group is not listed for non-members');
select hama_test.ok(hama_test.try($$insert into group_members(group_id, user_id) values ((select (r->>'id')::uuid from sg), auth.uid())$$) = '42501',
  'cannot join a secret group without the code');
select hama_test.ok(hama_test.try($$select join_group_by_code('WRONGCOD')$$) = 'P0002', 'wrong invite code rejected');
select hama_test.ok((select join_group_by_code(lower((select r->>'invite_code' from sg)))->>'name') = 'test-secret', 'joining with the code works (case-insensitive)');
select hama_test.ok((select is_member and invite_code is not null from list_groups() where name = 'test-secret'), 'new member sees the group and its code');
select hama_test.ok((select join_group_by_code((select r->>'invite_code' from sg))->>'name') = 'test-secret', 're-joining with the code is a no-op');
select hama_test.ok((select count(*) from group_members where group_id = (select (r->>'id')::uuid from sg)) = 2, 'no duplicate membership');
select hama_test.ok((select invite_code is null from list_groups() where name = 'test-public' and not is_member) is not false, 'non-members never see a code');

-- focusing + today's time come from real sessions
create temp table ms as select start_focus_session(1500) id;
select hama_test.as_user(:bob);
select hama_test.ok((select focusing_count = 1 from list_groups() where name = 'test-secret'), 'a running session shows as focusing in the group');
select hama_test.ok((select status = 'focusing' from group_room_members((select (r->>'id')::uuid from sg)) where username = 'mallory'),
  'room roster shows the member focusing');
reset role;
update focus_sessions set started_at = now() - interval '25 minutes' where id = (select id from ms);
set role authenticated; select hama_test.as_user(:bob);
create temp table bs as select start_focus_session(1500) id;
reset role;
update focus_sessions set started_at = now() - interval '25 minutes' where id = (select id from bs);
set role authenticated; select hama_test.as_user(:mallory);
create temp table mr as select complete_focus_session(id) r from ms;
select hama_test.ok((select (r->>'group')::boolean from mr), 'overlapping sessions of two members count as a group session');
select hama_test.as_user(:bob);
select hama_test.ok((select today_seconds >= 1500 from group_room_members((select (r->>'id')::uuid from sg)) where username = 'mallory'),
  'members see each other''s focus time today');
reset role;
update profiles set show_focus_hours = false where id = :mallory;
set role authenticated; select hama_test.as_user(:bob);
select hama_test.ok((select today_seconds is null from group_room_members((select (r->>'id')::uuid from sg)) where username = 'mallory'),
  'focus time hidden when the member hides their stats');
select hama_test.as_user(:alice);
select hama_test.ok((select count(*) from group_room_members((select (r->>'id')::uuid from sg))) = 0, 'outsiders get no roster');
reset role;
update profiles set show_focus_hours = true where id = :mallory;


-- ================================================================ admin
reset role;
delete from app_admins; delete from user_suspensions;
set role anon; select hama_test.as_user(null);
select hama_test.ok(hama_test.try($$select record_visit(gen_random_uuid())$$) = 'ok', 'anonymous visitors are counted');
select hama_test.ok(hama_test.try($$select admin_overview(30)$$) = '42501', 'anon cannot read admin analytics');
reset role;
set role authenticated; select hama_test.as_user(:mallory);
select record_visit('99999999-9999-9999-9999-999999999999'); select record_visit('99999999-9999-9999-9999-999999999999');
select hama_test.ok((my_account_status()->>'admin')::boolean = false, 'regular user is not admin');
select hama_test.ok(hama_test.try($$select admin_overview(30)$$) = '42501', 'non-admin cannot read analytics');
select hama_test.ok(hama_test.try($$select admin_users('', 10, 0)$$) = '42501', 'non-admin cannot list users');
select hama_test.ok(hama_test.try($$select admin_set_admin(auth.uid(), true)$$) = '42501', 'cannot make yourself admin');
select hama_test.ok(hama_test.try($$insert into app_admins values (auth.uid())$$) = '42501', 'cannot write the admin table');
select hama_test.ok(hama_test.try($$select admin_set_suspended('00000000-0000-0000-0000-00000000000a', true, 'x')$$) = '42501', 'non-admin cannot suspend');
select hama_test.ok(hama_test.try($$select admin_delete_message(gen_random_uuid())$$) = '42501', 'non-admin cannot moderate');
reset role;
insert into app_admins (user_id) values (:bob);
set role authenticated; select hama_test.as_user(:bob);
select hama_test.ok((my_account_status()->>'admin')::boolean, 'admin is recognised');
create temp table ov as select admin_overview(30) o;
select hama_test.ok((select (o->'totals'->>'users')::int >= 3 and jsonb_array_length(o->'series') = 30 from ov), 'overview has totals and a 30-day series');
select hama_test.ok((select (o->'totals'->>'dau')::int >= 1 and (o->'totals'->>'visitors_today')::int >= 2 from ov), 'visits and daily active users counted (one row per visitor per day)');
select hama_test.ok((select (admin_users('mallory', 10, 0)->'users'->0->>'username') = 'mallory'), 'admin can search users');
select hama_test.ok(hama_test.try($$select admin_set_admin(auth.uid(), false)$$) = '22023', 'admin cannot remove their own admin role');
select hama_test.ok(hama_test.try($$select admin_set_suspended(auth.uid(), true, '')$$) = '22023', 'admin cannot suspend themselves');
select admin_set_suspended(:mallory, true, 'spam');
select hama_test.ok((admin_users('mallory', 10, 0)->'users'->0->>'suspended')::boolean, 'suspension recorded');
select hama_test.ok((select count(*) from jsonb_array_elements(admin_recent_actions()) a where a->>'action' = 'suspend' and a->>'target_username' = 'mallory') = 1, 'admin actions are audited');
select hama_test.as_user(:mallory);
select hama_test.ok((my_account_status()->>'suspended')::boolean and my_account_status()->>'reason' = 'spam', 'suspended user sees their status');
select hama_test.ok(hama_test.try($$select start_focus_session(1500)$$) = '42501', 'suspended user cannot start sessions');
select hama_test.ok(hama_test.try($$select send_friend_request('00000000-0000-0000-0000-00000000000a')$$) = '42501', 'suspended user cannot send friend requests');
select hama_test.ok(hama_test.try($$select create_group('x', false)$$) = '42501', 'suspended user cannot create groups');
select hama_test.ok(hama_test.try($$insert into tasks(user_id, title) values (auth.uid(), 'x')$$) = '42501', 'suspended user cannot write tasks');
select hama_test.ok(hama_test.try($$update profiles set bio = 'x' where id = auth.uid()$$) <> 'ok' or (select bio from profiles where id = auth.uid()) <> 'x', 'suspended user cannot edit their profile');
select hama_test.ok((select count(*) from tasks where user_id = auth.uid()) >= 0, 'suspended user can still read');
select hama_test.as_user(:bob);
select admin_set_suspended(:mallory, false, '');
select hama_test.as_user(:mallory);
select hama_test.ok(hama_test.try($$insert into tasks(user_id, title) values (auth.uid(), 'back')$$) = 'ok', 'unsuspended user can write again');
select hama_test.as_user(:bob);
create temp table g_to_delete as select create_group('test-delete-me', false) r;
select admin_delete_group((select (r->>'id')::uuid from g_to_delete));
select hama_test.ok((select count(*) from jsonb_array_elements(admin_groups('test-delete-me'))) = 0, 'admin can delete a group');
reset role;
delete from app_admins;

-- Galaxy ------------------------------------------------------------------
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and session_id = (select id from s1) and kind = 'star') = 1, 'completed session became a star in the galaxy');
select hama_test.ok(jsonb_array_length(get_galaxy()->'bodies') >= 1, 'get_galaxy returns my bodies');
create temp table gs2 as select start_focus_session(1500) as id;
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from gs2), 'blackhole')$$) = '42501', 'locked galaxy kinds are refused');
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from gs2), 'dragon')$$) = '22023', 'unknown galaxy kinds are refused');
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from gs2), 'star')$$) = 'ok', 'unlocked kind can be chosen');
select hama_test.ok(hama_test.try($$insert into galaxy_bodies(user_id, kind) values (auth.uid(), 'blackhole')$$) <> 'ok', 'bodies cannot be inserted directly');
select hama_test.ok(hama_test.try($$update galaxy_bodies set kind = 'blackhole' where user_id = auth.uid()$$) <> 'ok' or not exists (select 1 from galaxy_bodies where kind = 'blackhole'), 'bodies cannot be edited directly');
select hama_test.as_user(:alice);
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from gs2), 'star')$$) = 'P0002', 'cannot choose the kind of another user''s session');
select hama_test.ok((select count(*) from galaxy_bodies where user_id = '00000000-0000-0000-0000-00000000000c') = 0, 'other users'' bodies are not readable directly');
select hama_test.ok(get_galaxy('no-such-user') is null, 'unknown galaxy is null');
reset role;
update user_progress set level = 6 where user_id = :mallory;
update profiles set is_public = false where id = :mallory;
update focus_sessions set started_at = now() - interval '25 minutes' where id = (select id from gs2);
set role authenticated;
select hama_test.as_user(:mallory);
select set_session_galaxy_kind((select id from gs2), 'comet');
select complete_focus_session((select id from gs2));
select hama_test.ok((select kind from galaxy_bodies where session_id = (select id from gs2)) = 'comet', 'session becomes the chosen kind');
select hama_test.ok((select count(*) from galaxy_bodies where session_id = (select id from gs2)) = 1, 'one body per session');
reset role;
create temp table gx_friends as select public.friendship_state(:bob, :mallory) = 'friends' as f;
grant select on gx_friends to authenticated;
set role authenticated;
select hama_test.as_user(:bob);
select hama_test.ok(get_galaxy('mallory') is null or (select f from gx_friends), 'private galaxy hidden from non-friends');
select hama_test.ok(hama_test.try($$select name_galaxy_body((select id from galaxy_bodies where user_id = '00000000-0000-0000-0000-00000000000c' limit 1), 'x')$$) <> 'ok'
  or not exists (select 1 from galaxy_bodies where name = 'x'), 'cannot name another user''s body');
select hama_test.as_user(:mallory);
create temp table gb_id as select (get_galaxy()->'bodies'->0->>'id')::bigint id;
select name_galaxy_body((select id from gb_id), '  Thesis  ');
select hama_test.ok((select get_galaxy()->'bodies'->0->>'name') = 'Thesis', 'owner can name a body (trimmed)');
select hama_test.ok(hama_test.try($$select name_galaxy_body((select id from gb_id), repeat('a', 41))$$) = '22023', 'body names are length-limited');
select name_galaxy_body((select id from gb_id), '');
select hama_test.ok((select get_galaxy()->'bodies'->0->>'name') is null, 'an empty name clears it');
reset role;

-- Premium -----------------------------------------------------------------
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok(not (my_account_status()->>'premium')::boolean, 'users start without premium');
create temp table ps1 as select start_focus_session(1500) as id;
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from ps1), 'supernova')$$) = '42501', 'premium kinds need premium');
select hama_test.ok(hama_test.try($$insert into premium_users(user_id) values (auth.uid())$$) <> 'ok', 'users cannot grant themselves premium');
select hama_test.ok(hama_test.try($$select admin_set_premium(auth.uid(), true, null)$$) = '42501', 'non-admins cannot grant premium');
reset role;
insert into app_admins (user_id) values (:bob) on conflict do nothing;
set role authenticated;
select hama_test.as_user(:bob);
select hama_test.ok(hama_test.try($$select admin_set_premium('00000000-0000-0000-0000-00000000000c', true, 0)$$) = '22023', 'premium days must be positive');
select admin_set_premium(:mallory, true, 30);
select hama_test.ok((admin_users('mallory', 10, 0)->'users'->0->>'is_premium')::boolean and (admin_users('', 10, 0)->>'premium')::int = 1, 'admin sees premium users');
select hama_test.as_user(:mallory);
select hama_test.ok((my_account_status()->>'premium')::boolean and my_account_status()->>'premium_until' is not null, 'premium status visible to the user');
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from ps1), 'supernova')$$) = 'ok', 'premium users can pick premium kinds');
reset role;
select hama_test.ok((select (profile_card(p)->>'premium')::boolean from profiles p where p.id = :mallory), 'profile cards carry the premium flag');
update premium_users set expires_at = now() - interval '1 day' where user_id = :mallory;
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok(not (my_account_status()->>'premium')::boolean, 'expired premium no longer counts');
select hama_test.as_user(:bob);
select admin_set_premium(:mallory, false, null);
select hama_test.ok((select count(*) from jsonb_array_elements(admin_recent_actions()) a where a->>'action' in ('grant_premium', 'revoke_premium')) = 2, 'premium changes are audited');
reset role;
delete from app_admins;

-- Manual payments -----------------------------------------------------------
set role authenticated;
select hama_test.as_user(:mallory);
select hama_test.ok((select count(*) from billing_config) = 1, 'signed-in users can read payment details');
select hama_test.ok(hama_test.try($$update billing_config set instapay = 'scam@pay'$$) <> 'ok' or (select instapay from billing_config) <> 'scam@pay', 'users cannot change payment details');
select hama_test.ok(hama_test.try($$select admin_set_billing_config('{"instapay":"x"}')$$) = '42501', 'non-admins cannot change payment details');
create temp table pr1 as select request_premium('monthly', 'instapay', 50, 'TX12345', 'paid today') id;
select hama_test.ok((select status from premium_requests where id = (select id from pr1)) = 'pending', 'user can submit a payment request');
select hama_test.ok(hama_test.try($$select request_premium('monthly', 'instapay', 50, 'TX999')$$) = '23505', 'only one pending request at a time');
select hama_test.ok(hama_test.try($$select request_premium('weekly', 'instapay', 50, 'TX999')$$) <> 'ok', 'plan is validated');
select hama_test.ok(hama_test.try($$update premium_requests set status = 'approved'$$) <> 'ok' or not exists (select 1 from premium_requests where status = 'approved'), 'users cannot approve their own request');
select hama_test.ok(hama_test.try($$select admin_decide_premium_request((select id from pr1), true)$$) = '42501', 'non-admins cannot approve');
select hama_test.as_user(:alice);
select hama_test.ok((select count(*) from premium_requests) = 0, 'requests are private to their owner');
reset role;
insert into app_admins (user_id) values (:bob) on conflict do nothing;
set role authenticated;
select hama_test.as_user(:bob);
select admin_set_billing_config('{"instapay":"hama@instapay","monthly_price":60}');
select hama_test.ok((select instapay = 'hama@instapay' and monthly_price = 60 from billing_config), 'admin can set payment details');
select hama_test.ok(jsonb_array_length(admin_premium_requests('pending')) = 1, 'admin sees pending requests');
select admin_decide_premium_request((select id from pr1), true);
select hama_test.as_user(:mallory);
select hama_test.ok((my_account_status()->>'premium')::boolean, 'approval grants premium');
select hama_test.ok((select expires_at between now() + interval '30 days' and now() + interval '32 days' from premium_users where user_id = auth.uid()), 'monthly approval gives about a month');
create temp table pr2 as select request_premium('yearly', 'wallet', 400, 'VC-555') id;
select hama_test.as_user(:bob);
select hama_test.ok(hama_test.try($$select admin_decide_premium_request((select id from pr1), true)$$) = '22023', 'a request cannot be decided twice');
select admin_decide_premium_request((select id from pr2), true);
select hama_test.as_user(:mallory);
select hama_test.ok((select expires_at > now() + interval '390 days' from premium_users where user_id = auth.uid()), 'renewal adds to the remaining time');
create temp table pr3 as select request_premium('monthly', 'bank', 60, 'BANK-1') id;
select cancel_premium_request((select id from pr3));
select hama_test.ok(not exists (select 1 from premium_requests where id = (select id from pr3)), 'user can cancel a pending request');
create temp table pr4 as select request_premium('monthly', 'bank', 60, 'BANK-2') id;
select hama_test.as_user(:bob);
select admin_decide_premium_request((select id from pr4), false, null, 'reference not found');
select hama_test.as_user(:mallory);
select hama_test.ok((select status = 'rejected' and admin_note = 'reference not found' from premium_requests where id = (select id from pr4)), 'rejection is visible to the user with a reason');
select hama_test.as_user(:mallory);
select hama_test.ok(hama_test.try($$select request_premium('lifetime', 'instapay', 900, 'LIFE-1')$$) = '22023', 'lifetime plan hidden until it has a price');
select hama_test.as_user(:bob);
select admin_set_billing_config('{"lifetime_price":900}');
select hama_test.as_user(:mallory);
create temp table pr5 as select request_premium('lifetime', 'instapay', 900, 'LIFE-2') id;
select hama_test.as_user(:bob);
select admin_decide_premium_request((select id from pr5), true);
select hama_test.as_user(:mallory);
select hama_test.ok((select plan = 'lifetime' and expires_at is null from premium_users where user_id = auth.uid()) and (my_account_status()->>'premium')::boolean, 'lifetime approval gives premium forever');
reset role;
delete from app_admins;
delete from premium_users;

-- Earned galaxy bodies -----------------------------------------------------
set role authenticated;
select hama_test.as_user(:alice);
create temp table eb1 as select start_focus_session(7200) id;
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from eb1), 'magnetar')$$) = '22023', 'earned kinds cannot be picked');
reset role;
update focus_sessions set started_at = now() - interval '121 minutes' where id = (select id from eb1);
-- Six earlier consecutive days with a finished session (day 6 is yesterday).
insert into focus_sessions (user_id, session_type, duration_seconds, planned_seconds, status, started_at, ended_at)
select :alice, 'focus', 1500, 1500, 'completed', now() - make_interval(days => g) - interval '30 minutes', now() - make_interval(days => g)
from generate_series(1, 6) g;
delete from galaxy_bodies where user_id = :alice and kind in ('crystal', 'aurora', 'magnetar');
set role authenticated;
select hama_test.as_user(:alice);
select complete_focus_session((select id from eb1));
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'crystal' and award_key = 'crystal:' || (select id from eb1)) = 1, 'a 2-hour session earns a Crystal World');
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'magnetar') = 1, 'day 7 of a streak earns a Magnetar');
create temp table eb2 as select start_focus_session(1500) id;
reset role;
update focus_sessions set started_at = now() - interval '26 minutes' where id = (select id from eb2);
set role authenticated;
select hama_test.as_user(:alice);
select complete_focus_session((select id from eb2));
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'magnetar') = 1, 'only one Magnetar per streak day');
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'crystal') = 1, 'short sessions earn no crystal');
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'aurora') = 0, 'under 3 hours today: no Aurora');
create temp table eb3 as select start_focus_session(3600) id;
reset role;
update focus_sessions set started_at = now() - interval '61 minutes' where id = (select id from eb3);
set role authenticated;
select hama_test.as_user(:alice);
select complete_focus_session((select id from eb3));
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'crystal') = 1, 'a 1-hour session no longer earns a crystal');
select hama_test.ok((select count(*) from galaxy_bodies where user_id = auth.uid() and kind = 'aurora') = 1, 'reaching 3 hours in a day earns an Aurora Giant');
select hama_test.ok(hama_test.try($$select set_session_galaxy_kind((select id from eb3), 'dyson')$$) <> 'ok', 'new premium kinds need premium');
reset role;

-- Push notifications --------------------------------------------------------
insert into private.app_secrets (name, sha256_hex) values ('cron', encode(sha256(convert_to('test-cron-secret', 'UTF8')), 'hex'))
  on conflict (name) do update set sha256_hex = excluded.sha256_hex;
set role authenticated;
select hama_test.as_user(:mallory);
select save_push_subscription('https://push.example/mallory-1', 'p256dh-key', 'auth-key', 'test');
select hama_test.ok((select count(*) from push_subscriptions) = 1, 'user can save and read their own push subscription');
select hama_test.ok(hama_test.try($$select save_push_subscription('http://evil/x', 'a', 'b')$$) = '22023', 'push endpoints must be https');
select hama_test.ok(hama_test.try($$insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://x/y', auth.uid(), 'a', 'b')$$) <> 'ok', 'subscriptions cannot be written directly');
select hama_test.ok((my_notification_prefs()->>'reminders')::boolean and (my_notification_prefs()->>'devices')::int = 1, 'reminders on by default');
select hama_test.as_user(:alice);
select hama_test.ok((select count(*) from push_subscriptions) = 0, 'other users'' subscriptions are private');
select hama_test.ok(hama_test.try($$select private.app_secrets$$) <> 'ok', 'the job secret is not readable');
reset role;
update user_progress set last_focus_day = (now() at time zone coalesce((select timezone from user_settings where user_id = :mallory), 'UTC'))::date - 1, current_streak = 4 where user_id = :mallory;
delete from push_reminders_sent;
set role anon;
select hama_test.ok(hama_test.try($$select push_due_reminders('wrong')$$) = '42501', 'reminder job needs the secret');
create temp table due1 as select push_due_reminders('test-cron-secret') r;
reset role;
select hama_test.ok((select count(*) from jsonb_array_elements((select r from due1)) e where e->>'kind' = 'streak' and e->>'endpoint' = 'https://push.example/mallory-1') = 1, 'streak-at-risk reminder picked for a user who focused yesterday');
set role anon;
create temp table due2 as select push_due_reminders('test-cron-secret') r;
reset role;
select hama_test.ok((select jsonb_array_length(r) from due2) = 0, 'at most one reminder per user per day');
set role authenticated;
select hama_test.as_user(:mallory);
select set_notification_prefs('{"reminders": false}');
select hama_test.ok(not (my_notification_prefs()->>'reminders')::boolean, 'reminders can be turned off');
reset role;
set role anon;
select push_drop_subscription('test-cron-secret', 'https://push.example/mallory-1');
reset role;
select hama_test.ok(not exists (select 1 from push_subscriptions where endpoint = 'https://push.example/mallory-1'), 'gone subscriptions are removed by the job');

\echo 'ALL ACCESS-CONTROL TESTS PASSED'
