// Premium insights: pure calculations over the user's completed focus sessions
// (local time). Kept free of React/Supabase so they can be unit-tested.

export interface InsightSession { startedAt: string; seconds: number; task: string | null }
export type Range = "month" | "year";

const DAY = 86_400_000;
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function rangeStart(range: Range, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (range === "month" ? 29 : 364));
  return start;
}

export function inRange(sessions: InsightSession[], range: Range, now = new Date()) {
  const from = rangeStart(range, now).getTime();
  return sessions.filter(s => new Date(s.startedAt).getTime() >= from && new Date(s.startedAt).getTime() <= now.getTime());
}

export function summary(sessions: InsightSession[]) {
  const seconds = sessions.reduce((a, s) => a + s.seconds, 0);
  const byDay = new Map<string, number>();
  for (const s of sessions) { const k = localDay(new Date(s.startedAt)); byDay.set(k, (byDay.get(k) || 0) + s.seconds); }
  let bestDay: { day: string; seconds: number } | null = null;
  for (const [day, v] of byDay) if (!bestDay || v > bestDay.seconds) bestDay = { day, seconds: v };
  return { seconds, sessions: sessions.length, average: sessions.length ? Math.round(seconds / sessions.length) : 0, activeDays: byDay.size, bestDay };
}

/** 7 × 24 grid of focus minutes: rows are weekdays (0 = Sunday), columns hours. */
export function hourHeatmap(sessions: InsightSession[]) {
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const s of sessions) {
    // Spread the session across the hours it actually covered.
    let t = new Date(s.startedAt).getTime(), left = s.seconds;
    while (left > 0) {
      const d = new Date(t), toNextHour = 3600 - (d.getMinutes() * 60 + d.getSeconds());
      const chunk = Math.min(left, toNextHour);
      grid[d.getDay()][d.getHours()] += chunk / 60;
      t += chunk * 1000; left -= chunk;
    }
  }
  return grid.map(row => row.map(v => Math.round(v)));
}

export function bestHour(grid: number[][]) {
  const byHour = Array(24).fill(0) as number[];
  grid.forEach(row => row.forEach((v, h) => { byHour[h] += v; }));
  const max = Math.max(...byHour);
  return max > 0 ? byHour.indexOf(max) : null;
}

/** Daily totals (minutes) for every day of the range, oldest first. */
export function dailySeries(sessions: InsightSession[], range: Range, now = new Date()) {
  const start = rangeStart(range, now), days = range === "month" ? 30 : 365;
  const map = new Map<string, number>();
  for (const s of sessions) { const k = localDay(new Date(s.startedAt)); map.set(k, (map.get(k) || 0) + s.seconds / 60); }
  return Array.from({ length: days }, (_, i) => { const d = new Date(start.getTime() + i * DAY + 12 * 3600_000); const k = localDay(d); return { day: k, date: d, minutes: Math.round(map.get(k) || 0) }; });
}

/** Monthly totals (hours) for the last 12 months, oldest first. */
export function monthlySeries(sessions: InsightSession[], now = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const m = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    const secs = sessions.filter(s => { const t = new Date(s.startedAt); return t >= m && t < next; }).reduce((a, s) => a + s.seconds, 0);
    return { month: m, hours: Math.round(secs / 360) / 10 };
  });
}

export function topTasks(sessions: InsightSession[], limit = 8) {
  const map = new Map<string, { seconds: number; sessions: number }>();
  for (const s of sessions) {
    const key = s.task || "";
    const v = map.get(key) || { seconds: 0, sessions: 0 };
    v.seconds += s.seconds; v.sessions += 1; map.set(key, v);
  }
  const total = sessions.reduce((a, s) => a + s.seconds, 0) || 1;
  return [...map.entries()].map(([task, v]) => ({ task: task || null, ...v, share: v.seconds / total }))
    .sort((a, b) => b.seconds - a.seconds).slice(0, limit);
}

const csvCell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s; };
export function toCsv(sessions: InsightSession[]) {
  const rows = [["started_at", "date", "minutes", "task"], ...sessions.map(s => [s.startedAt, localDay(new Date(s.startedAt)), Math.round(s.seconds / 6) / 10, s.task || ""])];
  return rows.map(r => r.map(csvCell).join(",")).join("\n");
}
