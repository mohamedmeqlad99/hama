"use client";

import { useMemo, useState } from "react";
import { Award, Check, Clock3, Flame, Lock, Pin, PinOff, Sparkles, Star, Swords, Target, Trophy, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import { ACHIEVEMENTS, achievementInfo, CATEGORIES, CATEGORY_LABEL, Category, RARITIES, RARITY_LABEL, Rarity } from "@/lib/achievements";
import { KIND_LABEL, RewardKind, rewardName, REWARDS } from "@/lib/rewards";
import { AchievementState, equipReward, Progress, QuestState, RewardEvent, setShowcase } from "@/lib/progression-data";
import { AchievementBadge, Avatar, LevelBadge, RarityTag, SignInRequired, TitleTag, XpBar } from "@/components/game-ui";

type Tab = "achievements" | "quests" | "collection" | "history";

// ---------------------------------------------------------------- helpers shared with the dashboard

export function metricValue(metric: string, value: number, lang: Language) {
  if (metric === "focus_seconds" || metric === "single_session") return formatDuration(value, lang);
  if (metric === "focus_minutes") return formatDuration(value * 60, lang);
  return value.toLocaleString(lang === "ar" ? "ar-EG" : "en-US");
}

export function timeLeft(iso: string, lang: Language) {
  const ms = new Date(iso).getTime() - Date.now();
  const h = Math.max(0, Math.floor(ms / 3_600_000)), d = Math.floor(h / 24);
  if (lang === "ar") return d >= 1 ? `ينتهي خلال ${d} يوم` : h >= 1 ? `ينتهي خلال ${h} ساعة` : "ينتهي قريباً";
  return d >= 1 ? `${d}d left` : h >= 1 ? `${h}h left` : "ending soon";
}

const DIFF_LABEL = { easy: { ar: "سهل", en: "Easy" }, medium: { ar: "متوسط", en: "Medium" }, hard: { ar: "صعب", en: "Hard" } };

export function QuestCard({ q, lang }: { q: QuestState; lang: Language }) {
  const ar = lang === "ar";
  const pct = Math.min(100, (q.progress / Math.max(1, q.target)) * 100);
  return <div className={`quest-card d-${q.difficulty} ${q.completed ? "done" : ""}`}>
    <span className="qc-icon">{q.completed ? <Check size={16}/> : q.period === "weekly" ? <Swords size={16}/> : <Target size={16}/>}</span>
    <div className="qc-body">
      <div className="qc-top"><b>{ar ? q.name_ar : q.name_en}</b><span className={`diff-chip d-${q.difficulty}`}>{DIFF_LABEL[q.difficulty][lang]}</span></div>
      <div className="qv-track"><i style={{ width: `${pct}%` }}/></div>
      <div className="qc-meta"><span>{metricValue(q.metric, q.progress, lang)} / {metricValue(q.metric, q.target, lang)}</span><span>{q.completed ? (ar ? "مكتملة" : "Completed") : timeLeft(q.expires_at, lang)}</span></div>
    </div>
    <span className="qc-xp" dir="ltr">+{q.xp} XP</span>
  </div>;
}

export function describeEvent(e: RewardEvent, lang: Language): { title: string; sub: string; icon: typeof Star; tone: string } {
  const ar = lang === "ar";
  const d = e.data as Record<string, string | number | undefined>;
  switch (e.kind) {
    case "focus": return { title: ar ? "جلسة تركيز" : "Focus session", sub: formatDuration(Number(d.seconds || 0), lang), icon: Sparkles, tone: "xp" };
    case "streak": return { title: ar ? "مكافأة السلسلة" : "Streak bonus", sub: ar ? `${d.streak} أيام متتالية` : `${d.streak}-day streak`, icon: Flame, tone: "ember" };
    case "task": return { title: ar ? "مكافأة مهمة" : "Task bonus", sub: String(d.title || ""), icon: Check, tone: "xp" };
    case "group": return { title: ar ? "جلسة جماعية" : "Group session", sub: ar ? "ركّزت مع مجموعة" : "Focused with a group", icon: Users, tone: "xp" };
    case "quest": return { title: String((ar ? d.name_ar : d.name_en) || (ar ? "مهمة" : "Quest")), sub: d.period === "weekly" ? (ar ? "تحدٍّ أسبوعي مكتمل" : "Weekly challenge complete") : (ar ? "مهمة يومية مكتملة" : "Daily quest complete"), icon: Target, tone: "quest" };
    case "quest_clear": return { title: ar ? "أنجزت كل مهام اليوم" : "All daily quests cleared", sub: ar ? "مكافأة إضافية" : "Bonus reward", icon: Trophy, tone: "quest" };
    case "achievement": { const info = achievementInfo(String(d.code || e.key)); return { title: info ? (ar ? info.ar : info.en) : e.key, sub: ar ? "إنجاز جديد" : "Achievement unlocked", icon: Award, tone: `r-${d.rarity || "common"}` }; }
    case "level_up": return { title: ar ? `المستوى ${d.level}` : `Level ${d.level}`, sub: ar ? "ارتقيت!" : "Level up!", icon: Star, tone: "level" };
    case "unlock": return { title: rewardName(String(d.code || e.key), lang), sub: ar ? `فُتح: ${KIND_LABEL[d.kind as RewardKind]?.ar || ""}` : `Unlocked: ${KIND_LABEL[d.kind as RewardKind]?.en || ""}`, icon: Sparkles, tone: `r-${d.rarity || "common"}` };
  }
}

/** The achievement closest to completion (for "next unlock" previews). */
export function nextAchievements(list: AchievementState[], n = 2) {
  return list.filter(a => !a.unlocked_at && !a.secret && a.value !== null)
    .map(a => ({ a, pct: (a.value || 0) / a.threshold })).sort((x, y) => y.pct - x.pct).slice(0, n).map(x => x.a);
}

// ---------------------------------------------------------------- page

export function AchievementsPage({ lang, userId, progress, onChanged }: { lang: Language; userId: string | null; progress: Progress | null; onChanged: () => void }) {
  const ar = lang === "ar";
  const [tab, setTab] = useState<Tab>("achievements");
  const [category, setCategory] = useState<Category | "all">("all");
  const [rarity, setRarity] = useState<Rarity | "all">("all");
  const [status, setStatus] = useState<"all" | "unlocked" | "locked">("all");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const states = useMemo(() => new Map((progress?.achievements || []).map(a => [a.code, a])), [progress]);
  if (!supabase || !userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;
  if (!progress) return <div className="game-page"><div className="profile-skeleton"/></div>;

  const unlockedCount = progress.achievements.filter(a => a.unlocked_at).length;
  const showcase = progress.equipped.showcase || [];
  const list = ACHIEVEMENTS.filter(info => {
    const st = states.get(info.code);
    return (category === "all" || info.category === category) && (rarity === "all" || info.rarity === rarity)
      && (status === "all" || (status === "unlocked" ? Boolean(st?.unlocked_at) : !st?.unlocked_at));
  });
  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key); setError("");
    try { await action(); onChanged(); } catch { setError(ar ? "تعذّر الحفظ. حاول مرة أخرى." : "Couldn't save. Please try again."); } finally { setBusy(""); }
  };
  const togglePin = (code: string) => run(`pin:${code}`, () => setShowcase(supabase!, userId, showcase.includes(code) ? showcase.filter(c => c !== code) : [...showcase, code].slice(-3)));

  return <div className="game-page">
    <header className="page-hero"><div><p>{ar ? "خزانة الجوائز" : "Trophy hall"}</p><h1>{ar ? "الإنجازات والمكافآت" : "Achievements & rewards"}</h1></div>
      <div className="ach-summary"><LevelBadge level={progress.level} large/><div><XpBar xp={progress.total_xp} lang={lang}/><small>{unlockedCount}/{ACHIEVEMENTS.length} {ar ? "إنجاز" : "achievements"}</small></div></div></header>
    <nav className="seg-tabs" role="tablist">
      {(["achievements", "quests", "collection", "history"] as Tab[]).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
        {{ achievements: ar ? "الإنجازات" : "Achievements", quests: ar ? "المهام والتحديات" : "Quests & challenges", collection: ar ? "المجموعة" : "Collection", history: ar ? "سجل المكافآت" : "Reward history" }[t]}</button>)}
    </nav>
    {error && <p className="form-error" role="alert">{error}</p>}

    {tab === "achievements" && <>
      <div className="ach-filters">
        <nav className="cat-chips">{(["all", ...CATEGORIES] as (Category | "all")[]).map(c => <button key={c} className={category === c ? "on" : ""} onClick={() => setCategory(c)}>{c === "all" ? (ar ? "الكل" : "All") : CATEGORY_LABEL[c][lang]}</button>)}</nav>
        <div className="ach-selects">
          <select value={rarity} onChange={e => setRarity(e.target.value as Rarity | "all")} aria-label={ar ? "الندرة" : "Rarity"}><option value="all">{ar ? "كل الندرات" : "All rarities"}</option>{RARITIES.map(r => <option key={r} value={r}>{RARITY_LABEL[r][lang]}</option>)}</select>
          <select value={status} onChange={e => setStatus(e.target.value as typeof status)} aria-label={ar ? "الحالة" : "Status"}><option value="all">{ar ? "الكل" : "All"}</option><option value="unlocked">{ar ? "مفتوحة" : "Unlocked"}</option><option value="locked">{ar ? "مقفلة" : "Locked"}</option></select>
        </div>
      </div>
      <p className="muted small">{ar ? `ثبّت حتى 3 إنجازات لعرضها في ملفك (${showcase.length}/3).` : `Pin up to 3 achievements to showcase on your profile (${showcase.length}/3).`}</p>
      <div className="ach-grid">{list.map(info => {
        const st = states.get(info.code);
        const unlocked = Boolean(st?.unlocked_at);
        const hidden = info.secret && !unlocked;
        const pct = st && st.value !== null ? Math.min(100, (st.value / st.threshold) * 100) : 0;
        return <article key={info.code} className={`ach-card r-${info.rarity} ${unlocked ? "unlocked" : "locked"}`}>
          <AchievementBadge code={info.code} lang={lang} locked={!unlocked} hidden={hidden} unlockedAt={st?.unlocked_at} showText={false}/>
          <div className="ach-body">
            <div className="ach-top"><b>{hidden ? (ar ? "إنجاز سري" : "Secret achievement") : ar ? info.ar : info.en}</b><RarityTag rarity={info.rarity} lang={lang}/></div>
            <p>{hidden ? (ar ? "شرط هذا الإنجاز مخفي. استمر لتكتشفه." : "The requirement is hidden. Keep going to discover it.") : ar ? info.descAr : info.descEn}</p>
            {!unlocked && !hidden && st && st.value !== null && <div className="ach-progress"><div className="qv-track"><i style={{ width: `${pct}%` }}/></div><small>{metricValue(st.metric, st.value, lang)} / {metricValue(st.metric, st.threshold, lang)}</small></div>}
            <div className="ach-meta"><span dir="ltr">+{st?.xp ?? 0} XP</span><span className="muted">{CATEGORY_LABEL[info.category][lang]}</span>
              {unlocked && <span className="muted">{new Date(st!.unlocked_at!).toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "short", year: "numeric" })}</span>}</div>
          </div>
          {unlocked && <button className={`pin-btn ${showcase.includes(info.code) ? "on" : ""}`} disabled={busy === `pin:${info.code}`} onClick={() => togglePin(info.code)}
            aria-pressed={showcase.includes(info.code)} title={showcase.includes(info.code) ? (ar ? "إزالة من العرض" : "Remove from showcase") : (ar ? "اعرضه في ملفك" : "Showcase on profile")}>
            {showcase.includes(info.code) ? <PinOff size={15}/> : <Pin size={15}/>}</button>}
        </article>;
      })}</div>
    </>}

    {tab === "quests" && <div className="quest-columns">
      {(["daily", "weekly"] as const).map(period => <section key={period} className="glass-panel">
        <h3 className="panel-h">{period === "daily" ? <Target size={16}/> : <Swords size={16}/>}{period === "daily" ? (ar ? "مهام اليوم" : "Daily quests") : (ar ? "تحديات الأسبوع" : "Weekly challenges")}</h3>
        {progress.quests.filter(q => q.period === period).map(q => <QuestCard key={q.code} q={q} lang={lang}/>)}
        {period === "daily" && <p className="muted small">{ar ? "أنجز كل مهام اليوم لتحصل على +50 XP إضافية." : "Clear every daily quest for a +50 XP bonus."}</p>}
      </section>)}
      <section className="glass-panel span-2"><h3 className="panel-h"><Clock3 size={16}/>{ar ? "التحديات الطويلة" : "Long-term challenges"}</h3>
        <div className="ach-grid compact">{nextAchievements(progress.achievements, 6).map(st => { const info = achievementInfo(st.code)!; return <article key={st.code} className={`ach-card r-${info.rarity} locked`}>
          <AchievementBadge code={st.code} lang={lang} locked showText={false}/><div className="ach-body"><div className="ach-top"><b>{ar ? info.ar : info.en}</b><RarityTag rarity={info.rarity} lang={lang}/></div>
          <div className="ach-progress"><div className="qv-track"><i style={{ width: `${Math.min(100, ((st.value || 0) / st.threshold) * 100)}%` }}/></div><small>{metricValue(st.metric, st.value || 0, lang)} / {metricValue(st.metric, st.threshold, lang)}</small></div></div></article>; })}</div>
      </section>
    </div>}

    {tab === "collection" && <div className="collection">
      {(["title", "frame", "effect", "background", "name_effect", "layout"] as RewardKind[]).map(kind => {
        const equippedCode = progress.equipped[kind];
        return <section key={kind} className="glass-panel"><h3 className="panel-h"><Sparkles size={16}/>{KIND_LABEL[kind][lang]}</h3>
          <div className="reward-grid">{progress.rewards.filter(r => r.kind === kind).map(r => {
            const owned = Boolean(r.unlocked_at), on = equippedCode === r.code;
            const req = r.unlock_type === "level" ? (ar ? `المستوى ${r.unlock_level}` : `Level ${r.unlock_level}`) : (() => { const i = achievementInfo(r.unlock_achievement || ""); return i ? (i.secret && !states.get(i.code)?.unlocked_at ? (ar ? "إنجاز سري" : "Secret achievement") : ar ? i.ar : i.en) : ""; })();
            return <div key={r.code} className={`reward-card r-${r.rarity} ${owned ? "owned" : "locked"} ${on ? "on" : ""}`}>
              <RewardPreview kind={kind} code={r.code} lang={lang}/>
              <b>{rewardName(r.code, lang)}</b>
              <small>{owned ? <RarityTag rarity={r.rarity} lang={lang}/> : <><Lock size={11}/> {req}</>}</small>
              {owned && <button className={on ? "btn-ghost" : "btn-glow"} disabled={busy === r.code} onClick={() => run(r.code, () => equipReward(supabase!, userId, kind, on ? null : r.code))}>{on ? (ar ? "إزالة" : "Unequip") : (ar ? "استخدام" : "Equip")}</button>}
            </div>;
          })}</div></section>;
      })}
      <p className="muted small">{ar ? `${REWARDS.length} عنصراً قابلاً للفتح عبر المستويات والإنجازات الحقيقية.` : `${REWARDS.length} items unlock through real levels and achievements.`}</p>
    </div>}

    {tab === "history" && <section className="glass-panel">
      {progress.recent.length ? <ul className="history-list">{progress.recent.map(e => { const d = describeEvent(e, lang); return <li key={e.id} className={`tone-${d.tone}`}>
        <span className="h-icon"><d.icon size={16}/></span><div><b>{d.title}</b><small>{d.sub}</small></div>
        <span className="h-xp" dir="ltr">{e.xp > 0 ? `+${e.xp} XP` : ""}</span><time>{new Date(e.created_at).toLocaleString(ar ? "ar" : "en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time></li>; })}</ul>
        : <div className="game-empty small"><Trophy size={24}/><h3>{ar ? "لا مكافآت بعد" : "No rewards yet"}</h3><p>{ar ? "أكمل جلسة تركيز لتبدأ رحلتك." : "Complete a focus session to start your journey."}</p></div>}
    </section>}
  </div>;
}

/** Small visual sample of a cosmetic. */
export function RewardPreview({ kind, code, lang }: { kind: RewardKind; code: string; lang: Language }) {
  if (kind === "frame") return <Avatar name="H" size={46} frame={code}/>;
  if (kind === "effect") return <Avatar name="H" size={46} effect={code}/>;
  if (kind === "background") return <span className={`bg-swatch ${code}`}/>;
  if (kind === "name_effect") return <span className={`name-sample ${code}`}>{lang === "ar" ? "هَمّة" : "Hama"}</span>;
  if (kind === "title") return <TitleTag code={code} lang={lang}/>;
  return <span className={`layout-sample ${code}`}><i/><i/><i/></span>;
}
