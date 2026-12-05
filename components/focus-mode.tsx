"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Clock3, Share2, Coffee, Crown, Flame, Home, LogOut, Maximize2, Target, X, Pause, Play, RotateCcw, SkipForward, Sparkles, Square, Volume2, VolumeX } from "lucide-react";
import { Language } from "@/lib/i18n";
import { TimerMode, TimerState } from "@/lib/timer";
import { EnvironmentId, environmentsUnlockedBetween, formatDuration, levelProgress, unlockedEnvironments, ENVIRONMENTS, xpForSession } from "@/lib/progress";
import { AmbientKind, AmbientPlayer } from "@/lib/ambient";
import { MAX_FOCUS_MINUTES, MIN_FOCUS_MINUTES, parseMinutes } from "@/lib/focus-input";
import { Task, TaskCategory } from "@/lib/hama-data";
import { AchievementBadge, LevelBadge, Slogan, XpBar } from "@/components/game-ui";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { describeEvent } from "@/components/achievements-page";
import { rewardName } from "@/lib/rewards";
import { earnedForSession, GalaxyKind, GALAXY_KIND_KEY, isKindUnlocked, kindInfo, kindsUnlockedBetween, readGalaxyKind } from "@/lib/galaxy";
import { FormingBody, KindIcon, KindPicker } from "@/components/galaxy";
import { ShareCardDialog } from "@/components/share-card";

export interface CompletionResult {
  xp: number; level: number; previous_level: number; total_xp: number; streak: number;
  achievements: string[]; task_id: string | null; task_sessions: number; today_seconds: number;
  duration_seconds: number;
  events?: import("@/lib/progression-data").RewardEvent[]; previous_total_xp?: number;
}
export interface Completion { duration: number; taskId: string | null; result: CompletionResult | null; pending: boolean; failed: boolean; local?: boolean }

export const DAILY_GOAL_SECONDS = 3600;

const ENV_NAMES: Record<EnvironmentId, { ar: string; en: string }> = {
  night: { ar: "وادي الليل", en: "Night Valley" }, aurora: { ar: "الشفق", en: "Aurora" },
  dusk: { ar: "الغسق", en: "Ember Dusk" }, nebula: { ar: "السديم", en: "Nebula" },
};
const MOTTOS = {
  ar: ["خطوة صغيرة، ثم أخرى.", "النجمة ترتفع بصبرك.", "هنا والآن فقط.", "همّتك تبني مجرتك."],
  en: ["One small step, then another.", "Your patience lifts the star.", "Only here, only now.", "Your resolve builds your galaxy."],
};
const SOUND_LABELS: Record<AmbientKind, { ar: string; en: string }> = {
  off: { ar: "صامت", en: "Silent" }, rain: { ar: "مطر", en: "Rain" }, wind: { ar: "رياح", en: "Wind" }, fire: { ar: "نار المخيم", en: "Campfire" },
};

const readPref = <T,>(key: string, fallback: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
};

// Arc geometry in a 600×600 sky: the star climbs a quarter-ellipse from the
// horizon (left) to the zenith. Progress maps linearly to angle.
const ARC = { cx: 300, cy: 470, rx: 230, ry: 360 };
const arcPoint = (p: number) => {
  const theta = Math.PI - (Math.PI / 2) * p;
  return { x: ARC.cx + ARC.rx * Math.cos(theta), y: ARC.cy - ARC.ry * Math.sin(theta) };
};
const ARC_PATH = `M ${ARC.cx - ARC.rx} ${ARC.cy} A ${ARC.rx} ${ARC.ry} 0 0 1 ${ARC.cx} ${ARC.cy - ARC.ry}`;

export interface TodayStats { seconds: number; sessions: number; xp: number; streak: number; week: { name: string; v: number }[] }

