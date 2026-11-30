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
3. Run `supabase/schema.sql` in the Supabase SQL editor.

## Verification

```bash
npm test
npm run lint
npm run build
```
