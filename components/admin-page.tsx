"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Ban, Check, Clock3, Crown, Gem, Save, Wallet, Eye, EyeOff, Flame, MessageSquare, RefreshCw, Search, Shield, Trash2, UserCheck, UserPlus, Users, X } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import {
  AdminAction, adminDeleteGroup, adminDeleteMessage, AdminGroup, adminGroups, AdminMessage, adminMessages, adminOverview, adminRecentActions,
  adminSetAdmin, adminSetLeaderboardHidden, adminSetPremium, adminSetSuspended, AdminUser, adminUsers, Overview,
} from "@/lib/admin-data";
import { Avatar, ProfileLink } from "@/components/game-ui";
import { AdminPremiumRequest, adminDecidePremiumRequest, adminPremiumRequests, adminSetBillingConfig, BillingConfig, getBillingConfig } from "@/lib/billing-data";

type Tab = "overview" | "users" | "payments" | "groups" | "messages" | "log";
const PAGE = 50;

export function AdminPage({ lang, isAdmin }: { lang: Language; isAdmin: boolean }) {
  const ar = lang === "ar";
  const [tab, setTab] = useState<Tab>("overview");
  if (!supabase || !isAdmin) return <div className="game-page"><div className="game-empty"><Shield size={28}/><h3>{ar ? "هذه الصفحة للمشرفين فقط" : "Admins only"}</h3></div></div>;
  const tabs: { key: Tab; label: string; icon: typeof Activity }[] = [
    { key: "overview", label: ar ? "نظرة عامة" : "Overview", icon: Activity }, { key: "users", label: ar ? "المستخدمون" : "Users", icon: Users },
    { key: "payments", label: ar ? "المدفوعات" : "Payments", icon: Wallet },
    { key: "groups", label: ar ? "المجموعات" : "Groups", icon: Users }, { key: "messages", label: ar ? "الرسائل" : "Messages", icon: MessageSquare },
    { key: "log", label: ar ? "سجل الإجراءات" : "Audit log", icon: Clock3 },
  ];
  return <div className="game-page admin-page">
    <header className="page-hero"><div><p><Shield size={13}/> {ar ? "لوحة الإدارة" : "Admin"}</p><h1>{ar ? "إدارة هَمّة" : "Hama admin"}</h1></div></header>
    <nav className="seg-tabs" role="tablist">{tabs.map(t => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}><t.icon size={15}/>{t.label}</button>)}</nav>
    {tab === "overview" && <OverviewTab lang={lang}/>}
    {tab === "users" && <UsersTab lang={lang}/>}
    {tab === "payments" && <PaymentsTab lang={lang}/>}
    {tab === "groups" && <GroupsTab lang={lang}/>}
    {tab === "messages" && <MessagesTab lang={lang}/>}
    {tab === "log" && <LogTab lang={lang}/>}
  </div>;
}