export function FocusMode({ lang, timer, time, durations, level, totalXp, today, tasks, taskId, onSelectTask, onToggle, onEnd, onSkip, onExit, onSetFocusMinutes,
  completion, onSummaryAction, onCompleteTask, shareName = null, premium = false, categories = [] }: {
  lang: Language; timer: TimerState; time: string; durations: Record<TimerMode, number>; level: number; totalXp: number; today: TodayStats;
  tasks: Task[]; taskId: string | null; onSelectTask: (id: string | null) => void;
  onToggle: () => void; onEnd: () => void; onSkip: () => void; onExit: () => void; onSetFocusMinutes: (m: number) => void;
  completion: Completion | null; onSummaryAction: (action: "again" | "break" | "home") => void; onCompleteTask: (task: Task) => void; shareName?: string | null; premium?: boolean; categories?: TaskCategory[];
}) {
  const ar = lang === "ar";
  const unlocked = unlockedEnvironments(level);
  const [envPref, setEnvPref] = useState<EnvironmentId>(() => readPref<EnvironmentId>("hama.focus.env", "night"));
  const env: EnvironmentId = unlocked.includes(envPref) ? envPref : "night";
  const [sound, setSound] = useState<AmbientKind>(() => readPref<AmbientKind>("hama.focus.sound", "off"));
  const [volume, setVolume] = useState(() => readPref("hama.focus.volume", 0.6));
  const [soundOpen, setSoundOpen] = useState(false);
  // Remember the raw choice; show it only once the level allows it (the level may still be loading).
  const [savedKind, setSavedKind] = useState<GalaxyKind>(() => readGalaxyKind(Number.MAX_SAFE_INTEGER));
  const galaxyKind: GalaxyKind = isKindUnlocked(savedKind, level, premium) ? savedKind : "star";
  const pickKind = (k: GalaxyKind) => { setSavedKind(k); try { localStorage.setItem(GALAXY_KIND_KEY, k); } catch {} };
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const player = useRef<AmbientPlayer | null>(null);
  const soundRef = useRef(sound);
  useEffect(() => { soundRef.current = sound; }, [sound]);

  const isFocus = timer.mode === "focus";
  const state = timer.status === "running" ? "running" : timer.status === "paused" ? "paused" : timer.status === "completed" ? "completed" : "idle";
  const progress = timer.duration ? Math.min(1, Math.max(0, 1 - timer.remaining / timer.duration)) : 0;
  const star = arcPoint(state === "completed" ? 1 : progress);
  const task = tasks.find(t => t.id === taskId) || null;
  const openTasks = tasks.filter(t => !t.done || t.id === taskId);
  // The task's list (category) is shown next to its name.
  const withList = (t: Task) => { const c = categories.find(x => x.id === t.categoryId); return c ? `${t.title}  ·  ${c.name}` : t.title; };
  const [mottoIndex] = useState(() => Math.floor(Math.random() * MOTTOS.en.length));
  const motto = MOTTOS[lang][mottoIndex];
  const modeLabel = isFocus ? (ar ? "جلسة تركيز" : "Focus session") : timer.mode === "shortBreak" ? (ar ? "استراحة قصيرة" : "Short break") : (ar ? "استراحة طويلة" : "Long break");

  useEffect(() => { try { localStorage.setItem("hama.focus.env", JSON.stringify(envPref)); } catch {} }, [envPref]);
  useEffect(() => { try { localStorage.setItem("hama.focus.sound", JSON.stringify(sound)); localStorage.setItem("hama.focus.volume", JSON.stringify(volume)); } catch {} }, [sound, volume]);

  // Ambient sound follows the timer: full while running, soft while paused, off otherwise.
  useEffect(() => {
    player.current ??= new AmbientPlayer();
    const active = sound !== "off" && (state === "running" || state === "paused");
    if (active) player.current.play(sound, state === "paused" ? volume * 0.3 : volume);
    else player.current.stop();
  }, [sound, volume, state]);
  useEffect(() => () => player.current?.dispose(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "Escape") { if (statsOpen) setStatsOpen(false); else if (confirmEnd) setConfirmEnd(false); else if (soundOpen) setSoundOpen(false); else onExit(); }
      if (e.key.toLowerCase() === "m") {
        if (soundRef.current === "off") setSound(readPref<AmbientKind>("hama.focus.lastSound", "rain"));
        else { try { localStorage.setItem("hama.focus.lastSound", JSON.stringify(soundRef.current)); } catch {} setSound("off"); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit, confirmEnd, soundOpen, statsOpen]);

  const showSummary = completion && isFocus && state === "completed";

  return <div className={`focus-world env-${env} fm-${state} ${isFocus ? "" : "fm-break"}`} style={{ ["--p" as string]: progress }} role="region" aria-label={ar ? "وضع التركيز" : "Focus Mode"}>
    <div className="fw-sky"/>
    <div className="fw-aurora"/>
    <div className="fw-stars"/>
    <div className="fw-light"/>
    <svg className="fw-arc" viewBox="0 0 600 600" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      <defs>
        <radialGradient id="fw-star-glow"><stop offset="0" stopColor="var(--fw-star)" stopOpacity=".95"/><stop offset=".35" stopColor="var(--fw-star)" stopOpacity=".35"/><stop offset="1" stopColor="var(--fw-star)" stopOpacity="0"/></radialGradient>
      </defs>
      <path d={ARC_PATH} className="fw-arc-track" pathLength={1}/>
      <path d={ARC_PATH} className="fw-arc-fill" pathLength={1} style={{ strokeDashoffset: 1 - (state === "completed" ? 1 : progress) }}/>
      {[0.25, 0.5, 0.75].map(m => { const pt = arcPoint(m); return <circle key={m} cx={pt.x} cy={pt.y} r={4} className={progress >= m || state === "completed" ? "fw-mark lit" : "fw-mark"}/>; })}
      <g className="fw-star" style={{ transform: `translate(${star.x}px, ${star.y}px)` }}>
        <circle r={70 + progress * 50} fill="url(#fw-star-glow)" className="fw-star-halo"/>
        <g className="fw-star-rays">{Array.from({ length: 8 }, (_, i) => <line key={i} x1={0} y1={-18} x2={0} y2={-54} transform={`rotate(${i * 45})`}/>)}</g>
        <path className="fw-star-core" d="M0 -16 L4 -4 L16 0 L4 4 L0 16 L-4 4 L-16 0 L-4 -4 Z"/>
      </g>
    </svg>
    <div className="fw-land" aria-hidden="true">
      <svg viewBox="0 0 1440 400" preserveAspectRatio="xMidYMax slice">
        <path className="fw-ridge far" d="M0 250 L140 170 L260 220 L400 120 L560 210 L700 150 L860 230 L1000 130 L1160 200 L1300 150 L1440 210 V400 H0Z"/>
        <path className="fw-ridge mid" d="M0 300 L180 230 L330 280 L480 210 L640 290 L820 240 L980 300 L1140 230 L1300 280 L1440 250 V400 H0Z"/>
        <path className="fw-ridge near" d="M0 340 Q 360 300 720 330 T 1440 320 V400 H0Z"/>
        <g className="fw-camp" transform="translate(720 322)"><path className="fw-tent" d="M-34 0 L0 -40 L34 0Z"/><circle className="fw-fire" cx={52} cy={-6} r={6}/></g>
      </svg>
      <div className="fw-fireflies">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }}/>)}</div>
    </div>

    <header className="fw-top">
      <div className="fw-level"><LevelBadge level={level}/><XpBar xp={totalXp} lang={lang} compact/></div>
      <div className="fw-top-actions">
        {unlocked.length > 1 && <div className="fw-envs" role="radiogroup" aria-label={ar ? "البيئة" : "Environment"}>
          {ENVIRONMENTS.map(e => <button key={e.id} role="radio" aria-checked={env === e.id} disabled={!unlocked.includes(e.id)} className={`fw-env-dot env-${e.id} ${env === e.id ? "on" : ""}`}
            title={unlocked.includes(e.id) ? ENV_NAMES[e.id][lang] : (ar ? `يُفتح في المستوى ${e.level}` : `Unlocks at level ${e.level}`)} onClick={() => setEnvPref(e.id)}/>)}
        </div>}
        <div className="fw-sound">
          <button className="fw-icon" onClick={() => setSoundOpen(v => !v)} aria-expanded={soundOpen} aria-label={ar ? "الصوت المحيط" : "Ambient sound"}>{sound === "off" ? <VolumeX size={18}/> : <Volume2 size={18}/>}</button>
          {soundOpen && <div className="fw-sound-panel">
            {(Object.keys(SOUND_LABELS) as AmbientKind[]).map(k => <button key={k} className={sound === k ? "on" : ""} onClick={() => setSound(k)}>{SOUND_LABELS[k][lang]}</button>)}
            <label><span>{ar ? "الصوت" : "Volume"}</span><input type="range" min={0} max={1} step={0.05} value={volume} onChange={e => setVolume(Number(e.target.value))}/></label>
          </div>}
        </div>
        <button className="fw-icon" onClick={onExit} aria-label={ar ? "الخروج من وضع التركيز" : "Exit Focus Mode"} title={ar ? "خروج (Esc)" : "Exit (Esc)"}><LogOut size={18}/></button>
      </div>
    </header>

    {!showSummary && <TodayPanel lang={lang} today={today} compact={state === "running"} onOpen={() => setStatsOpen(true)}/>}
    {statsOpen && !showSummary && <StatsOverlay premium={premium} lang={lang} today={today} level={level} totalXp={totalXp} shareName={shareName} onClose={() => setStatsOpen(false)}/>}
    {!showSummary && <main className="fw-center">
      <p className="fw-mode"><span className="fw-pulse"/>{modeLabel}{state === "paused" && <b className="fw-paused-tag">{ar ? "متوقف مؤقتاً" : "Paused"}</b>}</p>
      {isFocus && (state === "running" || state === "paused") && <FormingBody kind={galaxyKind} progress={progress} lang={lang} paused={state === "paused"}/>}
      <div className="fw-time" aria-live="off">{time}</div>
      {isFocus && task && state !== "idle" && <p className="fw-task"><Flame size={14}/>{withList(task)}</p>}
      {state === "idle" && isFocus && <Slogan size="sm" lang={lang} showTranslation={false} className="fw-slogan"/>}
      {state === "idle" && isFocus && <div className="fw-setup">
        <label className="fw-task-pick"><span>{ar ? "على ماذا ستعمل؟" : "What will you work on?"}</span>
          <select value={taskId || ""} onChange={e => onSelectTask(e.target.value || null)}>
            <option value="">{ar ? "بدون مهمة محددة" : "No specific task"}</option>
            {openTasks.map(t => <option key={t.id} value={t.id}>{withList(t)}</option>)}
          </select>
        </label>
        <DurationPicker lang={lang} minutes={durations.focus} onChange={onSetFocusMinutes}/>
        <KindPicker lang={lang} level={level} value={galaxyKind} onChange={pickKind} premium={premium}/>
        <p className="fw-reward-hint"><Sparkles size={13}/>{xpForSession(durations.focus * 60) > 0 ? (ar ? `+${xpForSession(durations.focus * 60)} XP عند الإكمال` : `+${xpForSession(durations.focus * 60)} XP on completion`) : (ar ? "الجلسات من 5 دقائق فأكثر تمنح XP" : "Sessions of 5+ minutes earn XP")}</p>
      </div>}
      {state !== "idle" && state !== "completed" && <p className="fw-motto">{state === "paused" ? (ar ? "النجمة تنتظرك." : "The star is waiting for you.") : motto}</p>}
      {state === "completed" && !isFocus && <p className="fw-motto">{ar ? "انتهت الاستراحة. مستعد للصعود التالي؟" : "Break's over. Ready for the next ascent?"}</p>}

      <div className="fw-controls">
        {state === "completed" && !isFocus
          ? <button className="fw-main" onClick={onSkip}><Play size={20}/>{ar ? "ابدأ التركيز" : "Start focus"}</button>
          : <button className="fw-main" onClick={onToggle} aria-keyshortcuts="Space">{state === "running" ? <><Pause size={20}/>{ar ? "إيقاف مؤقت" : "Pause"}</> : state === "paused" ? <><Play size={20}/>{ar ? "استمرار" : "Resume"}</> : <><Play size={20}/>{isFocus ? (ar ? "ابدأ الصعود" : "Begin ascent") : (ar ? "ابدأ الاستراحة" : "Start break")}</>}</button>}
        {(state === "running" || state === "paused") && <button className="fw-ghost" onClick={() => setConfirmEnd(true)}><Square size={15}/>{ar ? "إنهاء الجلسة" : "End session"}</button>}
        {!isFocus && state !== "completed" && <button className="fw-ghost" onClick={onSkip}><SkipForward size={15}/>{ar ? "تخطي الاستراحة" : "Skip break"}</button>}
      </div>
      <p className="fw-keys">{ar ? "مسافة: تشغيل/إيقاف · M: الصوت · Esc: خروج" : "Space: start/pause · M: sound · Esc: exit"}</p>
    </main>}

    {confirmEnd && <div className="fw-confirm" role="alertdialog" aria-label={ar ? "إنهاء الجلسة" : "End session"}>
      <p>{ar ? "إنهاء الجلسة الآن؟ لن تُحتسب ولن تحصل على XP." : "End this session now? It won't count and earns no XP."}</p>
      <div><button className="fw-ghost" onClick={() => setConfirmEnd(false)}>{ar ? "متابعة التركيز" : "Keep focusing"}</button>
        <button className="fw-danger" onClick={() => { setConfirmEnd(false); onEnd(); }}><RotateCcw size={15}/>{ar ? "إنهاء" : "End"}</button></div>
    </div>}

    {showSummary && <SessionSummary lang={lang} completion={completion} task={tasks.find(t => t.id === completion.taskId) || null} onAction={onSummaryAction} onCompleteTask={onCompleteTask} immersive/>}
  </div>;
}

