// Galaxy: every completed focus session becomes a celestial body. Kinds unlock
// by level (mirrors public.galaxy_kind_level). Layout is deterministic from the
// body's seed and its index, so the galaxy looks the same on every device.

export type GalaxyKind = "star" | "planet" | "moon" | "comet" | "ringed" | "nebula" | "binary" | "pulsar" | "blackhole";

export const GALAXY_KINDS: { id: GalaxyKind; level: number; ar: string; en: string; descAr: string; descEn: string }[] = [
  { id: "star", level: 1, ar: "نجم", en: "Star", descAr: "شمس صغيرة تضيء مجرتك", descEn: "A small sun to light your galaxy" },
  { id: "planet", level: 2, ar: "كوكب", en: "Planet", descAr: "عالم جديد يدور حول النواة", descEn: "A new world orbiting the core" },
  { id: "moon", level: 4, ar: "كوكب وقمر", en: "Planet & moon", descAr: "كوكب يرافقه قمر", descEn: "A planet with its own moon" },
  { id: "comet", level: 6, ar: "مذنّب", en: "Comet", descAr: "زائر سريع بذيل مضيء", descEn: "A fast visitor with a glowing tail" },
  { id: "ringed", level: 8, ar: "كوكب بحلقات", en: "Ringed giant", descAr: "عملاق غازي بحلقات", descEn: "A gas giant wrapped in rings" },
  { id: "nebula", level: 11, ar: "سديم", en: "Nebula", descAr: "سحابة ملونة تولد فيها النجوم", descEn: "A colourful cloud where stars are born" },
  { id: "binary", level: 14, ar: "نجم ثنائي", en: "Binary star", descAr: "نجمان يرقصان معاً", descEn: "Two stars dancing together" },
  { id: "pulsar", level: 18, ar: "نابض", en: "Pulsar", descAr: "نجم نيوتروني يطلق أشعة", descEn: "A neutron star sweeping beams" },
  { id: "blackhole", level: 22, ar: "ثقب أسود", en: "Black hole", descAr: "قلب مظلم بقرص متوهج", descEn: "A dark heart with a blazing disk" },
];

export const kindInfo = (kind: string) => GALAXY_KINDS.find(k => k.id === kind) || GALAXY_KINDS[0];
export const isKindUnlocked = (kind: GalaxyKind, level: number) => level >= kindInfo(kind).level;
export const unlockedKinds = (level: number) => GALAXY_KINDS.filter(k => level >= k.level).map(k => k.id);
export const kindsUnlockedBetween = (from: number, to: number) => GALAXY_KINDS.filter(k => k.level > from && k.level <= to).map(k => k.id);
export const nextKindUnlock = (level: number) => GALAXY_KINDS.find(k => k.level > level) || null;

export const GALAXY_KIND_KEY = "hama.galaxy.kind";
export function readGalaxyKind(level: number): GalaxyKind {
  try {
    const raw = localStorage.getItem(GALAXY_KIND_KEY) as GalaxyKind | null;
    if (raw && GALAXY_KINDS.some(k => k.id === raw) && isKindUnlocked(raw, level)) return raw;
  } catch {}
  return "star";
}

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GalaxyBody { id: number | string; kind: GalaxyKind; seed: number; minutes: number; created_at: string }
export interface PlacedBody extends GalaxyBody { x: number; y: number; size: number; hue: number; angle: number; spin: number }

export const ARMS = 3;
/**
 * Places bodies on a three-armed logarithmic spiral. Body i sits at radius ~√i,
 * so the galaxy grows outward as sessions accumulate; the seed adds jitter.
 * Coordinates are relative to the centre in a unit where the outermost body
 * sits near `radius`.
 */
export function layoutGalaxy(bodies: GalaxyBody[], radius = 460): PlacedBody[] {
  const n = bodies.length;
  const scale = radius / Math.sqrt(Math.max(n, 24) + 4);
  // Bodies shrink a little as the galaxy fills up, so arms never turn into a blob.
  const density = Math.max(0.5, Math.min(1.15, 9 / Math.sqrt(n + 20)));
  return bodies.map((b, i) => {
    const r = rng(b.seed || i + 1);
    const arm = i % ARMS;
    const dist = scale * Math.sqrt(i + 4) * (0.92 + r() * 0.16);
    const twist = Math.log(1 + dist / 40) * 1.55;
    const spread = (r() - 0.5) * (0.5 + 18 / (dist + 30));
    const theta = (arm * 2 * Math.PI) / ARMS + twist + spread;
    const big = b.kind === "nebula" ? 2.4 : b.kind === "blackhole" ? 1.7 : b.kind === "ringed" ? 1.5 : 1;
    const size = (6 + Math.min(Math.max(b.minutes, 5), 120) / 120 * 8) * big * density;
    return { ...b, x: Math.cos(theta) * dist, y: Math.sin(theta) * dist, size, hue: Math.floor(r() * 360), angle: r() * 360, spin: 0.6 + r() * 1.4 };
  });
}

export function galaxyCounts(bodies: { kind: string }[]) {
  const counts: Partial<Record<GalaxyKind, number>> = {};
  for (const b of bodies) counts[b.kind as GalaxyKind] = (counts[b.kind as GalaxyKind] || 0) + 1;
  return counts;
}
