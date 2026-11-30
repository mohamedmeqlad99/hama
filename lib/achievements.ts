// Display data for achievement codes defined in public.achievements.
export interface AchievementInfo { code: string; icon: "spark" | "flame" | "hourglass" | "crown" | "mountain"; tier: 1 | 2 | 3; ar: string; en: string; descAr: string; descEn: string }

export const ACHIEVEMENTS: AchievementInfo[] = [
  { code: "first_focus", icon: "spark", tier: 1, ar: "الشرارة الأولى", en: "First Spark", descAr: "أكمل أول جلسة تركيز", descEn: "Complete your first focus session" },
  { code: "sessions_10", icon: "spark", tier: 1, ar: "عشر شعلات", en: "Ten Flames", descAr: "أكمل 10 جلسات", descEn: "Complete 10 sessions" },
  { code: "sessions_50", icon: "spark", tier: 2, ar: "حارس النار", en: "Fire Keeper", descAr: "أكمل 50 جلسة", descEn: "Complete 50 sessions" },
  { code: "sessions_100", icon: "spark", tier: 3, ar: "مئة نجمة", en: "Hundred Stars", descAr: "أكمل 100 جلسة", descEn: "Complete 100 sessions" },
  { code: "hours_10", icon: "hourglass", tier: 1, ar: "عشر ساعات", en: "Ten Hours Deep", descAr: "ركّز 10 ساعات", descEn: "Focus for 10 hours" },
  { code: "hours_50", icon: "hourglass", tier: 2, ar: "خمسون ساعة", en: "Fifty Hours", descAr: "ركّز 50 ساعة", descEn: "Focus for 50 hours" },
  { code: "hours_100", icon: "hourglass", tier: 3, ar: "سيد الوقت", en: "Master of Time", descAr: "ركّز 100 ساعة", descEn: "Focus for 100 hours" },
  { code: "streak_3", icon: "flame", tier: 1, ar: "ثلاثة أيام", en: "Three-Day Flame", descAr: "سلسلة من 3 أيام", descEn: "Reach a 3-day streak" },
  { code: "streak_7", icon: "flame", tier: 2, ar: "أسبوع كامل", en: "Full Week", descAr: "سلسلة من 7 أيام", descEn: "Reach a 7-day streak" },
  { code: "streak_30", icon: "flame", tier: 3, ar: "شهر لا ينطفئ", en: "Unbroken Month", descAr: "سلسلة من 30 يوماً", descEn: "Reach a 30-day streak" },
  { code: "level_5", icon: "crown", tier: 2, ar: "المستوى 5", en: "Level 5", descAr: "اوصل إلى المستوى 5", descEn: "Reach level 5" },
  { code: "level_10", icon: "crown", tier: 3, ar: "المستوى 10", en: "Level 10", descAr: "اوصل إلى المستوى 10", descEn: "Reach level 10" },
  { code: "marathon", icon: "mountain", tier: 2, ar: "الماراثون", en: "Marathon", descAr: "جلسة واحدة لمدة 90 دقيقة", descEn: "A single 90-minute session" },
];

export const achievementInfo = (code: string) => ACHIEVEMENTS.find(a => a.code === code);
