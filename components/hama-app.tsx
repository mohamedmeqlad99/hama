"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, CalendarDays, Check, ChevronDown, CirclePlus, Clock3, Flag, Flame, History, Home, Languages, LayoutGrid, Moon, RotateCcw, Settings, SkipForward, Sun, Target, Timer as TimerIcon, Trash2, X } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, Tooltip } from "recharts";
import { Language, t, TranslationKey } from "@/lib/i18n";
import { createTimerState, nextMode, pauseTimer, startTimer, tickTimer, TimerMode, TimerState, STORAGE_KEY } from "@/lib/timer";

interface Task { id: string; title: string; category: string; priority: "high" | "medium" | "low"; due: string; done: boolean }
interface Session { id: string; duration: number; mode: TimerMode; date: string }

const navItems: {key: TranslationKey; icon: typeof Home}[] = [
  { key: "home", icon: Home }, { key: "timer", icon: TimerIcon }, { key: "tasks", icon: Check }, { key: "goals", icon: Target },
  { key: "analytics", icon: BarChart3 }, { key: "history", icon: History }, { key: "calendar", icon: CalendarDays }, { key: "reviews", icon: LayoutGrid }, { key: "settings", icon: Settings },
];

const durations: Record<TimerMode, number> = { focus: 25, shortBreak: 5, longBreak: 15 };

