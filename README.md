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
- Brand slogan «صاحب **الهمة** لا يقف حتى يتم المهمة» on the welcome, sign-in, dashboard, menu and Focus Mode (always Arabic)
- Progression engine (server-side): XP ledger that pays every reward exactly once, a rising level curve (each level costs 100 XP more), 40 achievements with rarity/category/XP (incl. 1/2/5/10/25 accepted-friend milestones and secret ones), 3 daily quests + 2 weekly challenges per period, streak/task/group bonuses, and 35 unlockable titles, frames, avatar effects, backgrounds, name effects and showcase layouts
- Achievements hub (`/achievements`), reward toasts, reward history, profile showcase
- Sign in with email, Google or X (Supabase OAuth), plus account linking in Settings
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

## Google and X sign-in

The app calls `supabase.auth.signInWithOAuth({ provider: "google" | "x" })` and returns to the site origin. No secrets live in the app; configure the providers in Supabase:

1. **Google:** Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web). Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`. Then Supabase → Authentication → Providers → Google: enable and paste the client ID and secret.
2. **X:** developer.x.com → your app → User authentication settings → OAuth 2.0 (Web App), callback `https://<project-ref>.supabase.co/auth/v1/callback`, and request the email permission. Then Supabase → Authentication → Providers → **X / Twitter (OAuth 2.0)** (provider id `x`, not the legacy `twitter`): enable and paste the client ID and secret.
3. Supabase → Authentication → URL Configuration: Site URL = your production URL; add it and `http://localhost:3000` to Redirect URLs.
4. Optional: enable **Manual linking** (Authentication → Settings) so users can link Google/X to an existing account from Settings. Accounts with the same verified email are linked automatically.

New OAuth users get a profile from the provider's name; if the provider's handle is free and valid it becomes the username, otherwise onboarding asks for one.
