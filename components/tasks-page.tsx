"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Check, ChevronDown, CirclePlus, Clock3, Flag, Pencil, Play, Plus, Star, Tag, Trash2, X } from "lucide-react";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import { Task, TaskCategory, TaskPatch } from "@/lib/hama-data";
import { CATEGORY_COLORS, dueBucket, DueBucket, dueInDays, sortTasks } from "@/lib/tasks";

export type TaskFocus = Record<string, { seconds: number; sessions: number }>;

const PRIORITY = { high: { ar: "عالية", en: "High" }, medium: { ar: "متوسطة", en: "Medium" }, low: { ar: "منخفضة", en: "Low" } } as const;

function dueText(dueAt: string, bucket: DueBucket, ar: boolean) {
  if (bucket === "today") return ar ? "اليوم" : "Today";
  if (bucket === "tomorrow") return ar ? "غداً" : "Tomorrow";
  const d = new Date(dueAt);
  return d.toLocaleDateString(ar ? "ar" : "en", bucket === "week" ? { weekday: "long" } : { day: "numeric", month: "short" });
}
const toDateInput = (iso: string | null | undefined) => { if (!iso) return ""; const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fromDateInput = (v: string) => { if (!v) return null; const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d, 23, 59).toISOString(); };

export function TasksPage({ lang, tasks, focus, categories, onAdd, onToggle, onRemove, onUpdate, onFocusTask, onCreateCategory, onDeleteCategory }: {
  lang: Language; tasks: Task[]; focus: TaskFocus; categories: TaskCategory[];
  onAdd: (title: string, patch: TaskPatch) => void; onToggle: (t: Task) => void; onRemove: (t: Task) => void; onUpdate: (t: Task, patch: TaskPatch) => void;
  onFocusTask: (t: Task) => void; onCreateCategory?: (name: string, color: string) => void; onDeleteCategory?: (id: string) => void;
}) {
  const ar = lang === "ar";
  const [title, setTitle] = useState("");
  // Every option can be chosen while creating the task.
  const [draft, setDraft] = useState<{ priority: Task["priority"]; dueAt: string | null; estimate: number; categoryId: string | null; note: string; showNote: boolean }>(
    { priority: "medium", dueAt: null, estimate: 1, categoryId: null, note: "", showNote: false });
  const setD = (p: Partial<typeof draft>) => setDraft(d => ({ ...d, ...p }));
  const [filter, setFilter] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);

  const visible = useMemo(() => tasks.filter(t => filter === "all" || (filter === "none" ? !t.categoryId : t.categoryId === filter)), [tasks, filter]);
  const open = useMemo(() => sortTasks(visible.filter(t => !t.done)), [visible]);
  const done = visible.filter(t => t.done).sort((a, b) => (b.completedAt || "").localeCompare(a.completedAt || ""));
  const overdue = open.filter(t => dueBucket(t.dueAt) === "overdue").length;
  const todayCount = open.filter(t => dueBucket(t.dueAt) === "today").length;
  const catOf = (id: string | null | undefined) => categories.find(c => c.id === id) || null;

  const add = () => {
    const clean = title.trim(); if (!clean) return;
    const listFromFilter = filter !== "all" && filter !== "none" ? filter : null;
    onAdd(clean, { priority: draft.priority, dueAt: draft.dueAt, estimate: draft.estimate, categoryId: draft.categoryId ?? listFromFilter, description: draft.note.trim() || null });
    setTitle(""); setDraft({ priority: "medium", dueAt: null, estimate: 1, categoryId: null, note: "", showNote: false });
  };

  return <div className="game-page tasks-page">
    <header className="page-hero"><div><p>{ar ? "خطط ليومك" : "Plan your day"}</p><h1>{ar ? "المهام" : "Tasks"}</h1></div>
      <div className="task-summary">
        {overdue > 0 && <span className="chip danger"><Flag size={12}/>{ar ? `${overdue} متأخرة` : `${overdue} overdue`}</span>}
        <span className="chip"><CalendarDays size={12}/>{ar ? `${todayCount} لليوم` : `${todayCount} today`}</span>
        <span className="hero-count"><Check size={16}/>{tasks.filter(t => t.done).length}/{tasks.length}</span>
      </div>
    </header>

    <section className="glass-panel task-create">
      <div className="quick-add-v2 big task-add">
        <CirclePlus size={18}/>
        <input id="task-input" value={title} maxLength={300} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === "Enter") add(); }}
          placeholder={ar ? "ما المهمة التالية؟ (اختصار N)" : "What's next? (shortcut N)"} aria-label={ar ? "مهمة جديدة" : "New task"}/>
        <button className="btn-glow" onClick={add}>{ar ? "إضافة" : "Add"}</button>
      </div>
      <div className="task-create-opts">
        <div className="tc-opt"><span><Flag size={12}/>{ar ? "الأولوية" : "Priority"}</span>
          <div className="seg-tabs small">{(["high", "medium", "low"] as const).map(p => <button key={p} className={draft.priority === p ? "on" : ""} onClick={() => setD({ priority: p })}>{PRIORITY[p][lang]}</button>)}</div></div>
        <div className="tc-opt"><span><CalendarDays size={12}/>{ar ? "الموعد" : "Due"}</span>
          <div className="te-due">
            <button className={draft.dueAt && dueBucket(draft.dueAt) === "today" ? "on" : ""} onClick={() => setD({ dueAt: dueBucket(draft.dueAt) === "today" ? null : dueInDays(0) })}>{ar ? "اليوم" : "Today"}</button>
            <button className={draft.dueAt && dueBucket(draft.dueAt) === "tomorrow" ? "on" : ""} onClick={() => setD({ dueAt: dueBucket(draft.dueAt) === "tomorrow" ? null : dueInDays(1) })}>{ar ? "غداً" : "Tomorrow"}</button>
            <input type="date" value={toDateInput(draft.dueAt)} onChange={e => setD({ dueAt: fromDateInput(e.target.value) })} aria-label={ar ? "تاريخ" : "Date"}/>
            {draft.dueAt && <button onClick={() => setD({ dueAt: null })} aria-label={ar ? "بدون موعد" : "No date"}><X size={13}/></button>}
          </div></div>
        <div className="tc-opt"><span><Star size={12}/>{ar ? "الجلسات المتوقعة" : "Sessions"}</span>
          <div className="te-stepper"><button onClick={() => setD({ estimate: Math.max(1, draft.estimate - 1) })} aria-label="-">−</button>
            <b dir="ltr"><Star size={13} className="star-ic"/> {draft.estimate}</b><button onClick={() => setD({ estimate: Math.min(20, draft.estimate + 1) })} aria-label="+">+</button></div></div>
        {categories.length > 0 && <div className="tc-opt"><span><Tag size={12}/>{ar ? "القائمة" : "List"}</span>
          <select value={draft.categoryId ?? (filter !== "all" && filter !== "none" ? filter : "")} onChange={e => setD({ categoryId: e.target.value || null })}>
            <option value="">{ar ? "بلا تصنيف" : "No list"}</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
        <button className={`tc-note-toggle ${draft.showNote ? "on" : ""}`} onClick={() => setD({ showNote: !draft.showNote })}><Pencil size={12}/>{ar ? "ملاحظات" : "Notes"}</button>
      </div>
      {draft.showNote && <textarea className="tc-note" value={draft.note} maxLength={1000} rows={2} onChange={e => setD({ note: e.target.value })} placeholder={ar ? "تفاصيل، روابط، خطوات…" : "Details, links, steps…"}/>}
    </section>

    <div className="task-filters">
      <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>{ar ? "الكل" : "All"}</button>
      {categories.map(c => <button key={c.id} className={filter === c.id ? "on" : ""} onClick={() => setFilter(c.id)}><i style={{ background: c.color || "#a78bfa" }}/>{c.name}
        {filter === c.id && onDeleteCategory && <span className="cat-del" role="button" aria-label={ar ? "حذف التصنيف" : "Delete list"}
          onClick={e => { e.stopPropagation(); if (window.confirm(ar ? `حذف «${c.name}»؟ ستبقى مهامه بلا تصنيف.` : `Delete “${c.name}”? Its tasks stay, without a list.`)) { onDeleteCategory(c.id); setFilter("all"); } }}><X size={11}/></span>}</button>)}
      {categories.length > 0 && <button className={filter === "none" ? "on" : ""} onClick={() => setFilter("none")}>{ar ? "بلا تصنيف" : "No list"}</button>}
      {onCreateCategory && (newCat === null
        ? <button className="add-cat" onClick={() => setNewCat("")}><Plus size={13}/>{ar ? "قائمة جديدة" : "New list"}</button>
        : <form className="new-cat" onSubmit={e => { e.preventDefault(); const n = newCat.trim(); if (n) { onCreateCategory(n.slice(0, 30), CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length]); } setNewCat(null); }}>
            <input autoFocus value={newCat} maxLength={30} onChange={e => setNewCat(e.target.value)} placeholder={ar ? "مثلاً: مذاكرة" : "e.g. Study"} onBlur={() => { if (!newCat.trim()) setNewCat(null); }}/>
            <button type="submit"><Check size={13}/></button></form>)}
    </div>

    {tasks.length === 0 ? <div className="game-empty"><Check size={30}/><h3>{ar ? "لا توجد مهام بعد" : "No tasks yet"}</h3><p>{ar ? "أضف مهمة، حدد موعدها وعدد جلساتها، ثم اضغط «ركّز عليها»." : "Add a task, set its due date and sessions, then press “Focus on this”."}</p></div>
      : <section className="glass-panel task-list-v3">
        {open.length ? open.map(t => <TaskRow key={t.id} t={t} lang={lang} focus={focus[t.id]} cat={catOf(t.categoryId)} categories={categories} open={openId === t.id}
          onOpen={() => setOpenId(openId === t.id ? null : t.id)} onToggle={onToggle} onRemove={onRemove} onUpdate={onUpdate} onFocusTask={onFocusTask}/>)
          : <p className="muted">{filter === "all" ? (ar ? "أنجزت كل شيء! 🎉" : "All clear! 🎉") : (ar ? "لا مهام مفتوحة هنا." : "No open tasks here.")}</p>}
      </section>}

    {done.length > 0 && <section className="glass-panel task-list-v3 done-list">
      <button className="done-toggle" onClick={() => setShowDone(v => !v)} aria-expanded={showDone}><ChevronDown size={16} className={showDone ? "" : "flip-closed"}/>{ar ? `المنجزة (${done.length})` : `Completed (${done.length})`}</button>
      {showDone && done.map(t => <TaskRow key={t.id} t={t} lang={lang} focus={focus[t.id]} cat={catOf(t.categoryId)} categories={categories} open={false}
        onOpen={() => undefined} onToggle={onToggle} onRemove={onRemove} onUpdate={onUpdate} onFocusTask={onFocusTask}/>)}
    </section>}
  </div>;
}