const errText = (ar: boolean, e: unknown) => {
  const m = String((e as { message?: string })?.message || "");
  if (m.includes("yourself")) return ar ? "لا يمكنك تنفيذ هذا على حسابك." : "You can't do that to your own account.";
  if (m.includes("remove admin first")) return ar ? "أزل صلاحية المشرف أولاً." : "Remove admin first.";
  if (m.includes("own admin role")) return ar ? "لا يمكنك إزالة صلاحيتك بنفسك." : "You can't remove your own admin role.";
  return ar ? "تعذّر التنفيذ. حاول مرة أخرى." : "That didn't work. Please try again.";
};
const n = (v: number, ar: boolean) => Number(v || 0).toLocaleString(ar ? "ar-EG" : "en-US");
const date = (iso: string | null, ar: boolean, time = false) => iso ? new Date(iso).toLocaleString(ar ? "ar" : "en", time ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" }) : "—";
const ago = (iso: string | null, ar: boolean) => {
  if (!iso) return ar ? "أبداً" : "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  const f = new Intl.RelativeTimeFormat(ar ? "ar" : "en", { numeric: "auto" });
  return m < 60 ? f.format(-m, "minute") : m < 1440 ? f.format(-Math.round(m / 60), "hour") : f.format(-Math.round(m / 1440), "day");
};

// ---------------------------------------------------------------- overview

function OverviewTab({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [data, setData] = useState<Overview | null>(null);
  const [days, setDays] = useState(30);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    adminOverview(supabase!, days).then(d => { if (active) { setData(d); setError(""); } }).catch(e => { if (active) setError(errText(ar, e)); });
    return () => { active = false; };
  }, [days, ar, version]);
  if (error) return <p className="form-error">{error}</p>;
  if (!data) return <div className="profile-skeleton"/>;
  const t = data.totals;
  const tiles: { label: string; value: string; sub?: string; icon: typeof Users; tone?: string }[] = [
    { label: ar ? "إجمالي المستخدمين" : "Total users", value: n(t.users, ar), sub: ar ? `+${n(t.new_7d, ar)} هذا الأسبوع` : `+${t.new_7d} this week`, icon: Users },
    { label: ar ? "نشطون اليوم" : "Active today", value: n(t.dau, ar), sub: ar ? `أسبوعي ${n(t.wau, ar)} · شهري ${n(t.mau, ar)}` : `WAU ${t.wau} · MAU ${t.mau}`, icon: Activity, tone: "gold" },
    { label: ar ? "زيارات اليوم" : "Visits today", value: n(t.visitors_today, ar), sub: ar ? `${n(t.visitors_7d, ar)} زائر في 7 أيام` : `${t.visitors_7d} visitors in 7 days`, icon: Eye },
    { label: ar ? "يركّزون الآن" : "Focusing now", value: n(t.focusing_now, ar), icon: Flame, tone: "ember" },
    { label: ar ? "مستخدمون جدد" : "New users", value: n(t.new_today, ar), sub: ar ? `${n(t.new_30d, ar)} خلال 30 يوماً` : `${t.new_30d} in 30 days`, icon: UserPlus },
    { label: ar ? "جلسات اليوم" : "Sessions today", value: n(t.sessions_today, ar), sub: ar ? `${n(t.sessions_7d, ar)} خلال 7 أيام` : `${t.sessions_7d} in 7 days`, icon: Clock3 },
    { label: ar ? "ساعات التركيز" : "Focus hours", value: n(t.focus_hours_total, ar), sub: ar ? `${n(t.focus_hours_7d, ar)} هذا الأسبوع` : `${t.focus_hours_7d} this week`, icon: Clock3 },
    { label: ar ? "المجموعات" : "Groups", value: n(t.groups, ar), sub: ar ? `${n(t.secret_groups, ar)} سرية` : `${t.secret_groups} secret`, icon: Users },
    { label: ar ? "رسائل (7 أيام)" : "Messages (7d)", value: n(t.messages_7d, ar), icon: MessageSquare },
    { label: ar ? "صداقات" : "Friendships", value: n(t.friendships, ar), icon: UserCheck },
    { label: ar ? "مهام منجزة (7 أيام)" : "Tasks done (7d)", value: n(t.tasks_done_7d, ar), icon: UserCheck },
    { label: ar ? "موقوفون · مشرفون" : "Suspended · Admins", value: `${n(t.suspended, ar)} · ${n(t.admins, ar)}`, icon: Shield },
  ];
  const series = data.series.map(p => ({ ...p, label: new Date(`${p.day}T12:00:00Z`).toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "short" }) }));
  const tip = { background: "var(--surface-solid)", border: "1px solid var(--border-strong)", borderRadius: 12, color: "var(--text)" };
  return <>
    <div className="admin-toolbar">
      <div className="seg-tabs small">{[7, 30, 90].map(d => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{ar ? `${n(d, ar)} يوماً` : `${d} days`}</button>)}</div>
      <button className="btn-ghost" onClick={() => setVersion(v => v + 1)}><RefreshCw size={14}/>{ar ? "تحديث" : "Refresh"}</button>
    </div>
    <div className="admin-tiles">{tiles.map(x => <div key={x.label} className={`admin-tile ${x.tone || ""}`}><x.icon size={17}/><small>{x.label}</small><b>{x.value}</b>{x.sub && <span>{x.sub}</span>}</div>)}</div>
    <div className="admin-charts">
      <section className="glass-panel"><h3 className="panel-h">{ar ? "الزيارات والمستخدمون النشطون" : "Visits & active users"}</h3>
        <div className="admin-chart" dir="ltr"><ResponsiveContainer width="100%" height="100%"><AreaChart data={series}>
          <CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={18}/>
          <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={32}/><Tooltip contentStyle={tip}/><Legend/>
          <Area type="monotone" dataKey="visitors" name={ar ? "الزوار" : "Visitors"} stroke="#7aa2ff" fill="rgba(122,162,255,.18)" strokeWidth={2}/>
          <Area type="monotone" dataKey="active_users" name={ar ? "مستخدمون نشطون" : "Active users"} stroke="#f3c36b" fill="rgba(243,195,107,.2)" strokeWidth={2}/>
        </AreaChart></ResponsiveContainer></div></section>
      <section className="glass-panel"><h3 className="panel-h">{ar ? "التسجيلات والجلسات" : "Sign-ups & sessions"}</h3>
        <div className="admin-chart" dir="ltr"><ResponsiveContainer width="100%" height="100%"><BarChart data={series}>
          <CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={18}/>
          <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={32}/><Tooltip contentStyle={tip} cursor={{ fill: "rgba(255,255,255,.04)" }}/><Legend/>
          <Bar dataKey="signups" name={ar ? "تسجيلات" : "Sign-ups"} fill="#6ee7b7" radius={[4, 4, 0, 0]}/>
          <Bar dataKey="sessions" name={ar ? "جلسات" : "Sessions"} fill="#b48cff" radius={[4, 4, 0, 0]}/>
        </BarChart></ResponsiveContainer></div></section>
      <section className="glass-panel"><h3 className="panel-h">{ar ? "دقائق التركيز يومياً" : "Focus minutes per day"}</h3>
        <div className="admin-chart" dir="ltr"><ResponsiveContainer width="100%" height="100%"><AreaChart data={series}>
          <CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={18}/>
          <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={40}/><Tooltip contentStyle={tip}/>
          <Area type="monotone" dataKey="focus_minutes" name={ar ? "دقائق" : "Minutes"} stroke="#ff9a62" fill="rgba(255,154,98,.2)" strokeWidth={2}/>
        </AreaChart></ResponsiveContainer></div></section>
      <section className="glass-panel"><h3 className="panel-h"><Crown size={16}/>{ar ? "الأكثر تركيزاً هذا الأسبوع" : "Top focusers this week"}</h3>
        {data.top_week.length ? <ol className="admin-top">{data.top_week.map((u, i) => <li key={u.id}><span>{i + 1}</span><ProfileLink username={u.username}><b>{u.display_name || u.username}</b></ProfileLink><small>{formatDuration(Number(u.secs), lang)}</small></li>)}</ol>
          : <p className="muted">{ar ? "لا جلسات هذا الأسبوع بعد." : "No sessions this week yet."}</p>}</section>
    </div>
    <p className="muted small">{ar ? "الأيام بتوقيت UTC. الزائر = متصفح واحد في اليوم (معرّف عشوائي بلا بيانات شخصية). النشِط = حساب زار الموقع في ذلك اليوم." : "Days are in UTC. A visitor is one browser per day (random id, no personal data). Active = a signed-in account that visited that day."}</p>
  </>;
}

