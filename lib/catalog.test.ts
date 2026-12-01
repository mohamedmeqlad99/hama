import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS } from "./achievements";
import { REWARDS } from "./rewards";

// The database seeds are the source of truth; the client catalogs must match them exactly.
const sql = readFileSync(new URL("../supabase/migrations/20261202120000_progression_system.sql", import.meta.url), "utf8");
const block = (start: string) => sql.slice(sql.indexOf(start), sql.indexOf("on conflict", sql.indexOf(start)));
const rows = (start: string) => [...block(start).matchAll(/\(\s*'([a-z0-9_]+)',\s*'([a-z_]+)'(.*)\)/g)];

describe("client catalogs match the SQL seeds", () => {
  it("achievements: same codes, category, rarity and secret flag", () => {
    const seeded = rows("insert into public.achievements (code, metric, threshold, sort, category, rarity, xp_reward, secret)").map(m => {
      const parts = m[0].replace(/[()']/g, "").split(",").map(s => s.trim());
      return { code: parts[0], category: parts[4], rarity: parts[5], secret: parts[7] === "true" };
    });
    expect(seeded.length).toBe(40);
    expect(ACHIEVEMENTS.map(a => ({ code: a.code, category: a.category, rarity: a.rarity, secret: Boolean(a.secret) })).sort((x, y) => x.code.localeCompare(y.code)))
      .toEqual(seeded.sort((x, y) => x.code.localeCompare(y.code)));
  });

  it("friend milestones are 1, 2, 5, 10 and 25 accepted friends", () => {
    const friends = rows("insert into public.achievements (code").filter(m => m[2] === "friends").map(m => [m[1], Number(m[3].split(",")[1])]);
    expect(friends).toEqual([["social_beginner", 1], ["friendly", 2], ["social_circle", 5], ["popular", 10], ["community_builder", 25]]);
  });

  it("rewards: same codes and kinds", () => {
    const seeded = rows("insert into public.rewards (code").map(m => `${m[1]}:${m[2]}`).sort();
    expect(REWARDS.map(r => `${r.code}:${r.kind}`).sort()).toEqual(seeded);
  });

  it("every catalog entry is localized in both languages", () => {
    for (const a of ACHIEVEMENTS) expect([a.ar, a.en, a.descAr, a.descEn].every(Boolean)).toBe(true);
    for (const r of REWARDS) expect([r.ar, r.en].every(Boolean)).toBe(true);
  });
});