export default function HamaApp() {
  const [lang, setLang] = useState<Language>(() => typeof window !== "undefined" ? (localStorage.getItem("hama.lang") as Language | null) || "ar" : "ar");
  const [theme, setTheme] = useState<"dark" | "light">(() => typeof window !== "undefined" ? (localStorage.getItem("hama.theme") as "dark" | "light" | null) || "dark" : "dark");
  const [active, setActive] = useState("home");
  const [tasks, setTasks] = useState<Task[]>(() => typeof window !== "undefined" && localStorage.getItem("hama.tasks") ? JSON.parse(localStorage.getItem("hama.tasks")!) : []);
  const [sessions, setSessions] = useState<Session[]>(() => typeof window !== "undefined" && localStorage.getItem("hama.sessions") ? JSON.parse(localStorage.getItem("hama.sessions")!) : []);
  const [quickTask, setQuickTask] = useState("");
  const [taskModal, setTaskModal] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [timer, setTimer] = useState<TimerState>(() => {
    if (typeof window === "undefined") return createTimerState(durations.focus * 60);
    const savedTimer = localStorage.getItem(STORAGE_KEY);
    return savedTimer ? tickTimer(JSON.parse(savedTimer)) : createTimerState(durations.focus * 60);
  });
  const [now, setNow] = useState<number>(0);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; document.documentElement.dataset.theme = theme; localStorage.setItem("hama.lang", lang); localStorage.setItem("hama.theme", theme); }, [lang, theme]);
  useEffect(() => { localStorage.setItem("hama.tasks", JSON.stringify(tasks)); }, [tasks]);
  useEffect(() => { localStorage.setItem("hama.sessions", JSON.stringify(sessions)); }, [sessions]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(timer)); }, [timer]);
  useEffect(() => {
    if (timer.status !== "running") return;
    const id = window.setInterval(() => {
      setTimer(v => {
        const next = tickTimer(v);
        if (v.status === "running" && next.status === "completed" && next.mode === "focus") {
          const session: Session = { id: crypto.randomUUID(), duration: durations.focus, mode: "focus", date: new Date().toISOString() };
          setSessions(current => [session, ...current]);
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [timer.status]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if (event.code === "Space") { event.preventDefault(); setTimer(v => v.status === "running" ? pauseTimer(v) : startTimer(v)); }
      if (event.key.toLowerCase() === "n") setTaskModal(true);
      if (event.key.toLowerCase() === "f") setFocusMode(v => !v);
      if (event.key === "Escape") { setFocusMode(false); setTaskModal(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tr = (key: TranslationKey) => t(lang, key);
  const completedTasks = tasks.filter(t => t.done).length;
  const remainingTasks = tasks.length - completedTasks;
  const todayMinutes = now ? sessions.filter(s => new Date(s.date).toDateString() === new Date(now).toDateString()).reduce((sum, s) => sum + s.duration, 0) : 0;
  const timeText = `${Math.floor(timer.remaining / 60).toString().padStart(2, "0")}:${(timer.remaining % 60).toString().padStart(2, "0")}`;
  const greetingHour = now ? new Date(now).getHours() : 12;
  const greeting = greetingHour < 12 ? tr("greetingMorning") : greetingHour < 18 ? tr("greetingAfternoon") : tr("greetingEvening");
  const chartData = useMemo(() => {
    const names = lang === "ar" ? ["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"] : ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"];
    return names.map((name, i) => ({ name, value: [40, 95, 65, 120, 85, 55, 100][i] }));
  }, [lang]);

  const addTask = (title: string, priority: Task["priority"] = "medium", category = "work") => {
    const clean = title.trim(); if (!clean) return;
    setTasks(v => [{ id: crypto.randomUUID(), title: clean, priority, category, due: new Date().toISOString().slice(0, 10), done: false }, ...v]);
    setQuickTask("");
  };

  const toggleTask = (id: string) => setTasks(v => v.map(task => task.id === id ? { ...task, done: !task.done } : task));
  const removeTask = (id: string) => setTasks(v => v.filter(task => task.id !== id));

  if (focusMode) return (
    <main className="focus-mode">
      <button className="icon-button focus-close" onClick={() => setFocusMode(false)} aria-label="Close"><X size={20} /></button>
      <div className="focus-top"><span className="live-dot" />{tr(timer.mode)}</div>
      <div className="focus-clock"><svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="104"/><circle cx="110" cy="110" r="104" className="progress-ring" style={{strokeDashoffset: 654 - (654 * timer.remaining / timer.duration)}}/></svg><strong>{timeText}</strong></div>
      <p className="focus-task">{tasks.find(t => !t.done)?.title || tr("startFocus")}</p>
      <div className="focus-controls"><button onClick={() => setTimer(v => v.status === "running" ? pauseTimer(v) : startTimer(v))}>{timer.status === "running" ? tr("pause") : tr("resume")}</button><button className="icon-button" onClick={() => setTimer(v => nextMode(v, durations))}><SkipForward size={19}/></button></div>
    </main>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">هـ</div><span>{tr("brand")}</span></div>
        <nav>
          {navItems.map(item => { const Icon = item.icon; const key = item.key === "home" ? "home" : item.key; return <button key={item.key} className={active === key ? "nav-item active" : "nav-item"} onClick={() => setActive(key)}><Icon size={18}/><span>{tr(item.key)}</span></button>; })}
        </nav>
        <div className="sidebar-bottom"><button className="nav-item" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={18}/> : <Moon size={18}/>}<span>{theme === "dark" ? tr("light") : tr("dark")}</span></button></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">{now ? new Intl.DateTimeFormat(lang === "ar" ? "ar-EG" : "en-US", { weekday: "long", day: "numeric", month: "long" }).format(new Date(now)) : tr("today")}</p><h1>{greeting}</h1></div>
          <div className="header-actions"><button className="language-button" onClick={() => setLang(lang === "ar" ? "en" : "ar")}><Languages size={17}/><span>{lang === "ar" ? "English" : "العربية"}</span></button><button className="avatar">م</button></div>
        </header>

        {active === "home" && <div className="dashboard">
          <section className="hero-grid">
            <div className="timer-card">
              <div className="timer-tabs">{(["focus", "shortBreak", "longBreak"] as TimerMode[]).map(mode => <button key={mode} className={timer.mode === mode ? "selected" : ""} onClick={() => setTimer(createTimerState(durations[mode] * 60))}>{tr(mode === "focus" ? "focus" : mode === "shortBreak" ? "shortBreak" : "longBreak")}</button>)}</div>
              <button className="timer-ring" onClick={() => setTimer(v => v.status === "running" ? pauseTimer(v) : startTimer(v))} aria-label={timer.status === "running" ? tr("pause") : tr("resume")}>{timeText}<small>{timer.status === "running" ? tr("pause") : tr("resume")}</small></button>
              <div className="timer-actions"><button className="icon-button" onClick={() => setTimer(v => createTimerState(durations[v.mode] * 60))}><RotateCcw size={18}/></button><button className="icon-button" onClick={() => setTimer(v => nextMode(v, durations))}><SkipForward size={18}/></button><button className="icon-button" onClick={() => setFocusMode(true)}><LayoutGrid size={18}/></button></div>
            </div>

            <div className="summary-card">
              <div className="section-heading"><div><p className="eyebrow">{tr("today")}</p><h2>{tr("progress")}</h2></div><button className="icon-button"><ChevronDown size={18}/></button></div>
              <div className="metric-grid"><div><span className="metric-icon blue"><Clock3 size={18}/></span><p>{tr("focusTime")}</p><strong>{todayMinutes}</strong><small>{tr("minutes")}</small></div><div><span className="metric-icon amber"><TimerIcon size={18}/></span><p>{tr("sessions")}</p><strong>{sessions.length}</strong><small>{tr("today")}</small></div><div><span className="metric-icon green"><Check size={18}/></span><p>{tr("completed")}</p><strong>{completedTasks}</strong><small>{tr("tasks")}</small></div><div><span className="metric-icon violet"><Flag size={18}/></span><p>{tr("remaining")}</p><strong>{remainingTasks}</strong><small>{tr("tasks")}</small></div></div>
              <div className="goal-row"><div className="goal-copy"><span>{tr("dailyGoal")}</span><strong>{Math.min(100, Math.round(todayMinutes / 240 * 100))}%</strong></div><div className="progress-track"><div style={{width: `${Math.min(100, todayMinutes / 240 * 100)}%`}} /></div></div>
            </div>
          </section>

          <section className="lower-grid">
            <div className="panel tasks-panel">
              <div className="section-heading"><h2>{tr("tasks")}</h2><button className="text-button" onClick={() => setTaskModal(true)}><CirclePlus size={17}/>{tr("addTask")}</button></div>
              <form className="quick-add" onSubmit={e => { e.preventDefault(); addTask(quickTask); }}><CirclePlus size={18}/><input value={quickTask} onChange={e => setQuickTask(e.target.value)} placeholder={tr("taskPlaceholder")}/><button type="submit">↵</button></form>
              <div className="task-list">{tasks.length === 0 ? <div className="empty-state"><Check size={22}/><p>{tr("noTasks")}</p></div> : tasks.slice(0, 5).map(task => <div className="task-row" key={task.id}><button className={task.done ? "task-check checked" : "task-check"} onClick={() => toggleTask(task.id)}>{task.done && <Check size={13}/>}</button><div><strong className={task.done ? "done" : ""}>{task.title}</strong><small>{tr(task.category as TranslationKey)}</small></div><span className={`priority ${task.priority}`}><i/> {tr(task.priority)}</span><button className="task-delete" onClick={() => removeTask(task.id)}><Trash2 size={15}/></button></div>)}</div>
            </div>

            <div className="panel chart-panel"><div className="section-heading"><div><p className="eyebrow">{tr("weeklyOverview")}</p><h2>{tr("focusTime")}</h2></div><div className="streak"><Flame size={16}/><strong>7</strong><span>{tr("streak")}</span></div></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} barCategoryGap="28%"><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:"var(--muted)", fontSize:11}}/><Tooltip cursor={{fill:"transparent"}} contentStyle={{background:"var(--surface-strong)",border:"1px solid var(--border)",borderRadius:12,color:"var(--text)"}}/><Bar dataKey="value" fill="var(--accent)" radius={[6,6,2,2]}/></BarChart></ResponsiveContainer></div></div>
          </section>
        </div>}

        {active !== "home" && <GenericPage active={active} lang={lang} tr={tr} tasks={tasks} sessions={sessions} addTask={addTask} toggleTask={toggleTask} removeTask={removeTask} setTheme={setTheme} theme={theme} setLang={setLang}/>}
      </main>

      {taskModal && <div className="modal-backdrop" onMouseDown={e => {if (e.target === e.currentTarget) setTaskModal(false)}}><TaskModal tr={tr} onClose={() => setTaskModal(false)} onAdd={(title, priority, category) => { addTask(title, priority, category); setTaskModal(false); }}/></div>}
      <div className="shortcut-hint">{tr("keyboardHint")}</div>
    </div>
  );
}

function TaskModal({tr, onClose, onAdd}: {tr:(key:TranslationKey)=>string; onClose:()=>void; onAdd:(title:string, priority:Task["priority"], category:string)=>void}) {
  const [title, setTitle] = useState(""); const [priority, setPriority] = useState<Task["priority"]>("medium"); const [category, setCategory] = useState("work");
  return <form className="modal" onSubmit={e => {e.preventDefault(); onAdd(title, priority, category)}}><div className="modal-head"><h2>{tr("addTask")}</h2><button type="button" className="icon-button" onClick={onClose}><X size={18}/></button></div><label>{tr("title")}<input autoFocus value={title} onChange={e => setTitle(e.target.value)} required/></label><div className="form-row"><label>{tr("priority")}<select value={priority} onChange={e => setPriority(e.target.value as Task["priority"])}><option value="high">{tr("high")}</option><option value="medium">{tr("medium")}</option><option value="low">{tr("low")}</option></select></label><label>{tr("category")}<select value={category} onChange={e => setCategory(e.target.value)}><option value="work">{tr("work")}</option><option value="study">{tr("study")}</option><option value="personal">{tr("personal")}</option><option value="health">{tr("health")}</option></select></label></div><div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>{tr("cancel")}</button><button className="primary-button" type="submit">{tr("save")}</button></div></form>
}

function GenericPage({active, lang, tr, tasks, sessions, addTask, toggleTask, removeTask, setTheme, theme, setLang}:{active:string;lang:Language;tr:(key:TranslationKey)=>string;tasks:Task[];sessions:Session[];addTask:(title:string,priority?:Task["priority"],category?:string)=>void;toggleTask:(id:string)=>void;removeTask:(id:string)=>void;setTheme:(v:"dark"|"light")=>void;theme:"dark"|"light";setLang:(v:Language)=>void}) {
  const titleKey = active as TranslationKey;
  if (active === "tasks") return <div className="page"><div className="page-header"><div><p className="eyebrow">{tr("allTasks")}</p><h1>{tr("tasks")}</h1></div><TaskInline onAdd={addTask}/></div><div className="full-panel"><div className="task-list">{tasks.map(task => <div className="task-row" key={task.id}><button className={task.done ? "task-check checked" : "task-check"} onClick={()=>toggleTask(task.id)}>{task.done && <Check size={13}/>}</button><div><strong className={task.done ? "done" : ""}>{task.title}</strong><small>{tr(task.category as TranslationKey)}</small></div><span className={`priority ${task.priority}`}><i/>{tr(task.priority)}</span><button className="task-delete" onClick={()=>removeTask(task.id)}><Trash2 size={15}/></button></div>)}</div></div></div>
  if (active === "analytics") { const data=[{name:"M",value:70},{name:"T",value:120},{name:"W",value:90},{name:"T",value:150},{name:"F",value:110},{name:"S",value:80},{name:"S",value:140}]; return <div className="page"><div className="page-header"><div><p className="eyebrow">{tr("today")}</p><h1>{tr("analytics")}</h1></div></div><div className="stats-row"><Stat label={tr("focusTime")} value={`${sessions.reduce((n,s)=>n+s.duration,0)} ${tr("minutes")}`}/><Stat label={tr("sessions")} value={String(sessions.length)}/><Stat label={tr("completed")} value={String(tasks.filter(t=>t.done).length)}/></div><div className="full-panel analytics-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:"var(--muted)"}}/><Bar dataKey="value" fill="var(--accent)" radius={[8,8,3,3]}/></BarChart></ResponsiveContainer></div></div> }
  if (active === "settings") return <div className="page"><div className="page-header"><div><p className="eyebrow">Hama</p><h1>{tr("settings")}</h1></div></div><div className="settings-grid"><div className="full-panel setting-row"><div><strong>{tr("language")}</strong><small>العربية / English</small></div><div className="segmented"><button className={lang === "ar" ? "selected" : ""} onClick={()=>setLang("ar")}>العربية</button><button className={lang === "en" ? "selected" : ""} onClick={()=>setLang("en")}>English</button></div></div><div className="full-panel setting-row"><div><strong>{tr("theme")}</strong><small>{tr("dark")} / {tr("light")}</small></div><div className="segmented"><button className={theme === "dark" ? "selected" : ""} onClick={()=>setTheme("dark")}><Moon size={15}/>{tr("dark")}</button><button className={theme === "light" ? "selected" : ""} onClick={()=>setTheme("light")}><Sun size={15}/>{tr("light")}</button></div></div></div></div>
  return <div className="page"><div className="page-header"><div><p className="eyebrow">Hama</p><h1>{tr(titleKey)}</h1></div></div><div className="full-panel empty-big"><LayoutGrid size={28}/><h2>{tr(titleKey)}</h2><p>{tr("emptyActivity")}</p></div></div>
}

function TaskInline({onAdd}:{onAdd:(title:string,priority?:Task["priority"],category?:string)=>void}) { const [title,setTitle]=useState(""); return <form className="inline-add" onSubmit={e=>{e.preventDefault();onAdd(title);setTitle("")}}><input value={title} onChange={e=>setTitle(e.target.value)} placeholder="+"/><button><CirclePlus size={18}/></button></form> }
function Stat({label,value}:{label:string;value:string}) { return <div className="stat"><small>{label}</small><strong>{value}</strong></div> }
