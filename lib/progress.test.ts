import { describe, expect, it } from "vitest";
import { levelForXp, xpForLevel, localStats, minutesOnDay, stageForMinutes, streakDays, weekChart, xpForSession } from "./progress";

const at = (iso: string, minutes: number) => ({ startedAt: iso, seconds: minutes * 60 });

describe("progression rules (mirror apply_focus_rewards in SQL)", () => {
  it("uses a rising level curve (matches SQL level_for_xp)", () => {
    expect([0, 199, 200, 499, 500, 5399, 5400, -10].map(levelForXp)).toEqual([1, 1, 2, 2, 3, 9, 10, 1]);
    expect([1, 2, 3, 10].map(xpForLevel)).toEqual([0, 200, 500, 5400]);
    for (let l = 1; l <= 200; l++) { expect(levelForXp(xpForLevel(l))).toBe(l); expect(levelForXp(xpForLevel(l + 1) - 1)).toBe(l); }
  });

  it("uses the 5/20/50/100 hour journey thresholds", () => {
    expect([0, 299, 300, 1200, 2999, 3000, 6000, 99999].map(stageForMinutes)).toEqual([1, 1, 2, 3, 3, 4, 5, 5]);
  });

  it("gives no XP for sessions under 5 minutes, 1 XP per minute otherwise", () => {
    expect(xpForSession(299)).toBe(0);
    expect(xpForSession(300)).toBe(5);
    expect(xpForSession(1500)).toBe(25);
  });

  it("computes local stats with the same rules", () => {
    const stats = localStats([at("2026-11-30T10:00:00", 25), at("2026-11-30T11:00:00", 2)]);
    expect(stats).toMatchObject({ totalXp: 25, level: 1, journeyMinutes: 25, stage: 1, sessionCount: 2, focusSeconds: 27 * 60 });
  });
});

describe("history derived from real sessions", () => {
  const now = new Date("2026-11-30T20:00:00");

  it("sums minutes per calendar day", () => {
    const sessions = [at("2026-11-30T09:00:00", 25), at("2026-11-30T18:00:00", 30), at("2026-11-29T09:00:00", 50)];
    expect(minutesOnDay(sessions, now)).toBe(55);
  });

  it("counts a streak ending today or yesterday, and breaks on a gap", () => {
    expect(streakDays([], now)).toBe(0);
    expect(streakDays([at("2026-11-30T09:00:00", 25), at("2026-11-29T09:00:00", 25), at("2026-11-28T09:00:00", 25)], now)).toBe(3);
    expect(streakDays([at("2026-11-29T09:00:00", 25), at("2026-11-28T09:00:00", 25)], now)).toBe(2);
    expect(streakDays([at("2026-11-30T09:00:00", 25), at("2026-11-27T09:00:00", 25)], now)).toBe(1);
    expect(streakDays([at("2026-11-27T09:00:00", 25)], now)).toBe(0);
  });

  it("labels the week chart with the actual weekdays, ending today", () => {
    const chart = weekChart([at("2026-11-30T09:00:00", 40)], "en-US", now);
    expect(chart).toHaveLength(7);
    expect(chart[6]).toEqual({ name: "Mon", v: 40 });
    expect(chart[0].name).toBe("Tue");
  });
});
