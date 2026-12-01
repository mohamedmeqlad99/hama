// Display data for unlockable rewards seeded in public.rewards. Unlock rules
// live in the database; equipping is validated there too.
import type { Rarity } from "./achievements";

export type RewardKind = "title" | "frame" | "effect" | "background" | "name_effect" | "layout";
export interface RewardInfo { code: string; kind: RewardKind; ar: string; en: string }

const r = (code: string, kind: RewardKind, ar: string, en: string): RewardInfo => ({ code, kind, ar, en });

export const REWARDS: RewardInfo[] = [
  r("title_novice", "title", "مبتدئ", "Novice"), r("title_apprentice", "title", "متدرّب", "Apprentice"),
  r("title_persistent", "title", "مثابر", "Persistent"), r("title_adept", "title", "متمكّن", "Adept"),
  r("title_expert", "title", "خبير", "Expert"), r("title_master", "title", "أستاذ التركيز", "Focus Master"),
  r("title_social_star", "title", "نجم اجتماعي", "Social Star"), r("title_community", "title", "باني المجتمع", "Community Builder"),
  r("title_unbroken", "title", "الذي لا ينكسر", "The Unbroken"), r("title_time_master", "title", "سيد الوقت", "Master of Time"),
  r("title_quest_master", "title", "سيد المهام", "Quest Master"), r("title_marathoner", "title", "عدّاء الماراثون", "Marathoner"),
  r("title_iron_will", "title", "صاحب الإرادة الحديدية", "Iron Will"), r("title_night_owl", "title", "بومة الليل", "Night Owl"),
  r("title_early_bird", "title", "طائر الفجر", "Early Bird"), r("title_legend", "title", "أسطورة الهمّة", "Legend of Resolve"),
  r("frame_bronze", "frame", "إطار برونزي", "Bronze frame"), r("frame_silver", "frame", "إطار فضي", "Silver frame"),
  r("frame_gold", "frame", "إطار ذهبي", "Gold frame"), r("frame_aurora", "frame", "إطار الشفق", "Aurora frame"),
  r("frame_legend", "frame", "إطار أسطوري", "Legendary frame"), r("frame_circle", "frame", "إطار الدائرة", "Circle frame"),
  r("effect_glow", "effect", "توهّج", "Glow"), r("effect_embers", "effect", "جمرات", "Embers"), r("effect_stars", "effect", "نجوم", "Starfall"),
  r("bg_night", "background", "ليل", "Night"), r("bg_aurora", "background", "شفق", "Aurora"), r("bg_dusk", "background", "غسق", "Dusk"),
  r("bg_nebula", "background", "سديم", "Nebula"), r("bg_royal", "background", "ملكي", "Royal"),
  r("name_gold", "name_effect", "اسم ذهبي", "Golden name"), r("name_shimmer", "name_effect", "اسم متلألئ", "Shimmering name"),
  r("layout_grid", "layout", "شبكة", "Grid"), r("layout_spotlight", "layout", "تسليط الضوء", "Spotlight"), r("layout_trophy", "layout", "خزانة الجوائز", "Trophy case"),
];

export const rewardInfo = (code: string | null | undefined) => (code ? REWARDS.find(x => x.code === code) : undefined);
export const rewardName = (code: string | null | undefined, lang: "ar" | "en") => rewardInfo(code)?.[lang] || "";

export const KIND_LABEL: Record<RewardKind, { ar: string; en: string }> = {
  title: { ar: "الألقاب", en: "Titles" }, frame: { ar: "الإطارات", en: "Frames" }, effect: { ar: "تأثيرات الصورة", en: "Avatar effects" },
  background: { ar: "الخلفيات", en: "Backgrounds" }, name_effect: { ar: "تأثيرات الاسم", en: "Name effects" }, layout: { ar: "عرض الإنجازات", en: "Showcase layout" },
};

/** A catalog row as returned by get_my_progress (unlock rules from the database). */
export interface RewardState { code: string; kind: RewardKind; rarity: Rarity; unlock_type: "level" | "achievement"; unlock_level: number | null; unlock_achievement: string | null; unlocked_at: string | null }