// ---------------------------------------------------------------- users

function UsersTab({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [total, setTotal] = useState(0);
  const [premiumCount, setPremiumCount] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const id = setTimeout(() => adminUsers(supabase!, query, PAGE, 0).then(r => { if (active) { setUsers(r.users); setTotal(r.total); setPremiumCount(r.premium || 0); setError(""); } })
      .catch(e => { if (active) setError(errText(ar, e)); }), 250);
    return () => { active = false; clearTimeout(id); };
  }, [query, ar, version]);

  const more = async () => { if (!users) return; const r = await adminUsers(supabase!, query, PAGE, users.length); setUsers([...users, ...r.users]); };
  const act = useCallback(async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setError("");
    try { await fn(); setVersion(v => v + 1); } catch (e) { setError(errText(ar, e)); } finally { setBusy(""); }
  }, [ar]);
  const suspend = (u: AdminUser) => {
    if (u.suspended) { void act(u.id, () => adminSetSuspended(supabase!, u.id, false)); return; }
    const reason = window.prompt(ar ? `سبب إيقاف ${u.username || u.email}؟` : `Reason for suspending ${u.username || u.email}?`, "");
    if (reason === null) return;
    void act(u.id, () => adminSetSuspended(supabase!, u.id, true, reason));
  };
  const togglePremium = (u: AdminUser) => {
    if (u.is_premium) {
      if (window.confirm(ar ? "إزالة الاشتراك المميز؟" : "Remove premium?")) void act(u.id, () => adminSetPremium(supabase!, u.id, false));
      return;
    }
    const raw = window.prompt(ar ? "عدد أيام الاشتراك المميز (اتركه فارغاً لاشتراك دائم):" : "Premium for how many days? (leave empty for no end date)", "30");
    if (raw === null) return;
    const days = raw.trim() ? Math.round(Number(raw)) : null;
    if (days !== null && (!Number.isFinite(days) || days < 1 || days > 3650)) { setError(ar ? "أدخل عدداً بين 1 و3650." : "Enter a number between 1 and 3650."); return; }
    void act(u.id, () => adminSetPremium(supabase!, u.id, true, days));
  };
  const toggleAdmin = (u: AdminUser) => {
    if (!window.confirm(u.is_admin ? (ar ? "إزالة صلاحية المشرف؟" : "Remove admin rights?") : (ar ? "منح صلاحية المشرف الكاملة لهذا الحساب؟" : "Give this account full admin rights?"))) return;
    void act(u.id, () => adminSetAdmin(supabase!, u.id, !u.is_admin));
  };

  return <section className="glass-panel">
    <div className="admin-toolbar">
      <label className="search-field"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={ar ? "ابحث بالبريد أو اسم المستخدم" : "Search email or username"} aria-label={ar ? "بحث" : "Search"}/></label>
      <span className="muted small">{ar ? `${n(total, ar)} مستخدم · ${n(premiumCount, ar)} مميز` : `${total} users · ${premiumCount} premium`}</span>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th>{ar ? "المستخدم" : "User"}</th><th>{ar ? "البريد" : "Email"}</th><th>{ar ? "انضم" : "Joined"}</th><th>{ar ? "آخر ظهور" : "Last seen"}</th><th>{ar ? "المستوى" : "Level"}</th><th>{ar ? "الجلسات" : "Sessions"}</th><th>{ar ? "التركيز" : "Focus"}</th><th>{ar ? "إجراءات" : "Actions"}</th></tr></thead>
      <tbody>{(users || []).map(u => <tr key={u.id} className={u.suspended ? "suspended" : ""}>
        <td><ProfileLink username={u.username} className="admin-user"><Avatar path={u.avatar_path} glyph={u.avatar} name={u.username || u.email} size={32}/>
          <span><b>{u.display_name || u.username || (ar ? "بلا اسم" : "No name")}</b><small><bdi>{u.username ? `@${u.username}` : "—"}</bdi></small></span></ProfileLink>
          <div className="admin-badges">{u.is_admin && <span className="chip focusing"><Shield size={11}/>{ar ? "مشرف" : "Admin"}</span>}
            {u.is_premium && <span className="chip premium" title={u.premium_until ? date(u.premium_until, ar) : ""}><Crown size={11}/>{ar ? "مميز" : "Premium"}{u.premium_until ? ` · ${date(u.premium_until, ar)}` : ""}</span>}
            {u.suspended && <span className="chip danger" title={u.suspended_reason || ""}><Ban size={11}/>{ar ? "موقوف" : "Suspended"}</span>}
            {u.leaderboard_visibility === "hidden" && <span className="chip"><EyeOff size={11}/>{ar ? "مخفي" : "Hidden"}</span>}
            {(u.providers || []).filter(p => p !== "email").map(p => <span key={p} className="chip">{p}</span>)}</div></td>
        <td dir="ltr" className="admin-email">{u.email || "—"}</td>
        <td>{date(u.created_at, ar)}</td><td>{ago(u.last_seen_at || u.last_sign_in_at, ar)}</td>
        <td>{n(u.level, ar)}</td><td>{n(u.sessions, ar)}</td><td>{formatDuration(u.focus_seconds, lang)}</td>
        <td><div className="admin-actions">
          <button className={u.suspended ? "btn-ghost" : "btn-danger"} disabled={busy === u.id} onClick={() => suspend(u)}>{u.suspended ? <><UserCheck size={13}/>{ar ? "إلغاء الإيقاف" : "Unsuspend"}</> : <><Ban size={13}/>{ar ? "إيقاف" : "Suspend"}</>}</button>
          <button className="btn-ghost" disabled={busy === u.id} onClick={() => void act(u.id, () => adminSetLeaderboardHidden(supabase!, u.id, u.leaderboard_visibility !== "hidden"))}>
            {u.leaderboard_visibility === "hidden" ? <><Eye size={13}/>{ar ? "إظهار في الترتيب" : "Show in ranks"}</> : <><EyeOff size={13}/>{ar ? "إخفاء من الترتيب" : "Hide from ranks"}</>}</button>
          <button className="btn-ghost" disabled={busy === u.id} onClick={() => togglePremium(u)}><Gem size={13}/>{u.is_premium ? (ar ? "إزالة المميز" : "Remove premium") : (ar ? "منح المميز" : "Give premium")}</button>
          <button className="btn-ghost subtle" disabled={busy === u.id} onClick={() => toggleAdmin(u)}><Shield size={13}/>{u.is_admin ? (ar ? "إزالة المشرف" : "Remove admin") : (ar ? "جعله مشرفاً" : "Make admin")}</button>
        </div></td>
      </tr>)}</tbody>
    </table></div>
    {users && users.length < total && <button className="btn-ghost admin-more" onClick={() => void more()}>{ar ? "عرض المزيد" : "Load more"}</button>}
    {users && !users.length && <p className="muted">{ar ? "لا نتائج." : "No results."}</p>}
  </section>;
}