function TaskRow({ t, lang, focus, cat, categories, open, onOpen, onToggle, onRemove, onUpdate, onFocusTask }: {
  t: Task; lang: Language; focus?: { seconds: number; sessions: number }; cat: TaskCategory | null; categories: TaskCategory[]; open: boolean;
  onOpen: () => void; onToggle: (t: Task) => void; onRemove: (t: Task) => void; onUpdate: (t: Task, p: TaskPatch) => void; onFocusTask: (t: Task) => void;
}) {
  const ar = lang === "ar";
  const bucket = dueBucket(t.dueAt);
  const est = Math.max(1, t.estimate || 1), doneSessions = focus?.sessions || 0;
  return <div className={`task-v3 ${t.done ? "done" : ""} ${open ? "open" : ""} p-${t.priority}`}>
    <div className="task-line">
      <button className="task-check" onClick={() => onToggle(t)} aria-pressed={t.done} aria-label={t.title}>{t.done && <Check size={12}/>}</button>
      <button className="task-main" onClick={onOpen} disabled={t.done}>
        <span className="task-title">{t.title}</span>
        <span className="task-meta">
          {t.priority !== "medium" && <span className={`tm-pri ${t.priority}`}><Flag size={11}/>{PRIORITY[t.priority][lang]}</span>}
          {t.dueAt && !t.done && <span className={`tm-due ${bucket}`}><CalendarDays size={11}/>{dueText(t.dueAt, bucket, ar)}</span>}
          {cat && <span className="tm-cat"><i style={{ background: cat.color || "#a78bfa" }}/>{cat.name}</span>}
          {(est > 1 || doneSessions > 0) && <span className="tm-sessions" title={ar ? "الجلسات" : "Sessions"}><Star size={11} className="star-ic"/><b dir="ltr">{doneSessions}/{est}</b></span>}
          {focus && focus.seconds > 0 && <span className="tm-time"><Clock3 size={11}/>{formatDuration(focus.seconds, lang)}</span>}
          {t.description && <span className="tm-note"><Pencil size={10}/></span>}
        </span>
      </button>
      {!t.done && <button className="task-focus" onClick={() => onFocusTask(t)} title={ar ? "ركّز عليها" : "Focus on this"} aria-label={ar ? "ركّز على هذه المهمة" : "Focus on this task"}><Play size={14}/><span>{ar ? "ركّز" : "Focus"}</span></button>}
      {t.done && <button className="task-remove" onClick={() => onRemove(t)} aria-label={ar ? "حذف" : "Delete"}><Trash2 size={14}/></button>}
    </div>
    {est > 1 && !t.done && <div className="task-progress"><i style={{ width: `${Math.min(100, doneSessions / est * 100)}%` }}/></div>}
    {open && <TaskEditor t={t} lang={lang} categories={categories} onUpdate={onUpdate} onRemove={onRemove} onClose={onOpen}/>}
  </div>;
}