// ---------------------------------------------------------------- summary

function useCountUp(target: number, run: boolean) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!run) return;
    let frame = 0; const start = performance.now();
    const step = (now: number) => { const t = Math.min(1, (now - start) / 900); setValue(Math.round(target * (1 - Math.pow(1 - t, 3)))); if (t < 1) frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, run]);
  return value;
}

export function SessionSummary({ lang, completion, task, onAction, onCompleteTask, immersive }: {
  lang: Language; completion: Completion; task: Task | null; onAction: (a: "again" | "break" | "home") => void; onCompleteTask: (task: Task) => void; immersive?: boolean;
}) {
  const ar = lang === "ar";
  const r = completion.result;
  const xp = useCountUp(r?.xp || 0, Boolean(r));
  const leveledUp = r ? r.level > r.previous_level : false;
  const newEnvs = r ? environmentsUnlockedBetween(r.previous_level, r.level) : [];
  const events = r?.events || [];
  const XP_KINDS = ["focus", "streak", "group", "task", "quest", "quest_clear", "achievement"] as const;
  const breakdown = XP_KINDS.map(kind => ({ kind, xp: events.filter(e => e.kind === kind).reduce((sum, e) => sum + e.xp, 0) })).filter(b => b.xp > 0);
  const questsDone = events.filter(e => e.kind === "quest" || e.kind === "quest_clear");
  const unlocks = events.filter(e => e.kind === "unlock");
  const BREAKDOWN_LABEL: Record<(typeof XP_KINDS)[number], { ar: string; en: string }> = {
    focus: { ar: "التركيز", en: "Focus" }, streak: { ar: "السلسلة", en: "Streak" }, group: { ar: "جماعي", en: "Group" }, task: { ar: "مهمة", en: "Task" },
    quest: { ar: "مهام", en: "Quests" }, quest_clear: { ar: "إنجاز اليوم", en: "Daily clear" }, achievement: { ar: "إنجازات", en: "Achievements" },
  };
  const [bodyKind] = useState(() => readGalaxyKind(r?.previous_level ?? 1));
  const newKinds = r ? kindsUnlockedBetween(r.previous_level, r.level) : [];
  const today = r?.today_seconds ?? 0;
  const lp = r ? levelProgress(r.total_xp) : null;

  return <section className={`session-summary ${immersive ? "immersive" : "overlay"} ${leveledUp ? "leveled" : ""}`} role="dialog" aria-label={ar ? "ملخص الجلسة" : "Session summary"}>
    <div className="ss-burst" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }}/>)}</div>
    {leveledUp && r && <div className="ss-levelup"><span>{ar ? "ارتقيت!" : "Level up!"}</span><LevelBadge level={r.level} large/><small>{ar ? `وصلت إلى المستوى ${r.level}` : `You reached level ${r.level}`}</small></div>}
    <p className="ss-kicker">{ar ? "اكتمل الصعود" : "Ascent complete"}</p>
    <h2>{formatDuration(completion.duration, lang)} <span>{ar ? "من التركيز" : "of focus"}</span></h2>

    {completion.pending && <p className="ss-note">{ar ? "جارٍ حفظ جلستك…" : "Saving your session…"}</p>}
    {completion.failed && <p className="ss-note error">{ar ? "تعذّر حفظ هذه الجلسة في حسابك، لذلك لم تُحتسب." : "This session couldn't be saved to your account, so it didn't count."}</p>}
    {completion.local && <p className="ss-note">{ar ? "وضع محلي: الجلسة محفوظة في هذا المتصفح فقط." : "Local mode: saved in this browser only."}</p>}

    {r && !completion.local && <div className="ss-galaxy"><KindIcon kind={bodyKind} size={56}/><div><small>{ar ? "أُضيف إلى مجرتك" : "Added to your galaxy"}</small><b>{kindInfo(bodyKind)[lang]}</b></div></div>}
    {r && !completion.local && earnedForSession(r.duration_seconds || completion.duration, r.today_seconds, r.streak).map(k => <div key={k} className={`ss-galaxy ss-earned ${k}`}>
      <KindIcon kind={k} size={k === "magnetar" ? 76 : 60}/><div><small>{ar ? "مكافأة إنجاز!" : "Achievement bonus!"}</small><b>{kindInfo(k)[lang]}</b><small>{ar ? kindInfo(k).earned!.ar : kindInfo(k).earned!.en}</small></div></div>)}
    {r && <>
      <div className="ss-xp" dir="ltr"><Sparkles size={18}/><b>+{xp}</b><span>XP</span></div>
      {breakdown.length > 1 && <div className="ss-breakdown">{breakdown.map(b => <span key={b.kind}>{BREAKDOWN_LABEL[b.kind][lang]} <b dir="ltr">+{b.xp}</b></span>)}</div>}
      {r.xp === 0 && <p className="ss-note">{ar ? "الجلسات الأقصر من 5 دقائق لا تمنح XP." : "Sessions under 5 minutes don't earn XP."}</p>}
      {lp && <div className="ss-level"><LevelBadge level={lp.level}/><XpBar xp={r.total_xp} lang={lang}/></div>}
      <div className="ss-stats">
        <div><small>{ar ? "هدف اليوم" : "Today's goal"}</small><div className="ss-goal"><i style={{ width: `${Math.min(100, today / DAILY_GOAL_SECONDS * 100)}%` }}/></div><b>{formatDuration(today, lang)} {ar ? "من" : "/"} {formatDuration(DAILY_GOAL_SECONDS, lang)}</b></div>
        <div><small>{ar ? "السلسلة" : "Streak"}</small><b className="ss-streak"><Flame size={15}/>{r.streak} {ar ? (r.streak === 1 ? "يوم" : "أيام") : (r.streak === 1 ? "day" : "days")}</b></div>
        {task && <div><small>{ar ? "المهمة" : "Task"}</small><b>{task.title}</b><span className="ss-task-meta">{ar ? `${r.task_sessions} جلسة على هذه المهمة` : `${r.task_sessions} session${r.task_sessions === 1 ? "" : "s"} on this task`}</span>
          {!task.done && <button className="ss-task-done" onClick={() => onCompleteTask(task)}><Check size={14}/>{ar ? "تمت المهمة" : "Mark done"}</button>}</div>}
      </div>
      {(r.achievements.length > 0 || newEnvs.length > 0 || newKinds.length > 0 || questsDone.length > 0 || unlocks.length > 0) && <div className="ss-rewards">
        <h3>{ar ? "مكافآت جديدة" : "New rewards"}</h3>
        <div>
          {r.achievements.map(code => <AchievementBadge key={code} code={code} lang={lang}/>)}
          {questsDone.map(e => { const d = describeEvent(e, lang); return <div key={e.id} className="ss-unlock"><d.icon size={18}/><div><strong>{d.title}</strong><small>{d.sub} · <span dir="ltr">+{e.xp} XP</span></small></div></div>; })}
          {unlocks.map(e => <div key={e.id} className={`ss-unlock r-${String(e.data.rarity || "common")}`}><Sparkles size={18}/><div><strong>{rewardName(e.key, lang)}</strong><small>{ar ? "مكافأة جديدة في مجموعتك" : "New in your collection"}</small></div></div>)}
          {newEnvs.map(id => <div key={id} className="ss-unlock"><span className={`fw-env-dot env-${id} on`}/><div><strong>{ENV_NAMES[id][lang]}</strong><small>{ar ? "بيئة تركيز جديدة" : "New focus environment"}</small></div></div>)}
          {newKinds.map(k => <div key={k} className="ss-unlock"><KindIcon kind={k} size={28}/><div><strong>{kindInfo(k)[lang]}</strong><small>{ar ? "جرم جديد لمجرتك" : "New galaxy body unlocked"}</small></div></div>)}
        </div>
      </div>}
    </>}

    <div className="ss-actions">
      <button className="fw-main" onClick={() => onAction("again")}><Play size={17}/>{ar ? "جلسة أخرى" : "Focus again"}</button>
      <button className="fw-ghost" onClick={() => onAction("break")}><Coffee size={16}/>{ar ? "خذ استراحة" : "Take a break"}</button>
      <button className="fw-ghost" onClick={() => onAction("home")}><Home size={16}/>{ar ? "الرئيسية" : "Dashboard"}</button>
    </div>
  </section>;
}