// ---------------------------------------------------------------- payments

const METHOD: Record<string, { ar: string; en: string }> = { instapay: { ar: "إنستاباي", en: "InstaPay" }, wallet: { ar: "محفظة", en: "Wallet" }, bank: { ar: "بنك", en: "Bank" }, other: { ar: "أخرى", en: "Other" } };

function PaymentsTab({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [rows, setRows] = useState<AdminPremiumRequest[] | null>(null);
  const [config, setConfig] = useState<BillingConfig | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    adminPremiumRequests(supabase!, status).then(r => { if (active) setRows(r); }).catch(e => { if (active) setError(errText(ar, e)); });
    return () => { active = false; };
  }, [status, ar, version]);
  useEffect(() => { let active = true; getBillingConfig(supabase!).then(c => { if (active) setConfig(c); }).catch(() => undefined); return () => { active = false; }; }, []);

  const decide = async (r: AdminPremiumRequest, approve: boolean) => {
    let days: number | null = null, note = "";
    if (approve && r.plan === "lifetime") {
      if (!window.confirm(ar ? `منح ${r.username || r.email} اشتراكاً مميزاً دائماً؟` : `Give ${r.username || r.email} premium forever?`)) return;
    } else if (approve) {
      const raw = window.prompt(ar ? `عدد أيام المميز لـ ${r.username || r.email}:` : `Premium days for ${r.username || r.email}:`, r.plan === "yearly" ? "366" : "31");
      if (raw === null) return;
      days = Math.round(Number(raw));
      if (!Number.isFinite(days) || days < 1 || days > 3650) { setError(ar ? "أدخل عدداً بين 1 و3650." : "Enter a number between 1 and 3650."); return; }
    } else {
      const raw = window.prompt(ar ? "سبب الرفض (يظهر للمستخدم):" : "Reason for rejecting (shown to the user):", ar ? "لم نجد التحويل" : "We couldn't find this transfer");
      if (raw === null) return;
      note = raw;
    }
    setBusy(r.id); setError("");
    try { await adminDecidePremiumRequest(supabase!, r.id, approve, days, note); setVersion(v => v + 1); } catch (e) { setError(errText(ar, e)); } finally { setBusy(null); }
  };
  const save = async () => {
    if (!config) return;
    if (!(config.monthly_price > 0) || !(config.yearly_price > 0)) { setError(ar ? "الأسعار يجب أن تكون أكبر من صفر." : "Prices must be above zero."); return; }
    setError(""); setSaved(false);
    try { await adminSetBillingConfig(supabase!, config); setSaved(true); } catch (e) { setError(errText(ar, e)); }
  };
  const set = (k: keyof BillingConfig, v: string) => setConfig(c => c && { ...c, [k]: k.endsWith("price") ? Number(v.replace(/[^\d.]/g, "")) || 0 : v });

  return <>
    {error && <p className="form-error" role="alert">{error}</p>}
    <section className="glass-panel">
      <div className="admin-toolbar">
        <div className="seg-tabs small">{(["pending", "approved", "rejected"] as const).map(s => <button key={s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
          {s === "pending" ? (ar ? "قيد المراجعة" : "Pending") : s === "approved" ? (ar ? "مقبولة" : "Approved") : (ar ? "مرفوضة" : "Rejected")}</button>)}</div>
        <button className="btn-ghost" onClick={() => setVersion(v => v + 1)}><RefreshCw size={14}/>{ar ? "تحديث" : "Refresh"}</button>
      </div>
      {rows && !rows.length && <p className="muted">{status === "pending" ? (ar ? "لا طلبات جديدة." : "No new requests.") : (ar ? "لا شيء هنا." : "Nothing here.")}</p>}
      <ul className="pay-requests">{(rows || []).map(r => <li key={r.id}>
        <div className="pr-who"><ProfileLink username={r.username}><b>{r.display_name || r.username || r.email}</b></ProfileLink>
          <small dir="ltr">{r.email}</small>{r.is_premium && <span className="chip premium"><Crown size={11}/>{r.premium_until ? date(r.premium_until, ar) : "∞"}</span>}</div>
        <div className="pr-pay"><b>{Number(r.amount).toLocaleString(ar ? "ar-EG" : "en-US")} · {r.plan === "lifetime" ? (ar ? "للأبد" : "Forever") : r.plan === "yearly" ? (ar ? "سنوي" : "Yearly") : (ar ? "شهري" : "Monthly")}</b>
          <small>{METHOD[r.method]?.[lang] || r.method} · <bdi className="pr-ref">{r.reference}</bdi></small>{r.note && <small>“{r.note}”</small>}{r.admin_note && <small className="req-note">{r.admin_note}</small>}</div>
        <small className="pr-date">{date(r.created_at, ar, true)}</small>
        {r.status === "pending" && <div className="admin-actions">
          <button className="btn-glow" disabled={busy === r.id} onClick={() => void decide(r, true)}><Check size={13}/>{ar ? "موافقة" : "Approve"}</button>
          <button className="btn-danger" disabled={busy === r.id} onClick={() => void decide(r, false)}><X size={13}/>{ar ? "رفض" : "Reject"}</button></div>}
      </li>)}</ul>
    </section>

    {config && <section className="glass-panel">
      <h3 className="panel-h"><Wallet size={16}/>{ar ? "الأسعار وبيانات الدفع" : "Prices & payment details"}</h3>
      <p className="muted small">{ar ? "تظهر هذه البيانات للمستخدمين في صفحة الترقية. اترك الحقل فارغاً لإخفاء طريقة الدفع." : "Shown to users on the Upgrade page. Leave a method empty to hide it."}</p>
      <div className="pay-config">
        <label>{ar ? "السعر الشهري" : "Monthly price"}<input inputMode="decimal" value={config.monthly_price || ""} onChange={e => set("monthly_price", e.target.value)} dir="ltr"/></label>
        <label>{ar ? "السعر السنوي" : "Yearly price"}<input inputMode="decimal" value={config.yearly_price || ""} onChange={e => set("yearly_price", e.target.value)} dir="ltr"/></label>
        <label>{ar ? "سعر «للأبد» (0 = مخفي)" : "Forever price (0 = hidden)"}<input inputMode="decimal" value={config.lifetime_price || ""} placeholder="0" onChange={e => set("lifetime_price", e.target.value)} dir="ltr"/></label>
        <label>{ar ? "العملة" : "Currency"}<input value={config.currency} maxLength={8} onChange={e => set("currency", e.target.value.toUpperCase())} dir="ltr"/></label>
        <label>{ar ? "عنوان إنستاباي" : "InstaPay address"}<input value={config.instapay} maxLength={120} onChange={e => set("instapay", e.target.value)} dir="ltr" placeholder="name@instapay"/></label>
        <label>{ar ? "رقم المحفظة (فودافون كاش…)" : "Wallet number (Vodafone Cash…)"}<input value={config.wallet} maxLength={120} onChange={e => set("wallet", e.target.value)} dir="ltr" placeholder="010…"/></label>
        <label>{ar ? "بيانات الحساب البنكي" : "Bank account details"}<input value={config.bank} maxLength={400} onChange={e => set("bank", e.target.value)}/></label>
        <label className="wide">{ar ? "تعليمات إضافية" : "Extra instructions"}<textarea value={config.instructions} maxLength={1000} rows={3} onChange={e => set("instructions", e.target.value)}/></label>
      </div>
      <div className="admin-actions"><button className="btn-glow" onClick={() => void save()}><Save size={14}/>{ar ? "حفظ" : "Save"}</button>{saved && <span className="form-ok">{ar ? "تم الحفظ" : "Saved"}</span>}</div>
    </section>}
  </>;
}

