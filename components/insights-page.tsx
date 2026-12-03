"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, CalendarDays, Clock3, Crown, Download, Flame, ListChecks, Target, Timer, Trophy } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import { bestHour, dailySeries, hourHeatmap, InsightSession, inRange, monthlySeries, Range, summary, toCsv, topTasks } from "@/lib/insights";
import { SignInRequired, useNav } from "@/components/game-ui";

async function loadSessions(userId: string): Promise<InsightSession[]> {
  if (!supabase) return [];
  const since = new Date(Date.now() - 366 * 86_400_000).toISOString();
  const { data, error } = await supabase.from("focus_sessions").select("started_at,duration_seconds,tasks(title)")
    .eq("user_id", userId).eq("status", "completed").eq("session_type", "focus").gte("started_at", since)
    .order("started_at", { ascending: true }).limit(5000);
  if (error) throw error;
  return (data || []).map(r => {
    const t = (r as { tasks?: { title?: string } | { title?: string }[] | null }).tasks;
    const title = Array.isArray(t) ? t[0]?.title : t?.title;
    return { startedAt: r.started_at as string, seconds: Number(r.duration_seconds) || 0, task: title || null };
  });
}

const WEEKDAYS = { ar: ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
const hourLabel = (h: number, ar: boolean) => new Date(2026, 0, 1, h).toLocaleTimeString(ar ? "ar" : "en", { hour: "numeric" });

export function InsightsPage({ lang, userId, premium, load = loadSessions }: { lang: Language; userId: string | null; premium: boolean; load?: (userId: string) => Promise<InsightSession[]> }) {
  const ar = lang === "ar";
  const { go } = useNav();
  const [range, setRange] = useState<Range>("month");
  const [state, setState] = useState<{ userId: string; sessions: InsightSession[] | null; error: boolean } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    load(userId).then(s => { if (active) setState({ userId, sessions: s, error: false }); }).catch(() => { if (active) setState({ userId, sessions: null, error: true }); });
    return () => { active = false; };
  }, [userId, load]);
  const all = state && state.userId === userId ? state.sessions : null;
  const data = useMemo(() => {
    if (!all) return null;
    const now = new Date(), list = inRange(all, range, now), grid = hourHeatmap(list);
    return { list, sum: summary(list), grid, best: bestHour(grid), daily: dailySeries(list, range, now), monthly: monthlySeries(list, now), tasks: topTasks(list) };
  }, [all, range]);

  if (!userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;
  const nf = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  const exportCsv = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob(["﻿" + toCsv(data.list)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `hama-focus-${range}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const maxCell = data ? Math.max(1, ...data.grid.flat()) : 1;
  const tip = { background: "var(--surface-solid)", border: "1px solid var(--border-strong)", borderRadius: 12, color: "var(--text)" };

  return <div className="game-page insights-page">
    <header className="page-hero"><div><p><Crown size={13}/> {ar ? "مزايا مميزة" : "Premium"}</p><h1>{ar ? "تحليلات تركيزك" : "Focus insights"}</h1></div>
      <div className="insights-tools">
        <div className="seg-tabs small">{(["month", "year"] as Range[]).map(r => <button key={r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r === "month" ? (ar ? "30 يوماً" : "30 days") : (ar ? "سنة" : "Year")}</button>)}</div>
        <button className="btn-ghost" disabled={!premium || !data?.list.length} onClick={exportCsv}><Download size={15}/>{ar ? "تصدير CSV" : "Export CSV"}</button>
      </div>
    </header>

    <div className={`insights-body ${premium ? "" : "locked"}`}>
      {state?.error && <p className="form-error">{ar ? "تعذّر تحميل جلساتك." : "Couldn't load your sessions."}</p>}
      {!data ? <div className="profile-skeleton"/> : <>
        <div className="admin-tiles">
          <div className="admin-tile gold"><Clock3 size={17}/><small>{ar ? "إجمالي التركيز" : "Total focus"}</small><b>{formatDuration(data.sum.seconds, lang)}</b></div>
          <div className="admin-tile"><Target size={17}/><small>{ar ? "الجلسات" : "Sessions"}</small><b>{nf(data.sum.sessions)}</b></div>
          <div className="admin-tile"><Timer size={17}/><small>{ar ? "متوسط الجلسة" : "Average session"}</small><b>{formatDuration(data.sum.average, lang)}</b></div>
          <div className="admin-tile"><CalendarDays size={17}/><small>{ar ? "أيام نشطة" : "Active days"}</small><b>{nf(data.sum.activeDays)}</b><span>{ar ? `من ${nf(range === "month" ? 30 : 365)}` : `of ${range === "month" ? 30 : 365}`}</span></div>
          <div className="admin-tile ember"><Trophy size={17}/><small>{ar ? "أفضل يوم" : "Best day"}</small><b>{data.sum.bestDay ? formatDuration(data.sum.bestDay.seconds, lang) : "—"}</b>
            {data.sum.bestDay && <span>{new Date(`${data.sum.bestDay.day}T12:00:00`).toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "short" })}</span>}</div>
          <div className="admin-tile"><Flame size={17}/><small>{ar ? "أفضل ساعة" : "Peak hour"}</small><b>{data.best === null ? "—" : hourLabel(data.best, ar)}</b></div>
        </div>

        <section className="glass-panel">
          <h3 className="panel-h"><BarChart3 size={16}/>{range === "month" ? (ar ? "التركيز يومياً (دقائق)" : "Focus per day (minutes)") : (ar ? "التركيز شهرياً (ساعات)" : "Focus per month (hours)")}</h3>
          <div className="insights-chart" dir="ltr"><ResponsiveContainer width="100%" height="100%">
            {range === "month"
              ? <BarChart data={data.daily.map(d => ({ name: d.date.toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "short" }), v: d.minutes }))}>
                  <XAxis dataKey="name" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={16}/><YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={34}/>
                  <Tooltip contentStyle={tip} cursor={{ fill: "rgba(255,255,255,.04)" }} formatter={v => [formatDuration(Number(v) * 60, lang), ar ? "تركيز" : "Focus"]}/>
                  <Bar dataKey="v" fill="#a78bfa" radius={[5, 5, 0, 0]}/></BarChart>
              : <BarChart data={data.monthly.map(m => ({ name: m.month.toLocaleDateString(ar ? "ar" : "en", { month: "short" }), v: m.hours }))}>
                  <XAxis dataKey="name" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false}/><YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={34}/>
                  <Tooltip contentStyle={tip} cursor={{ fill: "rgba(255,255,255,.04)" }} formatter={v => [`${v} ${ar ? "ساعة" : "h"}`, ar ? "تركيز" : "Focus"]}/>
                  <Bar dataKey="v" fill="#f3c36b" radius={[6, 6, 0, 0]}/></BarChart>}
          </ResponsiveContainer></div>
        </section>

        {range === "year" && <section className="glass-panel">
          <h3 className="panel-h"><CalendarDays size={16}/>{ar ? "سنتك في التركيز" : "Your year of focus"}</h3>
          <div className="year-grid" dir="ltr">{data.daily.map(d => { const lvl = d.minutes === 0 ? 0 : d.minutes < 30 ? 1 : d.minutes < 60 ? 2 : d.minutes < 120 ? 3 : 4;
            return <i key={d.day} className={`l${lvl}`} style={d === data.daily[0] ? { gridRowStart: d.date.getDay() + 1 } : undefined} title={`${d.date.toLocaleDateString(ar ? "ar" : "en")}: ${formatDuration(d.minutes * 60, lang)}`}/>; })}</div>
        </section>}

        <section className="glass-panel">
          <h3 className="panel-h"><Clock3 size={16}/>{ar ? "متى تركّز أكثر؟" : "When do you focus best?"}</h3>
          <div className="hour-heat" dir="ltr">
            <span/>{Array.from({ length: 24 }, (_, h) => <small key={h} className="hh-col">{h % 3 === 0 ? hourLabel(h, ar) : ""}</small>)}
            {data.grid.map((row, d) => <div key={d} className="hh-row"><small>{WEEKDAYS[lang][d]}</small>{row.map((v, h) => <i key={h} style={{ opacity: v ? 0.18 + 0.82 * (v / maxCell) : 0.06 }}
              title={`${WEEKDAYS[lang][d]} ${hourLabel(h, ar)}: ${formatDuration(v * 60, lang)}`}/>)}</div>)}
          </div>
        </section>

        <section className="glass-panel">
          <h3 className="panel-h"><ListChecks size={16}/>{ar ? "وقتك على المهام" : "Time per task"}</h3>
          {data.tasks.length ? <ul className="task-share">{data.tasks.map(t => <li key={t.task || "none"}>
            <div><b>{t.task || (ar ? "بدون مهمة" : "No task")}</b><small>{formatDuration(t.seconds, lang)} · {ar ? `${nf(t.sessions)} جلسة` : `${t.sessions} sessions`}</small></div>
            <span className="ts-bar"><i style={{ width: `${Math.max(3, t.share * 100)}%` }}/></span><em dir="ltr">{Math.round(t.share * 100)}%</em></li>)}</ul>
            : <p className="muted">{ar ? "لا جلسات في هذه الفترة." : "No sessions in this period."}</p>}
        </section>
      </>}
      {!premium && <div className="insights-lock"><div><Crown size={26}/><h3>{ar ? "التحليلات ميزة مميزة" : "Insights are a Premium feature"}</h3>
        <p>{ar ? "تقارير شهرية وسنوية، خريطة أفضل ساعات تركيزك، وقتك على كل مهمة، وتصدير CSV." : "Monthly and yearly reports, your best focus hours, time per task, and CSV export."}</p>
        <button className="btn-glow" onClick={() => go({ view: "upgrade" })}><Crown size={15}/>{ar ? "ترقية إلى المميز" : "Upgrade to Premium"}</button></div></div>}
    </div>
  </div>;
}
