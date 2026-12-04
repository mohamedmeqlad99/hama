// Pure task helpers: due-date buckets and ordering (local time).
import type { Task } from "./hama-data";

export type DueBucket = "overdue" | "today" | "tomorrow" | "week" | "later" | "none";
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const DAY = 86_400_000;

export function dueBucket(dueAt: string | null | undefined, now = new Date()): DueBucket {
  if (!dueAt) return "none";
  const diff = Math.round((dayStart(new Date(dueAt)) - dayStart(now)) / DAY);
  return diff < 0 ? "overdue" : diff === 0 ? "today" : diff === 1 ? "tomorrow" : diff < 7 ? "week" : "later";
}

/** A due date at the end of a day, `days` from today (0 = today). */
export function dueInDays(days: number, now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 23, 59).toISOString();
}

const BUCKET_ORDER: Record<DueBucket, number> = { overdue: 0, today: 1, tomorrow: 2, week: 3, later: 4, none: 5 };
const PRIORITY_ORDER: Record<Task["priority"], number> = { high: 0, medium: 1, low: 2 };

/** Open tasks: overdue first, then by due date bucket, priority, due time, newest. */
export function sortTasks(tasks: Task[], now = new Date()) {
  return [...tasks].sort((a, b) =>
    BUCKET_ORDER[dueBucket(a.dueAt, now)] - BUCKET_ORDER[dueBucket(b.dueAt, now)] ||
    PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
    (a.dueAt && b.dueAt ? a.dueAt.localeCompare(b.dueAt) : 0) ||
    (b.createdAt || "").localeCompare(a.createdAt || ""));
}

export const CATEGORY_COLORS = ["#a78bfa", "#38bdf8", "#34d399", "#f3c36b", "#fb7185", "#f97316"];
