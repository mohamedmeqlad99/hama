// Galaxy: every completed focus session becomes a celestial body. Kinds unlock
// by level (mirrors public.galaxy_kind_level). Layout is deterministic from the
// body's seed and its index, so the galaxy looks the same on every device.

export type GalaxyKind = "star" | "planet" | "moon" | "comet" | "ringed" | "nebula" | "binary" | "pulsar" | "blackhole" | "supernova" | "quasar" | "wormhole" | "dyson" | "spiral" | "eye" | "crystal" | "aurora" | "magnetar";

export const GALAXY_KINDS: { id: GalaxyKind; level: number; premium?: boolean; earned?: { ar: string; en: string }; ar: string; en: string; descAr: string; descEn: string }[] = [
  { id: "star", level: 1, ar: "نجم", en: "Star", descAr: "شمس صغيرة تضيء مجرتك", descEn: "A small sun to light your galaxy" },
  { id: "planet", level: 2, ar: "كوكب", en: "Planet", descAr: "عالم جديد يدور حول النواة", descEn: "A new world orbiting the core" },
  { id: "moon", level: 4, ar: "كوكب وقمر", en: "Planet & moon", descAr: "كوكب يرافقه قمر", descEn: "A planet with its own moon" },
  { id: "comet", level: 6, ar: "مذنّب", en: "Comet", descAr: "زائر سريع بذيل مضيء", descEn: "A fast visitor with a glowing tail" },
  { id: "ringed", level: 8, ar: "كوكب بحلقات", en: "Ringed giant", descAr: "عملاق غازي بحلقات", descEn: "A gas giant wrapped in rings" },
  { id: "nebula", level: 11, ar: "سديم", en: "Nebula", descAr: "سحابة ملونة تولد فيها النجوم", descEn: "A colourful cloud where stars are born" },
  { id: "binary", level: 14, ar: "نجم ثنائي", en: "Binary star", descAr: "نجمان يرقصان معاً", descEn: "Two stars dancing together" },
  { id: "pulsar", level: 18, ar: "نابض", en: "Pulsar", descAr: "نجم نيوتروني يطلق أشعة", descEn: "A neutron star sweeping beams" },
  { id: "blackhole", level: 22, ar: "ثقب أسود", en: "Black hole", descAr: "قلب مظلم بقرص متوهج", descEn: "A dark heart with a blazing disk" },
  // Premium (any level). Mirrors public.galaxy_kind_premium.
  { id: "supernova", level: 1, premium: true, ar: "مستعر أعظم", en: "Supernova", descAr: "انفجار نجمي يضيء المجرة", descEn: "A stellar explosion that lights the galaxy" },
  { id: "quasar", level: 1, premium: true, ar: "كوازار", en: "Quasar", descAr: "نواة لامعة تطلق نفاثات من الضوء", descEn: "A blazing core firing jets of light" },
  { id: "wormhole", level: 1, premium: true, ar: "ثقب دودي", en: "Wormhole", descAr: "نفق عبر الزمكان", descEn: "A tunnel through spacetime" },
  { id: "dyson", level: 1, premium: true, ar: "كرة دايسون", en: "Dyson Sphere", descAr: "نجم تحيط به قشرة هندسية متوهجة", descEn: "A star wrapped in a glowing megastructure" },
  { id: "spiral", level: 1, premium: true, ar: "مجرة حلزونية", en: "Spiral Galaxy", descAr: "مجرة كاملة داخل مجرتك", descEn: "A whole galaxy inside your galaxy" },
  { id: "eye", level: 1, premium: true, ar: "العين الكونية", en: "Cosmic Eye", descAr: "سديم حلزوني يحدّق في الكون", descEn: "The Helix Nebula, staring across the cosmos" },
  // Earned (never picked): awarded by the server, one per achievement. Mirrors public.galaxy_kind_earned.
  { id: "crystal", level: 1, earned: { ar: "أكمل جلسة تركيز واحدة مدتها ساعتان", en: "Finish a single 2-hour focus session" },
    ar: "عالم كريستالي", en: "Crystal World", descAr: "كوكب من البلّور يُصنع من ساعتين من التركيز المتواصل", descEn: "A planet of pure crystal, forged by two unbroken hours" },
  { id: "aurora", level: 1, earned: { ar: "ركّز 3 ساعات في يوم واحد", en: "Focus 3 hours in a single day" },
    ar: "عملاق الشفق", en: "Aurora Giant", descAr: "عملاق يلفّه شفق قطبي متوهج", descEn: "A giant wrapped in glowing auroras" },
  { id: "magnetar", level: 1, earned: { ar: "ركّز 7 أيام متتالية — واحد عن كل 7 أيام", en: "Focus 7 days in a row — one for every 7-day run" },
    ar: "ماغنيتار", en: "Magnetar", descAr: "أقوى مغناطيس في الكون. أندر جرم في هَمّة", descEn: "The strongest magnet in the universe. Hama's rarest body" },
];
export const PICKABLE_KINDS = GALAXY_KINDS.filter(k => !k.earned);
export const EARNED_KINDS = GALAXY_KINDS.filter(k => k.earned);

