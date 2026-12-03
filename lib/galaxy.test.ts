import { describe, expect, it } from "vitest";
import { GALAXY_KINDS, isKindUnlocked, kindsUnlockedBetween, layoutGalaxy, nextKindUnlock, rng, unlockedKinds } from "./galaxy";

const bodies = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, kind: "star" as const, seed: i * 7919 + 1, minutes: 25, created_at: "2026-12-01T00:00:00Z" }));

describe("galaxy", () => {
  it("unlocks kinds by level, in order", () => {
    expect(unlockedKinds(1)).toEqual(["star"]);
    expect(isKindUnlocked("blackhole", 21)).toBe(false);
    expect(isKindUnlocked("blackhole", 22)).toBe(true);
    expect(kindsUnlockedBetween(3, 8)).toEqual(["moon", "comet", "ringed"]);
    expect(nextKindUnlock(1)?.id).toBe("planet");
    expect(nextKindUnlock(99)).toBeNull();
    const levels = GALAXY_KINDS.map(k => k.level);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
  });
  it("rng is deterministic", () => {
    const a = rng(5), b = rng(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it("layout is stable and stays inside the radius", () => {
    const one = layoutGalaxy(bodies(300), 480), two = layoutGalaxy(bodies(300), 480);
    expect(one).toEqual(two);
    for (const p of one) expect(Math.hypot(p.x, p.y)).toBeLessThan(480 * 1.1);
  });
  it("bodies shrink as the galaxy fills up", () => {
    expect(layoutGalaxy(bodies(400))[0].size).toBeLessThan(layoutGalaxy(bodies(5))[0].size);
  });
});
