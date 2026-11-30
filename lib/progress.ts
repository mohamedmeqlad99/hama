// Progression rules. These mirror public.apply_focus_rewards in
// supabase/migrations so local (offline) mode and the server agree.

export const XP_PER_LEVEL = 500;
export const MIN_REWARDED_SECONDS = 300;
/** Journey stage thresholds in focus minutes: 5h, 20h, 50h, 100h. */
export const STAGE_MINUTES = [0, 300, 1200, 3000, 6000] as const;

export interface SessionRecord { startedAt: string; seconds: number }

export interface Stats {
  totalXp: number;
  level: number;
  journeyMinutes: number;
  stage: number;
  sessionCount: number;
  focusSeconds: number;
  sessions: SessionRecord[];
}

export const levelForXp = (xp: number) => 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL);

export function stageForMinutes(minutes: number) {
  let stage = 1;
  STAGE_MINUTES.forEach((threshold, index) => { if (minutes >= threshold) stage = index + 1; });
  return stage;
}

export const xpForSession = (seconds: number) => seconds < MIN_REWARDED_SECONDS ? 0 : Math.max(1, Math.floor(seconds / 60));

/** Stats for local mode (no Supabase): the same rules applied to browser-stored sessions. */
export function localStats(sessions: SessionRecord[]): Stats {
  const totalXp = sessions.reduce((sum, s) => sum + xpForSession(s.seconds), 0);
  const journeyMinutes = sessions.reduce((sum, s) => sum + (s.seconds >= MIN_REWARDED_SECONDS ? Math.floor(s.seconds / 60) : 0), 0);
  return {
    totalXp, level: levelForXp(totalXp), journeyMinutes, stage: stageForMinutes(journeyMinutes),
    sessionCount: sessions.length, focusSeconds: sessions.reduce((sum, s) => sum + s.seconds, 0), sessions,
  };
}

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** Focus minutes on the calendar day of `day` (local time). */
export function minutesOnDay(sessions: SessionRecord[], day: Date) {
  const key = dayKey(day);
  return Math.floor(sessions.filter(s => dayKey(new Date(s.startedAt)) === key).reduce((sum, s) => sum + s.seconds, 0) / 60);
}

/** Consecutive days with at least one session, ending today (or yesterday if today is still empty). */
export function streakDays(sessions: SessionRecord[], now = new Date()) {
  const days = new Set(sessions.map(s => dayKey(new Date(s.startedAt))));
  const cursor = new Date(now);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

/** Last seven days, oldest first, labelled with the real weekday in the UI language. */
export function weekChart(sessions: SessionRecord[], locale: string, now = new Date()) {
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now);
    day.setDate(day.getDate() - (6 - index));
    return { name: day.toLocaleDateString(locale, { weekday: "short" }), v: minutesOnDay(sessions, day) };
  });
}