// ---------------------------------------------------------------- today panel & duration picker

const PRESETS = [15, 25, 45, 60, 90];
function DurationPicker({ lang, minutes, onChange }: { lang: Language; minutes: number; onChange: (m: number) => void }) {
  const ar = lang === "ar";
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(minutes);
  const parsed = draft === null ? minutes : parseMinutes(draft);
  const commit = () => { if (draft === null) return; if (parsed !== null) onChange(parsed); setDraft(null); };
  return <div className="fw-duration-picker">
    <div className={`fw-duration ${draft !== null && parsed === null ? "invalid" : ""}`} role="group" aria-label={ar ? "مدة التركيز" : "Focus duration"}>
      <button onClick={() => onChange(Math.max(MIN_FOCUS_MINUTES, minutes - 5))} aria-label={ar ? "إنقاص 5 دقائق" : "5 minutes less"}>−</button>
      <label className="fw-minutes">
        <input type="text" inputMode="numeric" value={value} maxLength={3} dir="ltr"
          onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === "Enter") { commit(); (e.target as HTMLInputElement).blur(); } if (e.key === "Escape") setDraft(null); e.stopPropagation(); }}
          aria-label={ar ? "عدد دقائق الجلسة" : "Session length in minutes"}/>
        <span>{ar ? "دقيقة" : "min"}</span>
      </label>
      <button onClick={() => onChange(Math.min(MAX_FOCUS_MINUTES, minutes + 5))} aria-label={ar ? "زيادة 5 دقائق" : "5 minutes more"}>+</button>
    </div>
    <div className="fw-presets">{PRESETS.map(p => <button key={p} className={p === minutes && draft === null ? "on" : ""} onClick={() => { setDraft(null); onChange(p); }}>{p}</button>)}</div>
    {draft !== null && parsed === null && <p className="fw-duration-error" role="alert">{ar ? "اكتب رقماً من 1 إلى 180" : "Enter a number from 1 to 180"}</p>}
  </div>;
}