export const kindInfo = (kind: string) => GALAXY_KINDS.find(k => k.id === kind) || GALAXY_KINDS[0];
export const isKindUnlocked = (kind: GalaxyKind, level: number, premium = false) => { const k = kindInfo(kind); return !k.earned && level >= k.level && (!k.premium || premium); };
export const unlockedKinds = (level: number, premium = false) => GALAXY_KINDS.filter(k => isKindUnlocked(k.id, level, premium)).map(k => k.id);
export const kindsUnlockedBetween = (from: number, to: number) => GALAXY_KINDS.filter(k => !k.premium && !k.earned && k.level > from && k.level <= to).map(k => k.id);
export const nextKindUnlock = (level: number) => GALAXY_KINDS.find(k => !k.premium && !k.earned && k.level > level) || null;

export const GALAXY_KIND_KEY = "hama.galaxy.kind";
export function readGalaxyKind(level: number, premium = true): GalaxyKind {
  try {
    const raw = localStorage.getItem(GALAXY_KIND_KEY) as GalaxyKind | null;
    if (raw && GALAXY_KINDS.some(k => k.id === raw) && isKindUnlocked(raw, level, premium)) return raw;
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

export interface GalaxyBody { id: number | string; kind: GalaxyKind; seed: number; minutes: number; created_at: string; name?: string | null; task?: string | null }
export interface PlacedBody extends GalaxyBody { x: number; y: number; size: number; hue: number; angle: number; spin: number; day: string }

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
  // Bodies from the same day share an arm, so each day reads as one constellation.
  const days = dayIndexes(bodies);
  return bodies.map((b, i) => {
    const r = rng(b.seed || i + 1);
    const arm = days.index[i] % ARMS;
    const dist = scale * Math.sqrt(i + 4) * (0.92 + r() * 0.16);
    const twist = Math.log(1 + dist / 40) * 1.55;
    const spread = (r() - 0.5) * (0.5 + 18 / (dist + 30));
    const theta = (arm * 2 * Math.PI) / ARMS + twist + spread;
    const big = b.kind === "spiral" ? 1.9 : b.kind === "eye" ? 1.6 : b.kind === "dyson" ? 1.4 : b.kind === "magnetar" ? 2.2 : b.kind === "aurora" ? 1.7 : b.kind === "crystal" ? 1.3 : b.kind === "nebula" ? 2.4 : b.kind === "supernova" || b.kind === "quasar" ? 1.6 : b.kind === "wormhole" ? 1.4 : b.kind === "blackhole" ? 1.7 : b.kind === "ringed" ? 1.5 : 1;
    const size = (6 + Math.min(Math.max(b.minutes, 5), 120) / 120 * 8) * big * density;
    return { ...b, day: days.key[i], x: Math.cos(theta) * dist, y: Math.sin(theta) * dist, size, hue: Math.floor(r() * 360), angle: r() * 360, spin: 0.6 + r() * 1.4 };
  });
}

export function galaxyCounts(bodies: { kind: string }[]) {
  const counts: Partial<Record<GalaxyKind, number>> = {};
  for (const b of bodies) counts[b.kind as GalaxyKind] = (counts[b.kind as GalaxyKind] || 0) + 1;
  return counts;
}

/** Calendar day (local time) of a timestamp, as YYYY-MM-DD. */
export const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function dayIndexes(bodies: { created_at: string }[]) {
  const key = bodies.map(b => dayKey(b.created_at));
  const order = new Map<string, number>();
  const index = key.map(k => { if (!order.has(k)) order.set(k, order.size); return order.get(k)!; });
  return { key, index };
}

const nextDay = (k: string) => { const [y, m, d] = k.split("-").map(Number); return dayKey(new Date(y, m - 1, d + 1, 12).toISOString()); };

/**
 * Constellations: consecutive bodies of the same day are linked. A day that is
 * part of a streak (a neighbouring day also has sessions) is marked `streak`.
 */
export function constellationLinks(bodies: { created_at: string }[]) {
  const keys = bodies.map(b => dayKey(b.created_at));
  const daySet = new Set(keys);
  const streakDay = (k: string) => daySet.has(nextDay(k)) || [...daySet].some(o => nextDay(o) === k);
  const cache = new Map<string, boolean>();
  const links: { a: number; b: number; streak: boolean }[] = [];
  const last = new Map<string, number>();
  keys.forEach((k, i) => {
    const prev = last.get(k);
    if (prev !== undefined) {
      if (!cache.has(k)) cache.set(k, streakDay(k));
      links.push({ a: prev, b: i, streak: cache.get(k)! });
    }
    last.set(k, i);
  });
  return links;
}

/** Earned bodies a just-completed session awards (mirrors galaxy_on_session_complete). */
export function earnedForSession(durationSeconds: number, todaySeconds: number, streak: number): GalaxyKind[] {
  const out: GalaxyKind[] = [];
  if (durationSeconds >= 7200) out.push("crystal");
  if (todaySeconds >= 10800 && todaySeconds - durationSeconds < 10800) out.push("aurora");
  if (streak > 0 && streak % 7 === 0) out.push("magnetar");
  return out;
}
