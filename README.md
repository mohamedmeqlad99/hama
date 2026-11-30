# Hama | هَمّة

A bilingual Arabic/English productivity platform for focus sessions, task management, goals, analytics, and daily review.

## Features

- Arabic-first RTL and complete English LTR experience, dark and light themes
- Immersive Focus Mode ("The Ascent"): a star climbs the night sky as the timer runs; paused/completed states, generated ambient sound (rain, wind, campfire), environments unlocked by level, session summary with XP, level-up, streak and rewards
- Server-validated focus sessions, XP, levels, streaks and achievements (no client-side scoring)
- Profiles at `/profile/<username>` with stats, activity heatmap, achievements, world and groups; avatar upload with crop (Supabase Storage)
- Friend requests (actions only on profile pages), Friends page with who's online/focusing
- Leaderboards (daily, weekly, monthly, all-time, XP, streak; everyone or friends) with privacy controls, and a Discover page
- Study groups with member-only realtime chat and presence
- Keyboard shortcuts: Space start/pause, F Focus Mode, N new task, M sound, Esc exit

## Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Supabase setup

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and add project credentials.
3. New project only: run `supabase/schema.sql`, then optionally `supabase/public_profiles_patch.sql`, in the Supabase SQL editor.
4. Existing project: paste **`supabase/setup_all.sql`** into the SQL editor and run it. It contains every migration in one transaction, is safe to re-run, reloads the API schema cache, and ends with a check that every function is installed (regenerate it with `bash supabase/build_setup_all.sh` after adding a migration). Equivalent: run every file in `supabase/migrations/` in filename order (currently `20261130120000_harden_social_and_progress.sql`, then `20261201120000_profiles_friends_leaderboards.sql`, which also creates the public `avatars` Storage bucket and its per-user folder policies). Migrations are additive and idempotent, so they are safe on an already-migrated project and safe to re-run. Do not re-run `schema.sql` on an existing project (its policies are not re-runnable and would re-open the old permissive policies).
   Leaderboards and streaks only count sessions created through `start_focus_session`; sessions recorded by older app versions still count toward each user's own totals but not rankings.
5. In Authentication → URL Configuration, add the site origin (e.g. the Vercel URL and `http://localhost:3000`) to the allowed redirect URLs so email verification and password-reset links work.

## Verification

```bash
npm test
npm run lint
npm run build
npm run test:db   # needs Docker: applies schema + migrations (twice) to a throwaway Postgres and runs RLS/RPC access-control tests
```