// ---------------------------------------------------------------- groups / messages / log

function GroupsTab({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<AdminGroup[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const id = setTimeout(() => adminGroups(supabase!, query).then(g => { if (active) setGroups(g); }).catch(e => { if (active) setError(errText(ar, e)); }), 250);
    return () => { active = false; clearTimeout(id); };
  }, [query, ar, version]);
  const remove = async (g: AdminGroup) => {
    if (!window.confirm(ar ? `حذف المجموعة «${g.name}» نهائياً مع رسائلها؟ لا يمكن التراجع.` : `Permanently delete “${g.name}” and its messages? This can't be undone.`)) return;
    try { await adminDeleteGroup(supabase!, g.id); setVersion(v => v + 1); } catch (e) { setError(errText(ar, e)); }
  };
  return <section className="glass-panel">
    <div className="admin-toolbar"><label className="search-field"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={ar ? "ابحث باسم المجموعة" : "Search group name"}/></label></div>
    {error && <p className="form-error">{error}</p>}
    <div className="admin-table-wrap"><table className="admin-table">
      <thead><tr><th>{ar ? "المجموعة" : "Group"}</th><th>{ar ? "النوع" : "Type"}</th><th>{ar ? "المالك" : "Owner"}</th><th>{ar ? "الأعضاء" : "Members"}</th><th>{ar ? "الرسائل" : "Messages"}</th><th>{ar ? "أُنشئت" : "Created"}</th><th/></tr></thead>
      <tbody>{(groups || []).map(g => <tr key={g.id}><td><b>{g.name}</b></td><td>{g.is_public ? (ar ? "عامة" : "Public") : (ar ? "سرية" : "Secret")}</td>
        <td><ProfileLink username={g.owner_username}><bdi>@{g.owner_username || "—"}</bdi></ProfileLink></td><td>{n(g.members, ar)}</td><td>{n(g.messages, ar)}</td><td>{date(g.created_at, ar)}</td>
        <td><button className="btn-danger" onClick={() => void remove(g)}><Trash2 size={13}/>{ar ? "حذف" : "Delete"}</button></td></tr>)}</tbody>
    </table></div>
    {groups && !groups.length && <p className="muted">{ar ? "لا مجموعات." : "No groups."}</p>}
  </section>;
}