function TodayPanel({ lang, today, compact, onOpen }: { lang: Language; today: TodayStats; compact: boolean; onOpen: () => void }) {
  const ar = lang === "ar";
  const goalPct = Math.min(100, (today.seconds / DAILY_GOAL_SECONDS) * 100);
  const n = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  return <button type="button" className={`fw-today ${compact ? "compact" : ""}`} onClick={onOpen} aria-label={ar ? "إحصاءات اليوم: اضغط لعرض التفاصيل" : "Today's stats: open details"}>
    <h3>{ar ? "اليوم" : "Today"}<Maximize2 size={13} className="fw-today-open"/></h3>
    <div className="fw-today-stats">
      <div><Clock3 size={15}/><b>{formatDuration(today.seconds, lang)}</b><small>{ar ? "تركيز" : "focused"}</small></div>
      <div><Target size={15}/><b>{n(today.sessions)}</b><small>{ar ? (today.sessions === 1 ? "جلسة" : "جلسات") : today.sessions === 1 ? "session" : "sessions"}</small></div>
      <div><Sparkles size={15}/><b dir="ltr">+{n(today.xp)}</b><small>XP</small></div>
    </div>
    <div className="fw-today-goal"><div className="fw-goal-track"><i style={{ width: `${goalPct}%` }}/></div>
      <small>{ar ? `هدف اليوم: ${Math.round(goalPct)}٪ من ساعة` : `Daily goal: ${Math.round(goalPct)}% of 1h`}</small></div>
    {today.streak > 0 && <p className="fw-today-streak"><Flame size={14}/>{ar ? `${n(today.streak)} يوم متتالي` : `${today.streak}-day streak`}</p>}
  </button>;
}

