-- Test fixtures: alice, bob (owns a private group), mallory (attacker).
insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','alice@test.local','{"username":"alice"}'),
 ('00000000-0000-0000-0000-00000000000b','bob@test.local','{"username":"bob"}'),
 ('00000000-0000-0000-0000-00000000000c','mallory@test.local','{"username":"mallory"}')
on conflict do nothing;