function MessagesTab({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [messages, setMessages] = useState<AdminMessage[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    adminMessages(supabase!, 150).then(m => { if (active) setMessages(m); }).catch(e => { if (active) setError(errText(ar, e)); });
    return () => { active = false; };
  }, [ar, version]);
  const remove = async (m: AdminMessage) => {
    if (!window.confirm(ar ? "حذف هذه الرسالة نهائياً؟" : "Permanently delete this message?")) return;
    try { await adminDeleteMessage(supabase!, m.id); setVersion(v => v + 1); } catch (e) { setError(errText(ar, e)); }
  };
  return <section className="glass-panel">
    {error && <p className="form-error">{error}</p>}
    {messages && !messages.length && <p className="muted">{ar ? "لا رسائل بعد." : "No messages yet."}</p>}
    <ul className="admin-messages">{(messages || []).map(m => <li key={m.id}>
      <div><small><ProfileLink username={m.username}><b>{m.display_name || m.username || "—"}</b></ProfileLink> · {m.group_name} · {date(m.created_at, ar, true)}</small><p>{m.body}</p></div>
      <button className="btn-danger" onClick={() => void remove(m)} aria-label={ar ? "حذف" : "Delete"}><Trash2 size={13}/></button>
    </li>)}</ul>
  </section>;
}

