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
    expect(isKindUnlocked("supernova", 99)).toBe(false);
    expect(isKindUnlocked("supernova", 1, true)).toBe(true);
    expect(unlockedKinds(1, true)).toEqual(["star", "supernova", "quasar", "wormhole", "dyson", "spiral", "eye"]);
    const levels = GALAXY_KINDS.filter(k => !k.premium && !k.earned).map(k => k.level);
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

import { constellationLinks } from "./galaxy";
describe("constellations", () => {
  const at = (d: string) => ({ created_at: `${d}T12:00:00` });
  it("links same-day bodies and marks streak days", () => {
    const links = constellationLinks([at("2026-12-01"), at("2026-12-01"), at("2026-12-02"), at("2026-12-02"), at("2026-12-05"), at("2026-12-05")]);
    expect(links).toEqual([{ a: 0, b: 1, streak: true }, { a: 2, b: 3, streak: true }, { a: 4, b: 5, streak: false }]);
  });
  it("a single body makes no links", () => { expect(constellationLinks([at("2026-12-01")])).toEqual([]); });
});

import { earnedForSession, isKindUnlocked as unlocked2 } from "./galaxy";
describe("earned bodies", () => {
  it("are never pickable", () => { expect(unlocked2("magnetar", 99, true)).toBe(false); });
  it("match the server rules", () => {
    expect(earnedForSession(7200, 7200, 1)).toEqual(["crystal"]);
    expect(earnedForSession(3600, 3600, 1)).toEqual([]);
    expect(earnedForSession(1500, 11000, 3)).toEqual(["aurora"]);
    expect(earnedForSession(1500, 13000, 3)).toEqual([]);
    expect(earnedForSession(1500, 1500, 14)).toEqual(["magnetar"]);
  });
});
