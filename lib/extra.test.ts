import { describe, expect, it } from "vitest";
import { environmentsUnlockedBetween, formatDuration, levelProgress, unlockedEnvironments } from "./progress";
import { parseRoute, routePath, sameRoute } from "./routes";
import { avatarObjectPath, cropRect, validateAvatarDimensions, validateAvatarFile } from "./avatar-image";
import { ACHIEVEMENTS } from "./achievements";

describe("level progress", () => {
  it("splits XP into level and progress", () => {
    expect(levelProgress(0)).toEqual({ level: 1, into: 0, needed: 500, pct: 0 });
    expect(levelProgress(1250)).toEqual({ level: 3, into: 250, needed: 500, pct: 0.5 });
  });
  it("unlocks environments by level", () => {
    expect(unlockedEnvironments(1)).toEqual(["night"]);
    expect(unlockedEnvironments(5)).toEqual(["night", "aurora", "dusk"]);
    expect(environmentsUnlockedBetween(2, 5)).toEqual(["aurora", "dusk"]);
    expect(environmentsUnlockedBetween(5, 5)).toEqual([]);
  });
  it("formats durations in both languages", () => {
    expect(formatDuration(5400, "en")).toBe("1h 30m");
    expect(formatDuration(1500, "en")).toBe("25m");
    expect(formatDuration(3600, "en")).toBe("1h");
    expect(formatDuration(5400, "ar")).toBe("١ س ٣٠ د");
  });
});

describe("routes", () => {
  it("parses profile and view paths", () => {
    expect(parseRoute("/profile/hama_focus")).toEqual({ view: "profile", username: "hama_focus" });
    expect(parseRoute("/profile")).toEqual({ view: "profile" });
    expect(parseRoute("/leaderboard")).toEqual({ view: "leaderboard" });
    expect(parseRoute("/nope")).toEqual({ view: "home" });
    expect(parseRoute("/")).toEqual({ view: "home" });
  });
  it("round-trips", () => {
    for (const r of [{ view: "home" as const }, { view: "friends" as const }, { view: "profile" as const, username: "a_b" }]) {
      expect(parseRoute(routePath(r))).toEqual(r);
    }
    expect(sameRoute({ view: "profile", username: "Alice" }, { view: "profile", username: "alice" })).toBe(true);
  });
});

describe("avatar validation", () => {
  it("accepts only small jpeg/png/webp files", () => {
    expect(validateAvatarFile({ type: "image/png", size: 1000 })).toBeNull();
    expect(validateAvatarFile({ type: "image/gif", size: 1000 })).toBe("type");
    expect(validateAvatarFile({ type: "image/svg+xml", size: 10 })).toBe("type");
    expect(validateAvatarFile({ type: "image/jpeg", size: 6 * 1024 * 1024 })).toBe("size");
  });
  it("checks dimensions", () => {
    expect(validateAvatarDimensions(50, 400)).toBe("too_small");
    expect(validateAvatarDimensions(9000, 400)).toBe("too_large");
    expect(validateAvatarDimensions(800, 600)).toBeNull();
  });
  it("keeps the crop square and inside the image", () => {
    expect(cropRect(800, 600, 1, 0, 0)).toEqual({ x: 100, y: 0, side: 600 });
    expect(cropRect(800, 600, 2, 0, 0)).toEqual({ x: 250, y: 150, side: 300 });
    expect(cropRect(800, 600, 2, 1, -1)).toEqual({ x: 500, y: 0, side: 300 });
    expect(cropRect(800, 600, 2, 5, 5)).toEqual({ x: 500, y: 300, side: 300 });
  });
  it("stores avatars in the user's own folder (matches the SQL check)", () => {
    expect(avatarObjectPath("u1", 42)).toBe("u1/42.webp");
  });
});

describe("achievement display data", () => {
  it("covers every code seeded in the migration", () => {
    const seeded = ["first_focus", "sessions_10", "sessions_50", "sessions_100", "hours_10", "hours_50", "hours_100", "streak_3", "streak_7", "streak_30", "level_5", "level_10", "marathon"];
    expect(ACHIEVEMENTS.map(a => a.code).sort()).toEqual(seeded.sort());
  });
});

import { heatmapGrid, levelTitle, todayIn } from "./progress";
describe("profile helpers", () => {
  it("gives level titles", () => {
    expect(levelTitle(1, "en")).toBe("Novice");
    expect(levelTitle(5, "en")).toBe("Persistent");
    expect(levelTitle(25, "ar")).toBe("أستاذ التركيز");
  });
  it("computes today in a timezone", () => {
    const instant = new Date("2026-11-30T22:30:00Z");
    expect(todayIn("UTC", instant)).toBe("2026-11-30");
    expect(todayIn("Asia/Riyadh", instant)).toBe("2026-12-01");
    expect(todayIn("Not/AZone", instant)).toBe("2026-11-30");
  });
  it("builds a heatmap ending today with intensity levels", () => {
    const cells = heatmapGrid([{ day: "2026-11-30", seconds: 4000 }, { day: "2026-11-29", seconds: 600 }], "2026-11-30", 2);
    expect(cells.at(-1)).toEqual({ day: "2026-11-30", seconds: 4000, level: 3 });
    expect(cells.at(-2)).toMatchObject({ day: "2026-11-29", level: 1 });
    expect(cells[0].level).toBe(0);
    expect(cells.length).toBeLessThanOrEqual(14);
  });
});