function TaskEditor({ t, lang, categories, onUpdate, onRemove, onClose }: {
  t: Task; lang: Language; categories: TaskCategory[]; onUpdate: (t: Task, p: TaskPatch) => void; onRemove: (t: Task) => void; onClose: () => void;
}) {
  const ar = lang === "ar";
  const [title, setTitle] = useState(t.title);
  const [note, setNote] = useState(t.description || "");
  const save = (patch: TaskPatch) => onUpdate(t, patch);
  return <div className="task-editor">
    <label><span>{ar ? "العنوان" : "Title"}</span><input value={title} maxLength={300} onChange={e => setTitle(e.target.value)} onBlur={() => { const c = title.trim(); if (c && c !== t.title) save({ title: c }); }}/></label>
    <label><span>{ar ? "ملاحظات" : "Notes"}</span><textarea value={note} maxLength={1000} rows={2} onChange={e => setNote(e.target.value)} onBlur={() => { if (note !== (t.description || "")) save({ description: note.trim() || null }); }}
      placeholder={ar ? "تفاصيل، روابط، خطوات…" : "Details, links, steps…"}/></label>
    <div className="te-row"><span>{ar ? "الأولوية" : "Priority"}</span>
      <div className="seg-tabs small">{(["high", "medium", "low"] as const).map(p => <button key={p} className={t.priority === p ? "on" : ""} onClick={() => save({ priority: p })}>{PRIORITY[p][lang]}</button>)}</div></div>
    <div className="te-row"><span>{ar ? "الموعد" : "Due"}</span>
      <div className="te-due">
        <button className={dueBucket(t.dueAt) === "today" ? "on" : ""} onClick={() => save({ dueAt: dueInDays(0) })}>{ar ? "اليوم" : "Today"}</button>
        <button className={dueBucket(t.dueAt) === "tomorrow" ? "on" : ""} onClick={() => save({ dueAt: dueInDays(1) })}>{ar ? "غداً" : "Tomorrow"}</button>
        <input type="date" value={toDateInput(t.dueAt)} onChange={e => save({ dueAt: fromDateInput(e.target.value) })} aria-label={ar ? "تاريخ" : "Date"}/>
        {t.dueAt && <button onClick={() => save({ dueAt: null })} aria-label={ar ? "بدون موعد" : "No date"}><X size={13}/></button>}
      </div></div>
    <div className="te-row"><span>{ar ? "الجلسات المتوقعة" : "Estimated sessions"}</span>
      <div className="te-stepper"><button onClick={() => save({ estimate: Math.max(1, (t.estimate || 1) - 1) })} aria-label="-">−</button>
        <b dir="ltr"><Star size={13} className="star-ic"/> {t.estimate || 1}</b><button onClick={() => save({ estimate: Math.min(20, (t.estimate || 1) + 1) })} aria-label="+">+</button></div></div>
    {categories.length > 0 && <div className="te-row"><span><Tag size={12}/> {ar ? "القائمة" : "List"}</span>
      <select value={t.categoryId || ""} onChange={e => save({ categoryId: e.target.value || null })}>
        <option value="">{ar ? "بلا تصنيف" : "No list"}</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
    <div className="te-actions">
      <button className="btn-danger" onClick={() => { if (window.confirm(ar ? "حذف هذه المهمة؟" : "Delete this task?")) onRemove(t); }}><Trash2 size={14}/>{ar ? "حذف" : "Delete"}</button>
      <button className="btn-ghost" onClick={onClose}><Check size={14}/>{ar ? "تم" : "Done"}</button>
    </div>
  </div>;
}
