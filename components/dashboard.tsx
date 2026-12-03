"use client";

import { useEffect, useState } from "react";
import { Award, Check, ChevronLeft, ChevronRight, CirclePlus, Flame, Orbit, Play, Sparkles, Swords, Target, Trophy, Users } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { TimerState } from "@/lib/timer";
import { formatDuration, levelProgress, levelTitle, minutesOnDay, Stats, streakDays, weekChart } from "@/lib/progress";
import { Task } from "@/lib/hama-data";
import { FriendEntry, friendsOverview, FullProfile } from "@/lib/social-data";
import { AchievementBadge, Avatar, displayName, LevelBadge, ProfileLink, Slogan, TitleTag, useNav, XpBar } from "@/components/game-ui";
import { GalaxyMini } from "@/components/galaxy";
import { describeEvent, metricValue, nextAchievements, QuestCard } from "@/components/achievements-page";
import { achievementInfo } from "@/lib/achievements";
import { LeaderboardPage } from "@/components/community-pages";
import { DAILY_GOAL_SECONDS } from "@/components/focus-mode";

const sameDay = (iso: string | null, day = new Date()) => !!iso && new Date(iso).toDateString() === day.toDateString();

export function Dashboard({ lang, me, progress, stats, statsLoading, timer, time, userId, tasks, onAdd, onToggleTask, onEnterFocus }: {
  lang: Language; me: FullProfile | null; progress: import("@/lib/progression-data").Progress | null; stats: Stats; statsLoading: boolean; timer: TimerState; time: string; userId: string | null;
  tasks: Task[]; onAdd: (title: string) => void; onToggleTask: (task: Task) => void; onEnterFocus: () => void;
}) {
  const ar = lang === "ar";
  const { go } = useNav();
  const [quick, setQuick] = useState("");
  const [focusingFriends, setFocusingFriends] = useState<FriendEntry[] | null>(null);
  const Chevron = ar ? ChevronLeft : ChevronRight;

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    const load = () => friendsOverview(supabase!).then(d => { if (active) setFocusingFriends(d.friends.filter(f => f.focusing)); }).catch(() => undefined);
    void load();
    const id = setInterval(load, 120_000);
    return () => { active = false; clearInterval(id); };
  }, [userId]);

  const lp = levelProgress(stats.totalXp);
  const todaySeconds = minutesOnDay(stats.sessions, new Date()) * 60;
  const sessionsToday = stats.sessions.filter(s => sameDay(s.startedAt)).length;
  const streak = me?.stats?.current_streak ?? streakDays(stats.sessions);
  const tasksToday = tasks.filter(t => t.done && sameDay(t.completedAt)).length;
  const quests = [
    { label: ar ? "ركّز لمدة 60 دقيقة" : "Focus for 60 minutes", value: Math.floor(todaySeconds / 60), max: 60, icon: Sparkles },
    { label: ar ? "أكمل 3 جلسات" : "Complete 3 sessions", value: sessionsToday, max: 3, icon: Target },
    { label: ar ? "أنجز مهمتين" : "Finish 2 tasks", value: tasksToday, max: 2, icon: Check },
  ];
  const questsDone = quests.filter(q => q.value >= q.max).length;
  const chart = weekChart(stats.sessions, ar ? "ar" : "en");
  const add = () => { if (!quick.trim()) return; onAdd(quick); setQuick(""); };
  const timerActive = timer.status === "running" || timer.status === "paused";

  return <div className="hub">
    {/* 1. Identity: level & XP */}
    <section className={`hub-hero stage-${stats.stage}`}>
      <div className="hub-hero-bg" aria-hidden="true"><i/><i/><i/></div>
      <ProfileLink username={me?.username} className="hub-avatar" label={ar ? "ملفي الشخصي" : "My profile"}>
        <Avatar path={me?.avatar_path} glyph={me?.avatar} name={me?.username} userId={me?.id} size={84}/>
        <LevelBadge level={lp.level} large/>
      </ProfileLink>
      <div className="hub-id">
        {!progress?.equipped.title && <p>{levelTitle(lp.level, lang)}</p>}
        <h1>{ar ? `أهلاً، ${displayName(me, ar)}` : `Welcome back, ${displayName(me, ar)}`}</h1>
        {progress?.equipped.title && <TitleTag code={progress.equipped.title} lang={lang}/>}
        <Slogan size="md" lang={lang} showTranslation={false} className="hub-slogan"/>
        <XpBar xp={stats.totalXp} lang={lang}/>
      </div>
      <div className="hub-vitals">
        <div className={`vital streak ${streak > 0 ? "lit" : ""}`}><Flame size={20}/><b>{streak}</b><small>{ar ? "يوم متتالي" : "day streak"}</small></div>
        <div className="vital"><span className="ring" style={{ ["--v" as string]: Math.min(1, todaySeconds / DAILY_GOAL_SECONDS) }}><b>{Math.round(Math.min(1, todaySeconds / DAILY_GOAL_SECONDS) * 100)}%</b></span><small>{ar ? "هدف اليوم" : "Daily goal"}</small></div>
        <div className="vital"><Sparkles size={20}/><b>{statsLoading ? "…" : stats.totalXp.toLocaleString(ar ? "ar-EG" : "en-US")}</b><small>XP</small></div>
      </div>
    </section>

    <div className="hub-grid">
      {/* 2. Focus launcher */}
      <section className={`ascent-card ${timerActive ? "active" : ""}`}>
        <div className="ac-scene" aria-hidden="true"><span className="ac-star" style={{ ["--p" as string]: timer.duration ? 1 - timer.remaining / timer.duration : 0 }}/><i className="ac-ridge"/><i className="ac-ridge b"/></div>
        <div className="ac-body">
          <p>{timer.mode === "focus" ? (ar ? "الصعود" : "The Ascent") : (ar ? "استراحة" : "Rest")}</p>
          <div className="ac-time">{time}</div>
          <button className="btn-glow big" onClick={onEnterFocus} aria-keyshortcuts="F">{timerActive ? <>{ar ? "العودة إلى التركيز" : "Return to focus"}<Chevron size={18}/></> : <><Play size={18}/>{ar ? "ادخل وضع التركيز" : "Enter Focus Mode"}</>}</button>
          <small className="muted">{ar ? "اختصار: F" : "Shortcut: F"}</small>
        </div>
      </section>

      {/* 3 + 4. Daily progression & quests (server-assigned when signed in) */}
      <section className="glass-panel quests-v2">
        {progress ? <>
          <h3 className="panel-h"><Target size={16}/>{ar ? "مهام اليوم" : "Daily quests"}<span className="panel-count">{progress.quests.filter(q => q.period === "daily" && q.completed).length}/{progress.quests.filter(q => q.period === "daily").length}</span></h3>
          {progress.quests.filter(q => q.period === "daily").map(q => <QuestCard key={q.code} q={q} lang={lang}/>)}
          <h3 className="panel-h sub"><Swords size={15}/>{ar ? "تحدّي الأسبوع" : "Weekly challenge"}<button className="link-btn" onClick={() => go({ view: "achievements" })}>{ar ? "الكل" : "All"}</button></h3>
          {progress.quests.filter(q => q.period === "weekly").slice(0, 1).map(q => <QuestCard key={q.code} q={q} lang={lang}/>)}
        </> : <>
          <h3 className="panel-h"><Target size={16}/>{ar ? "مهام اليوم" : "Daily quests"}<span className="panel-count">{questsDone}/{quests.length}</span></h3>
          {quests.map(q => <div key={q.label} className={`quest-v2 ${q.value >= q.max ? "done" : ""}`}>
            <span className="qv-icon">{q.value >= q.max ? <Check size={15}/> : <q.icon size={15}/>}</span>
            <div><b>{q.label}</b><div className="qv-track"><i style={{ width: `${Math.min(100, q.value / q.max * 100)}%` }}/></div></div>
            <small>{Math.min(q.value, q.max)}/{q.max}</small>
          </div>)}
        </>}
        <p className="muted small">{ar ? `اليوم: ${formatDuration(todaySeconds, lang)} · ${sessionsToday} جلسة` : `Today: ${formatDuration(todaySeconds, lang)} · ${sessionsToday} session${sessionsToday === 1 ? "" : "s"}`}</p>
      </section>

      {/* 5. Galaxy */}
      <section className="glass-panel hub-world hub-galaxy" onClick={() => go({ view: "world" })} role="link" tabIndex={0} onKeyDown={e => { if (e.key === "Enter") go({ view: "world" }); }}>
        <h3 className="panel-h"><Orbit size={16}/>{ar ? "مجرتك" : "Your galaxy"}</h3>
        <GalaxyMini lang={lang} enabled={!!userId}/>
      </section>

      {/* 6. Friends focusing */}
      <section className="glass-panel">
        <h3 className="panel-h"><Users size={16}/>{ar ? "أصدقاء يركّزون" : "Friends focusing"}<button className="link-btn" onClick={() => go({ view: "friends" })}>{ar ? "الكل" : "All"}</button></h3>
        {!userId ? <p className="muted small">{ar ? "سجّل الدخول لرؤية أصدقائك." : "Sign in to see your friends."}</p>
          : focusingFriends === null ? <p className="muted small">…</p>
          : focusingFriends.length ? <div className="buddy-row">{focusingFriends.map(f => <ProfileLink key={f.id} username={f.username} className="focus-buddy"><Avatar path={f.avatar_path} glyph={f.avatar} name={f.username} userId={f.id} size={46}/><small>{displayName(f, ar)}</small></ProfileLink>)}</div>
          : <p className="muted small">{ar ? "لا أحد من أصدقائك يركّز الآن." : "None of your friends are focusing right now."}</p>}
      </section>

      {/* 7. Leaderboard preview */}
      <section className="glass-panel">
        <h3 className="panel-h"><Trophy size={16}/>{ar ? "متصدرو الأسبوع" : "This week's leaders"}<button className="link-btn" onClick={() => go({ view: "leaderboard" })}>{ar ? "الترتيب الكامل" : "Full board"}</button></h3>
        {userId ? <LeaderboardPage lang={lang} userId={userId} compact/> : <p className="muted small">{ar ? "سجّل الدخول للمنافسة." : "Sign in to compete."}</p>}
      </section>

      {/* 8. Tasks */}
      <section className="glass-panel hub-tasks">
        <h3 className="panel-h"><Check size={16}/>{ar ? "المهام القادمة" : "Next tasks"}<button className="link-btn" onClick={() => go({ view: "tasks" })}>{ar ? "عرض الكل" : "View all"}</button></h3>
        <div className="quick-add-v2"><CirclePlus size={17}/><input value={quick} maxLength={300} onChange={e => setQuick(e.target.value)} onKeyDown={e => { if (e.key === "Enter") add(); }} placeholder={ar ? "أضف مهمة جديدة…" : "Add a new task…"} aria-label={ar ? "مهمة جديدة" : "New task"}/></div>
        {tasks.filter(t => !t.done).length === 0 ? <p className="muted small">{ar ? "لا مهام معلّقة" : "No pending tasks"}</p>
          : tasks.filter(t => !t.done).slice(0, 4).map(task => <div className="task-v2" key={task.id}><button onClick={() => onToggleTask(task)} aria-label={task.title} aria-pressed={task.done}/><span>{task.title}</span></div>)}
      </section>

      {/* Next unlocks + recent rewards */}
      {progress && <section className="glass-panel hub-rewards">
        <h3 className="panel-h"><Award size={16}/>{ar ? "الإنجاز التالي" : "Next unlock"}<button className="link-btn" onClick={() => go({ view: "achievements" })}>{ar ? "الإنجازات" : "Achievements"}</button></h3>
        {nextAchievements(progress.achievements, 2).map(a => { const info = achievementInfo(a.code)!; return <div key={a.code} className="next-unlock">
          <AchievementBadge code={a.code} lang={lang} locked showText={false}/>
          <div><b>{ar ? info.ar : info.en}</b><div className="qv-track"><i style={{ width: `${Math.min(100, ((a.value || 0) / a.threshold) * 100)}%` }}/></div><small>{metricValue(a.metric, a.value || 0, lang)} / {metricValue(a.metric, a.threshold, lang)} · <span dir="ltr">+{a.xp} XP</span></small></div>
        </div>; })}
        <h3 className="panel-h sub"><Sparkles size={15}/>{ar ? "آخر المكافآت" : "Recent rewards"}</h3>
        {progress.recent.length ? <ul className="mini-history">{progress.recent.slice(0, 4).map(e => { const d = describeEvent(e, lang); return <li key={e.id} className={`tone-${d.tone}`}><d.icon size={14}/><span>{d.title}</span>{e.xp > 0 && <b dir="ltr">+{e.xp}</b>}</li>; })}</ul>
          : <p className="muted small">{ar ? "أكمل جلسة لتبدأ بجمع المكافآت." : "Complete a session to start collecting rewards."}</p>}
      </section>}

      {/* 9. Statistics */}
      <section className="glass-panel hub-chart">
        <h3 className="panel-h">{ar ? "آخر 7 أيام (دقائق)" : "Last 7 days (minutes)"}</h3>
        <div className="activity-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }}/><Tooltip cursor={{ fill: "rgba(255,255,255,.04)" }}/><Bar dataKey="v" name={ar ? "دقائق" : "Minutes"} fill="url(#hubGrad)" radius={[6, 6, 2, 2]}/><defs><linearGradient id="hubGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6c768"/><stop offset="1" stopColor="#7aa2ff"/></linearGradient></defs></BarChart></ResponsiveContainer></div>
      </section>
    </div>
  </div>;
}
