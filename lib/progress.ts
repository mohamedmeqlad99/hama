// Progression rules. These mirror the SQL in supabase/migrations
// (xp_for_level, level_for_xp, focus XP) so local mode and the server agree.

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

/** Total XP needed to reach a level: 50·(L−1)·(L+2). Each level costs 100 XP more (200, 300, 400…). Mirrors public.xp_for_level. */
export const xpForLevel = (level: number) => 50 * (Math.max(1, level) - 1) * (Math.max(1, level) + 2);

export function levelForXp(xp: number) {
  const safe = Math.max(0, Math.floor(xp));
  let level = Math.max(1, Math.floor((-1 + Math.sqrt(9 + 0.08 * safe)) / 2));
  while (xpForLevel(level + 1) <= safe) level++;
  while (level > 1 && xpForLevel(level) > safe) level--;
  return level;
}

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

/** Where a total XP value sits inside its level. */
export function levelProgress(xp: number) {
  const safe = Math.max(0, Math.floor(xp));
  const level = levelForXp(safe);
  const floor = xpForLevel(level), needed = xpForLevel(level + 1) - floor;
  return { level, into: safe - floor, needed, pct: (safe - floor) / needed };
}

/** "1h 25m" / "١ س ٢٥ د" style durations. */
export function formatDuration(seconds: number, lang: "ar" | "en") {
  const total = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(total / 60), m = total % 60;
  const n = (v: number) => v.toLocaleString(lang === "ar" ? "ar-EG" : "en-US");
  if (lang === "ar") return h ? `${n(h)} س ${m ? `${n(m)} د` : ""}`.trim() : `${n(m)} د`;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

/** Focus Mode environments unlocked by level (cosmetic rewards). */
export const ENVIRONMENTS = [
  { id: "night", level: 1 }, { id: "aurora", level: 3 }, { id: "dusk", level: 5 }, { id: "nebula", level: 8 },
] as const;
export type EnvironmentId = (typeof ENVIRONMENTS)[number]["id"];
export const unlockedEnvironments = (level: number) => ENVIRONMENTS.filter(e => level >= e.level).map(e => e.id);
export const environmentsUnlockedBetween = (from: number, to: number) => ENVIRONMENTS.filter(e => e.level > from && e.level <= to).map(e => e.id);

/** Title shown next to the level ("productivity level"). */
export function levelTitle(level: number, lang: "ar" | "en") {
  const titles = lang === "ar" ? ["مبتدئ", "متدرّب", "مثابر", "متمكّن", "خبير", "أستاذ التركيز"] : ["Novice", "Apprentice", "Persistent", "Adept", "Expert", "Focus Master"];
  const index = level >= 20 ? 5 : level >= 12 ? 4 : level >= 8 ? 3 : level >= 5 ? 2 : level >= 3 ? 1 : 0;
  return titles[index];
}

/** ISO date (YYYY-MM-DD) of "now" in a timezone. */
export function todayIn(timezone: string | undefined, now = new Date()) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}

/** Activity heatmap: `weeks` columns of 7 days ending on `today`, oldest first. Level 0-4 by focus time. */
export function heatmapGrid(entries: { day: string; seconds: number }[], today: string, weeks = 26) {
  const byDay = new Map(entries.map(e => [e.day, Number(e.seconds)]));
  const end = new Date(`${today}T00:00:00Z`);
  // Align so the last column ends on the current weekday (Saturday-start weeks read naturally in both locales).
  const total = weeks * 7 - (6 - end.getUTCDay());
  const cells = Array.from({ length: total }, (_, i) => {
    const d = new Date(end); d.setUTCDate(end.getUTCDate() - (total - 1 - i));
    const day = d.toISOString().slice(0, 10);
    const seconds = byDay.get(day) || 0;
    const level = seconds === 0 ? 0 : seconds < 1800 ? 1 : seconds < 3600 ? 2 : seconds < 7200 ? 3 : 4;
    return { day, seconds, level };
  });
  return cells;
}
