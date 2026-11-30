# Hama | هَمّة

A bilingual Arabic/English productivity platform for focus sessions, task management, goals, analytics, and daily review.

## Features

- Arabic-first RTL and complete English LTR experience
- Dark, light, and system-ready theme architecture
- Timestamp-based Pomodoro timer with refresh recovery
- Focus mode, task CRUD, local persistence, analytics, settings
- Supabase authentication-ready client
- Row Level Security PostgreSQL schema
- Responsive desktop, tablet, and mobile layouts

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
4. Run every file in `supabase/migrations/` in filename order. Migrations are additive and idempotent, so they are safe on an already-migrated project and safe to re-run. Do not re-run `schema.sql` on an existing project (its policies are not re-runnable and would re-open the old permissive policies).
5. In Authentication → URL Configuration, add the site origin (e.g. the Vercel URL and `http://localhost:3000`) to the allowed redirect URLs so email verification and password-reset links work.

## Verification

```bash
npm test
npm run lint
npm run build
npm run test:db   # needs Docker: applies schema + migrations (twice) to a throwaway Postgres and runs RLS/RPC access-control tests
```
