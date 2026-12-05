// Texts for push notifications (Arabic / English). Pure, so they can be tested.
export type ReminderKind = "streak" | "inactive" | "start";
export interface PushMessage { title: string; body: string; url: string; tag: string }

const n = (v: number, ar: boolean) => v.toLocaleString(ar ? "ar-EG" : "en-US");

export function reminderMessage(kind: ReminderKind, streak: number, days: number | null, lang: string): PushMessage {
  const ar = lang !== "en";
  if (kind === "streak") return {
    title: ar ? `🔥 سلسلتك ${n(streak, ar)} ${streak === 1 ? "يوم" : "أيام"} في خطر!` : `🔥 Your ${streak}-day streak is at risk!`,
    body: ar ? "جلسة تركيز واحدة اليوم تحافظ عليها. هيا نكمل!" : "One focus session today keeps it alive. Let's go!",
    url: "/focus", tag: "hama-reminder",
  };
  if (kind === "start") return {
    title: ar ? "🌌 مجرتك تنتظر نجمها الأول" : "🌌 Your galaxy is waiting for its first star",
    body: ar ? "ابدأ أول جلسة تركيز وشاهد مجرتك تولد." : "Start your first focus session and watch your galaxy begin.",
    url: "/focus", tag: "hama-reminder",
  };
  return {
    title: ar ? "👋 اشتقنا لك في هَمّة" : "👋 We miss you at Hama",
    body: ar ? `مرّت ${n(days ?? 3, ar)} أيام منذ آخر جلسة. نجمة واحدة اليوم؟` : `It's been ${days ?? 3} days since your last session. One star today?`,
    url: "/focus", tag: "hama-reminder",
  };
}

export function sessionDoneMessage(minutes: number, bodyName: string | null, lang: string): PushMessage {
  const ar = lang !== "en";
  return {
    title: ar ? "✨ أحسنت! انتهت جلسة التركيز" : "✨ Well done! Focus session complete",
    body: ar ? `${n(minutes, ar)} دقيقة تركيز${bodyName ? ` · أُضيف ${bodyName} إلى مجرتك` : ""}. خذ استراحة قصيرة.` : `${minutes} minutes of focus${bodyName ? ` · ${bodyName} added to your galaxy` : ""}. Take a short break.`,
    url: "/focus", tag: "hama-session",
  };
}
