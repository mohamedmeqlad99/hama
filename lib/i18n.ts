export type Language = "ar" | "en";

export const translations = {
  ar: {
    brand: "هَمّة", home: "الرئيسية", timer: "المؤقت", tasks: "المهام", goals: "الأهداف", analytics: "التحليلات", history: "سجل التركيز", calendar: "التقويم", reviews: "المراجعات", settings: "الإعدادات",
    greetingMorning: "صباح النشاط", greetingAfternoon: "مساء النشاط", greetingEvening: "مساء النشاط",
    today: "اليوم", focusTime: "وقت التركيز", sessions: "الجلسات", completed: "المكتملة", remaining: "المتبقية",
    startFocus: "ابدأ جلسة تركيز", quickAdd: "إضافة سريعة", taskPlaceholder: "ما تريد إنجازها؟", allTasks: "كل المهام", upcoming: "القادمة", high: "عالية", medium: "متوسطة", low: "منخفضة",
    progress: "التقدم", dailyGoal: "هدف اليوم", weeklyGoal: "هدف الأسبوع", streak: "سلسلة الأيام", recentSessions: "الجلسات الأخيرة", weeklyOverview: "نظرة أسبوعية",
    focus: "تركيز", shortBreak: "استراحة قصيرة", longBreak: "استراحة طويلة", pause: "إيقاف مؤقت", resume: "استمرار", reset: "إعادة", skip: "تخطي", focusMode: "وضع التركيز",
    addTask: "إضافة مهمة", title: "العنوان", description: "الوصف", priority: "الأولوية", category: "الفئة", dueDate: "تاريخ الاستحقاق", save: "حفظ", cancel: "إلغاء", delete: "حذف", search: "بحث",
    theme: "المظهر", language: "اللغة", dark: "داكن", light: "فاتح", system: "النظام", profile: "الملف الشخصي", notifications: "الإشعارات", exportData: "تصدير البيانات",
    noTasks: "لا توجد مهام بعد", noSessions: "ابدأ جلستك الأولى", minutes: "دقيقة", hours: "ساعة", work: "عمل", study: "دراسة", personal: "شخصي", health: "صحة",
    keyboardHint: "مسافة للتحكم • N لمهمة جديدة • F لوضع التركيز", complete: "إتمام", openTasks: "مهام مفتوحة", dateFormat: "تاريخ", emptyActivity: "لا يوجد نشاط حتى الآن",
  },
  en: {
    brand: "Hama", home: "Dashboard", timer: "Timer", tasks: "Tasks", goals: "Goals", analytics: "Analytics", history: "Focus History", calendar: "Calendar", reviews: "Reviews", settings: "Settings",
    greetingMorning: "Good morning", greetingAfternoon: "Good afternoon", greetingEvening: "Good evening",
    today: "Today", focusTime: "Focus time", sessions: "Sessions", completed: "Completed", remaining: "Remaining",
    startFocus: "Start focus session", quickAdd: "Quick add", taskPlaceholder: "What do you want to accomplish?", allTasks: "All tasks", upcoming: "Upcoming", high: "High", medium: "Medium", low: "Low",
    progress: "Progress", dailyGoal: "Daily goal", weeklyGoal: "Weekly goal", streak: "Day streak", recentSessions: "Recent sessions", weeklyOverview: "Weekly overview",
    focus: "Focus", shortBreak: "Short break", longBreak: "Long break", pause: "Pause", resume: "Resume", reset: "Reset", skip: "Skip", focusMode: "Focus mode",
    addTask: "Add task", title: "Title", description: "Description", priority: "Priority", category: "Category", dueDate: "Due date", save: "Save", cancel: "Cancel", delete: "Delete", search: "Search",
    theme: "Appearance", language: "Language", dark: "Dark", light: "Light", system: "System", profile: "Profile", notifications: "Notifications", exportData: "Export data",
    noTasks: "No tasks yet", noSessions: "Start your first session", minutes: "min", hours: "hours", work: "Work", study: "Study", personal: "Personal", health: "Health",
    keyboardHint: "Space to control • N for new task • F for focus mode", complete: "Complete", openTasks: "Open tasks", dateFormat: "Date", emptyActivity: "No activity yet",
  },
} as const;

export type TranslationKey = keyof typeof translations.en;
export const t = (lang: Language, key: TranslationKey) => translations[lang][key];