const ACTION_LABEL: Record<string, { ar: string; en: string }> = {
  suspend: { ar: "إيقاف", en: "Suspended" }, unsuspend: { ar: "إلغاء إيقاف", en: "Unsuspended" }, grant_admin: { ar: "منح صلاحية مشرف", en: "Granted admin" },
  revoke_admin: { ar: "إزالة صلاحية مشرف", en: "Removed admin" }, hide_leaderboard: { ar: "إخفاء من الترتيب", en: "Hid from leaderboards" },
  show_leaderboard: { ar: "إظهار في الترتيب", en: "Showed on leaderboards" }, grant_premium: { ar: "منح المميز", en: "Granted premium" }, approve_payment: { ar: "قبول دفعة", en: "Approved payment" }, reject_payment: { ar: "رفض دفعة", en: "Rejected payment" }, update_billing: { ar: "تعديل بيانات الدفع", en: "Updated payment details" }, revoke_premium: { ar: "إزالة المميز", en: "Removed premium" }, delete_group: { ar: "حذف مجموعة", en: "Deleted group" }, delete_message: { ar: "حذف رسالة", en: "Deleted message" },
};

function LogTab({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [rows, setRows] = useState<AdminAction[] | null>(null);
  useEffect(() => { let active = true; adminRecentActions(supabase!).then(r => { if (active) setRows(r); }).catch(() => { if (active) setRows([]); }); return () => { active = false; }; }, []);
  return <section className="glass-panel">
    {rows && !rows.length && <p className="muted">{ar ? "لا إجراءات بعد." : "No actions yet."}</p>}
    <ul className="history-list">{(rows || []).map(a => <li key={a.id}><span className="h-icon"><Shield size={15}/></span>
      <div><b>{ACTION_LABEL[a.action]?.[lang] || a.action}{a.target_username ? ` · @${a.target_username}` : (a.details as { name?: string })?.name ? ` · ${(a.details as { name?: string }).name}` : ""}</b>
        <small>{ar ? "بواسطة" : "by"} @{a.admin_username || "—"}{(a.details as { reason?: string })?.reason ? ` · ${(a.details as { reason?: string }).reason}` : ""}</small></div>
      <span/><time>{date(a.created_at, ar, true)}</time></li>)}</ul>
  </section>;
}
