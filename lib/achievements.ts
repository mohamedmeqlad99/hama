// Display data for achievements seeded in supabase/migrations
// (20261202120000_progression_system.sql). Thresholds, rarity and XP live in
// the database; this file only localizes and illustrates them. A unit test
// keeps the two in sync.

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type Category = "focus" | "consistency" | "productivity" | "social" | "community" | "challenges" | "special";
export type AchievementIcon = "spark" | "flame" | "hourglass" | "crown" | "mountain" | "check" | "users" | "flag" | "moon" | "sun" | "shield" | "star";

export interface AchievementInfo {
  code: string; icon: AchievementIcon; category: Category; rarity: Rarity; secret?: boolean;
  ar: string; en: string; descAr: string; descEn: string;
}

const a = (code: string, icon: AchievementIcon, category: Category, rarity: Rarity, ar: string, en: string, descAr: string, descEn: string, secret = false): AchievementInfo =>
  ({ code, icon, category, rarity, ar, en, descAr, descEn, secret });

export const ACHIEVEMENTS: AchievementInfo[] = [
  a("first_focus", "spark", "focus", "common", "الشرارة الأولى", "First Spark", "أكمل أول جلسة تركيز", "Complete your first focus session"),
  a("sessions_10", "spark", "focus", "common", "عشر شعلات", "Ten Flames", "أكمل 10 جلسات", "Complete 10 sessions"),
  a("sessions_50", "spark", "focus", "uncommon", "حارس النار", "Fire Keeper", "أكمل 50 جلسة", "Complete 50 sessions"),
  a("sessions_100", "star", "focus", "rare", "مئة نجمة", "Hundred Stars", "أكمل 100 جلسة", "Complete 100 sessions"),
  a("sessions_500", "star", "focus", "epic", "كوكبة", "Constellation", "أكمل 500 جلسة", "Complete 500 sessions"),
  a("hours_10", "hourglass", "focus", "uncommon", "عشر ساعات", "Ten Hours Deep", "ركّز 10 ساعات", "Focus for 10 hours"),
  a("hours_50", "hourglass", "focus", "rare", "خمسون ساعة", "Fifty Hours", "ركّز 50 ساعة", "Focus for 50 hours"),
  a("hours_100", "hourglass", "focus", "epic", "سيد الوقت", "Master of Time", "ركّز 100 ساعة", "Focus for 100 hours"),
  a("hours_500", "crown", "focus", "legendary", "أسطورة الهمّة", "Legend of Resolve", "ركّز 500 ساعة", "Focus for 500 hours"),
  a("marathon", "mountain", "focus", "rare", "الماراثون", "Marathon", "جلسة واحدة لمدة 90 دقيقة", "A single 90-minute session"),
  a("iron_will", "shield", "focus", "epic", "إرادة من حديد", "Iron Will", "جلسة واحدة لمدة 3 ساعات", "A single 3-hour session", true),
  a("streak_3", "flame", "consistency", "common", "ثلاثة أيام", "Three-Day Flame", "سلسلة من 3 أيام", "Reach a 3-day streak"),
  a("streak_7", "flame", "consistency", "uncommon", "أسبوع كامل", "Full Week", "سلسلة من 7 أيام", "Reach a 7-day streak"),
  a("streak_14", "flame", "consistency", "rare", "أسبوعان", "Fortnight", "سلسلة من 14 يوماً", "Reach a 14-day streak"),
  a("streak_30", "flame", "consistency", "epic", "شهر لا ينطفئ", "Unbroken Month", "سلسلة من 30 يوماً", "Reach a 30-day streak"),
  a("streak_100", "flame", "consistency", "legendary", "مئة يوم", "Hundred Days", "سلسلة من 100 يوم", "Reach a 100-day streak"),
  a("planner", "check", "productivity", "common", "المخطِّط", "Planner", "أنجز مهمة عملت عليها في جلسة تركيز", "Finish a task you focused on"),
  a("executor", "check", "productivity", "uncommon", "المنفِّذ", "Executor", "أنجز 10 مهام عملت عليها", "Finish 10 tasks you focused on"),
  a("achiever", "check", "productivity", "rare", "المنجِز", "Achiever", "أنجز 50 مهمة عملت عليها", "Finish 50 tasks you focused on"),
  a("unstoppable", "check", "productivity", "epic", "لا يُوقَف", "Unstoppable", "أنجز 200 مهمة عملت عليها", "Finish 200 tasks you focused on"),
  a("social_beginner", "users", "social", "common", "بداية اجتماعية", "Social Beginner", "صديق واحد على الأقل", "Have at least 1 friend"),
  a("friendly", "users", "social", "common", "ودود", "Friendly", "صديقان على الأقل", "Have at least 2 friends"),
  a("social_circle", "users", "social", "uncommon", "دائرة اجتماعية", "Social Circle", "5 أصدقاء على الأقل", "Have at least 5 friends"),
  a("popular", "users", "social", "rare", "محبوب", "Popular", "10 أصدقاء على الأقل", "Have at least 10 friends"),
  a("community_builder", "crown", "social", "epic", "باني المجتمع", "Community Builder", "25 صديقاً على الأقل", "Have at least 25 friends"),
  a("first_group", "flag", "community", "common", "أول مجموعة", "First Group", "انضم إلى مجموعة تركيز", "Join a study group"),
  a("together", "users", "community", "common", "معاً", "Together", "أكمل جلسة مع مجموعة", "Complete a session with a group"),
  a("study_buddy", "users", "community", "uncommon", "رفيق الدراسة", "Study Buddy", "10 جلسات جماعية", "10 group sessions"),
  a("pillar", "shield", "community", "rare", "ركيزة المجموعة", "Pillar", "50 جلسة جماعية", "50 group sessions"),
  a("quest_starter", "flag", "challenges", "common", "أول مهمة يومية", "Quest Starter", "أكمل مهمة يومية", "Complete a daily quest"),
  a("questor", "flag", "challenges", "uncommon", "صائد المهام", "Questor", "أكمل 25 مهمة يومية", "Complete 25 daily quests"),
  a("quest_master", "crown", "challenges", "rare", "سيد المهام", "Quest Master", "أكمل 100 مهمة يومية", "Complete 100 daily quests"),
  a("weekly_victor", "star", "challenges", "uncommon", "بطل الأسبوع", "Weekly Victor", "أكمل تحدياً أسبوعياً", "Complete a weekly challenge"),
  a("season_champion", "crown", "challenges", "epic", "بطل الموسم", "Season Champion", "أكمل 10 تحديات أسبوعية", "Complete 10 weekly challenges"),
  a("level_5", "star", "special", "uncommon", "المستوى 5", "Level 5", "اوصل إلى المستوى 5", "Reach level 5"),
  a("level_10", "star", "special", "rare", "المستوى 10", "Level 10", "اوصل إلى المستوى 10", "Reach level 10"),
  a("level_20", "crown", "special", "epic", "المستوى 20", "Level 20", "اوصل إلى المستوى 20", "Reach level 20"),
  a("level_30", "crown", "special", "legendary", "المستوى 30", "Level 30", "اوصل إلى المستوى 30", "Reach level 30"),
  a("early_bird", "sun", "special", "rare", "طائر الفجر", "Early Bird", "جلسة 25 دقيقة تبدأ بين 4 و7 صباحاً", "A 25-minute session started between 4 and 7 am", true),
  a("night_owl", "moon", "special", "rare", "بومة الليل", "Night Owl", "جلسة 25 دقيقة تبدأ بعد منتصف الليل", "A 25-minute session started after midnight", true),
];

export const achievementInfo = (code: string) => ACHIEVEMENTS.find(x => x.code === code);

export const RARITIES: Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"];
export const CATEGORIES: Category[] = ["focus", "consistency", "productivity", "social", "community", "challenges", "special"];

export const RARITY_LABEL: Record<Rarity, { ar: string; en: string }> = {
  common: { ar: "شائع", en: "Common" }, uncommon: { ar: "غير شائع", en: "Uncommon" }, rare: { ar: "نادر", en: "Rare" },
  epic: { ar: "ملحمي", en: "Epic" }, legendary: { ar: "أسطوري", en: "Legendary" },
};
export const CATEGORY_LABEL: Record<Category, { ar: string; en: string }> = {
  focus: { ar: "التركيز", en: "Focus" }, consistency: { ar: "الاستمرارية", en: "Consistency" }, productivity: { ar: "الإنتاجية", en: "Productivity" },
  social: { ar: "اجتماعي", en: "Social" }, community: { ar: "المجتمع", en: "Community" }, challenges: { ar: "التحديات", en: "Challenges" }, special: { ar: "خاص", en: "Special" },
};
