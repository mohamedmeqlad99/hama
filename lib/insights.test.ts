import { describe, expect, it } from "vitest";
import { bestHour, dailySeries, hourHeatmap, inRange, monthlySeries, summary, toCsv, topTasks } from "./insights";

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const now = new Date(2026, 11, 3, 18);
const sessions = [
  { startedAt: at(2026, 12, 3, 9), seconds: 1500, task: "Thesis" },
  { startedAt: at(2026, 12, 3, 9, 40), seconds: 1800, task: "Thesis" },
  { startedAt: at(2026, 12, 1, 20), seconds: 3000, task: null },
  { startedAt: at(2026, 6, 1, 8), seconds: 600, task: "Old" },
];

describe("insights", () => {
  it("filters by range", () => {
    expect(inRange(sessions, "month", now)).toHaveLength(3);
    expect(inRange(sessions, "year", now)).toHaveLength(4);
  });
  it("summarises", () => {
    const s = summary(inRange(sessions, "month", now));
    expect(s).toMatchObject({ seconds: 6300, sessions: 3, average: 2100, activeDays: 2 });
    expect(s.bestDay?.seconds).toBe(3300);
  });
  it("spreads sessions across the hours they cover", () => {
    const grid = hourHeatmap([{ startedAt: at(2026, 12, 3, 9, 40), seconds: 1800, task: null }]);
    const thu = new Date(2026, 11, 3).getDay();
    expect(grid[thu][9]).toBe(20);
    expect(grid[thu][10]).toBe(10);
    expect(bestHour(grid)).toBe(9);
    expect(bestHour(hourHeatmap([]))).toBeNull();
  });
  it("builds series", () => {
    const daily = dailySeries(sessions, "month", now);
    expect(daily).toHaveLength(30);
    expect(daily[daily.length - 1].minutes).toBe(55);
    const months = monthlySeries(sessions, now);
    expect(months).toHaveLength(12);
    expect(months[11].hours).toBe(1.8);
  });
  it("ranks tasks", () => {
    const t = topTasks(inRange(sessions, "month", now));
    expect(t[0]).toMatchObject({ task: "Thesis", sessions: 2, seconds: 3300 });
    expect(t[1].task).toBeNull();
  });
  it("exports safe CSV", () => {
    const csv = toCsv([{ startedAt: at(2026, 12, 3, 9), seconds: 1500, task: '=cmd,"x"' }]);
    expect(csv.split("\n")[0]).toBe("started_at,date,minutes,task");
    expect(csv).toContain(`"'=cmd,""x"""`);
  });
});