/** Full statistics view opened from the Today card. */
function StatsOverlay({ lang, today, level, totalXp, shareName, onClose, premium }: { lang: Language; today: TodayStats; level: number; totalXp: number; shareName: string | null; onClose: () => void; premium: boolean }) {
  const [sharing, setSharing] = useState(false);
  const ar = lang === "ar";
  const n = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  const pct = Math.min(1, today.seconds / DAILY_GOAL_SECONDS);
  const totalMinutes = Math.floor(today.seconds / 60), hours = Math.floor(totalMinutes / 60), minutes = totalMinutes % 60;
  const weekMinutes = today.week.reduce((sum, d) => sum + d.v, 0);
  const activeDays = today.week.filter(d => d.v > 0).length;
  const best = today.week.reduce((b, d) => (d.v > b.v ? d : b), today.week[0] || { name: "", v: 0 });
  const R = 54, C = 2 * Math.PI * R;
  return <div className="fw-stats-veil" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="fw-stats" role="dialog" aria-modal="true" aria-label={ar ? "إحصاءاتك" : "Your statistics"}>
      <button className="fw-icon fw-stats-close" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"}><X size={18}/></button>
      <button className="fw-share-btn" onClick={() => setSharing(true)}><Share2 size={15}/>{ar ? "شارك كصورة" : "Share as image"}</button>
      {sharing && <ShareCardDialog premium={premium} lang={lang} onClose={() => setSharing(false)} stats={{ seconds: today.seconds, sessions: today.sessions, xp: today.xp, streak: today.streak, level, week: today.week, name: shareName }}/>}
      <Slogan size="lg" lang={lang} className="fw-stats-slogan"/>
      <div className="fw-stats-top">
        <div className="fw-goal-ring" role="img" aria-label={ar ? `إجمالي التركيز اليوم: ${n(hours)} ساعة و${n(minutes)} دقيقة` : `Total focus today: ${hours} hours ${minutes} minutes`}>
          <svg viewBox="0 0 128 128"><circle cx="64" cy="64" r={R} className="ring-bg"/><circle cx="64" cy="64" r={R} className="ring-fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - pct) }}/></svg>
          <div>
            <b className="ring-time">{ar ? <>{n(hours)}<i>س</i> {n(minutes)}<i>د</i></> : <>{hours}<i>h</i> {minutes}<i>m</i></>}</b>
            <small>{ar ? "إجمالي التركيز اليوم" : "total focus today"}</small>
          </div>
        </div>
        <div className="fw-stats-tiles">
          <div><Target size={18}/><b>{n(today.sessions)}</b><small>{ar ? "جلسات اليوم" : "sessions today"}</small></div>
          <div><Sparkles size={18}/><b dir="ltr">+{n(today.xp)}</b><small>{ar ? "XP اليوم" : "XP today"}</small></div>
          <div className="streak"><Flame size={18}/><b>{n(today.streak)}</b><small>{ar ? "يوم متتالي" : "day streak"}</small></div>
          <div className="lvl"><Crown size={18}/><b>{n(level)}</b><small>{ar ? "المستوى" : "level"}</small></div>
        </div>
      </div>
      <XpBar xp={totalXp} lang={lang}/>
      <div className="fw-stats-chart-head"><h3>{ar ? "آخر 7 أيام" : "Last 7 days"}</h3>
        <span>{ar ? `${formatDuration(weekMinutes * 60, lang)} · ${n(activeDays)} من 7 أيام نشطة` : `${formatDuration(weekMinutes * 60, lang)} · ${activeDays}/7 active days`}</span></div>
      <div className="fw-stats-chart" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={today.week} margin={{ top: 18, right: 4, left: 4, bottom: 0 }}>
            <defs><linearGradient id="fwBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe7a8"/><stop offset="1" stopColor="#7aa2ff"/></linearGradient></defs>
            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#9aa3c4", fontSize: 12 }}/>
            <Tooltip cursor={{ fill: "rgba(255,255,255,.05)" }} contentStyle={{ background: "#0c1230", border: "1px solid rgba(255,255,255,.12)", borderRadius: 12, color: "#eef1fb" }}
              formatter={v => [formatDuration(Number(v) * 60, lang), ar ? "تركيز" : "Focus"]}/>
            <Bar dataKey="v" radius={[8, 8, 3, 3]} label={{ position: "top", fill: "#cfd5ee", fontSize: 11, formatter: (v: unknown) => (Number(v) > 0 ? `${v}` : "") }}>
              {today.week.map((d, i) => <Cell key={i} fill={i === today.week.length - 1 ? "url(#fwBar)" : "rgba(122,162,255,.55)"}/>)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {best && best.v > 0 && <p className="fw-stats-note">{ar ? `أفضل يوم هذا الأسبوع: ${best.name} (${formatDuration(best.v * 60, lang)})` : `Best day this week: ${best.name} (${formatDuration(best.v * 60, lang)})`}</p>}
    </section>
  </div>;
}
