"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Flame, KeyRound, Lock, LogOut, Play, Plus, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import {
  createGroup, fetchRoomMembers, fetchRoomMessages, GroupSummary, joinGroup, joinGroupByCode, leaveGroup, listGroups,
  RoomMember, RoomMessage, RoomStatus, sendRoomMessage, setRoomPresence,
} from "@/lib/hama-data";
import { Avatar, ProfileLink, SignInRequired, useNav } from "@/components/game-ui";
import { getAutoStatus, setOpenRoom, subscribeAutoStatus } from "@/lib/focus-presence";

const PRESENCE_HEARTBEAT_MS = 60_000;
const ROSTER_REFRESH_MS = 30_000;

const genericError = (ar: boolean) => ar ? "حدث خطأ. حاول مرة أخرى." : "Something went wrong. Please try again.";

// ================================================================ groups list

export function GroupsView({ lang, userId }: { lang: Language; userId: string | null }) {
  const ar = lang === "ar";
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [name, setName] = useState("");
  const [secret, setSecret] = useState(false);
  const [code, setCode] = useState("");
  const load = () => setVersion(v => v + 1);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    // Refresh so "focusing now" counts stay current while the page is open.
    const refresh = setInterval(() => listGroups(supabase!).then(list => { if (active) setGroups(list); }).catch(() => undefined), ROSTER_REFRESH_MS);
    listGroups(supabase).then(list => { if (active) { setGroups(list); setError(""); } })
      .catch(() => { if (active) setError(genericError(ar)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; clearInterval(refresh); };
  }, [userId, ar, version]);

  if (!supabase || !userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;
  const room = roomId ? groups.find(g => g.id === roomId) : null;
  if (room) return <RoomView lang={lang} group={room} userId={userId} onLeave={() => { setRoomId(null); load(); }}/>;

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key); setError(""); setNotice("");
    try { await action(); load(); } catch (e) {
      const msg = String((e as { message?: string })?.message || "");
      setError(msg.includes("invalid invite code") ? (ar ? "رمز الدعوة غير صحيح." : "That invite code isn't valid.")
        : msg.includes("full") ? (ar ? "المجموعة ممتلئة." : "That group is full.")
        : msg.includes("too many") ? (ar ? "وصلت إلى الحد الأقصى من المجموعات." : "You've reached the group limit.") : genericError(ar));
    } finally { setBusy(null); }
  };
  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) { setError(ar ? "اكتب اسماً للمجموعة." : "Enter a group name."); return; }
    void run("create", async () => {
      const created = await createGroup(supabase!, clean, secret);
      setName(""); setSecret(false);
      setNotice(secret ? (ar ? `أُنشئت المجموعة السرية. رمز الدعوة: ${created.invite_code}` : `Secret group created. Invite code: ${created.invite_code}`) : (ar ? "أُنشئت المجموعة." : "Group created."));
    });
  };
  const onJoinCode = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 6) { setError(ar ? "اكتب رمز الدعوة كاملاً." : "Enter the full invite code."); return; }
    void run("code", async () => {
      const g = await joinGroupByCode(supabase!, code);
      setCode(""); setNotice(ar ? `انضممت إلى «${g.name}».` : `You joined “${g.name}”.`);
    });
  };

  const mine = groups.filter(g => g.is_member), others = groups.filter(g => !g.is_member);
  const card = (g: GroupSummary) => <article className={`group-card-v2 ${g.focusing_count > 0 ? "live" : ""}`} key={g.id}>
    <div className="gc-head">
      <span className="gc-icon">{g.is_public ? <Users size={20}/> : <Lock size={18}/>}</span>
      <div className="gc-title"><h3>{g.name}</h3><small>{g.is_public ? (ar ? "عامة" : "Public") : (ar ? "سرية" : "Secret")}{g.is_owner && <> · {ar ? "أنت المالك" : "Owner"}</>}</small></div>
    </div>
    <div className="gc-stats">
      <span><Users size={14}/>{g.member_count} {ar ? "عضو" : g.member_count === 1 ? "member" : "members"}</span>
      <span className={g.focusing_count > 0 ? "on" : ""}><Flame size={14}/>{g.focusing_count} {ar ? "يركّزون الآن" : "focusing now"}</span>
    </div>
    {g.is_member
      ? <div className="gc-actions"><button className="btn-glow" onClick={() => setRoomId(g.id)}>{ar ? "فتح المجموعة" : "Open group"}</button>
        {!g.is_owner && <button className="btn-ghost subtle" disabled={busy === g.id} onClick={() => void run(g.id, () => leaveGroup(supabase!, userId, g.id))}>{ar ? "مغادرة" : "Leave"}</button>}</div>
      : <div className="gc-actions"><button className="btn-glow" disabled={busy === g.id} onClick={() => void run(g.id, () => joinGroup(supabase!, userId, g.id))}>{ar ? "انضمام" : "Join"}</button></div>}
  </article>;

  return <div className="game-page">
    <header className="page-hero"><div><p>{ar ? "اعمل بجوار الآخرين" : "Work beside others"}</p><h1>{ar ? "مجموعات التركيز" : "Study groups"}</h1></div></header>
    <div className="group-tools">
      <form className="glass-panel group-form" onSubmit={onCreate}>
        <h3 className="panel-h"><Plus size={16}/>{ar ? "مجموعة جديدة" : "New group"}</h3>
        <input value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={ar ? "اسم المجموعة" : "Group name"} aria-label={ar ? "اسم المجموعة" : "Group name"}/>
        <label className="secret-toggle"><input type="checkbox" checked={secret} onChange={e => setSecret(e.target.checked)}/>
          <span><b><Lock size={13}/>{ar ? "مجموعة سرية" : "Secret group"}</b><small>{ar ? "لا تظهر في القائمة؛ الانضمام برمز دعوة فقط" : "Hidden from the list; join with an invite code only"}</small></span></label>
        <button className="btn-glow" disabled={busy === "create"}>{ar ? "إنشاء" : "Create"}</button>
      </form>
      <form className="glass-panel group-form" onSubmit={onJoinCode}>
        <h3 className="panel-h"><KeyRound size={16}/>{ar ? "الانضمام برمز" : "Join with a code"}</h3>
        <input value={code} maxLength={12} dir="ltr" className="code-input" onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="ABCD2345" aria-label={ar ? "رمز الدعوة" : "Invite code"}/>
        <p className="muted small">{ar ? "اطلب الرمز من صاحب المجموعة." : "Ask the group owner for the code."}</p>
        <button className="btn-ghost" disabled={busy === "code"}>{ar ? "انضمام" : "Join"}</button>
      </form>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-notice" role="status"><Check size={15}/>{notice}</p>}
    <section><h2 className="section-h">{ar ? "مجموعاتي" : "My groups"}</h2>
      {mine.length ? <div className="group-grid-v2">{mine.map(card)}</div>
        : <p className="muted">{loading ? (ar ? "جارٍ التحميل…" : "Loading…") : (ar ? "لم تنضم إلى أي مجموعة بعد." : "You haven't joined a group yet.")}</p>}</section>
    <section><h2 className="section-h">{ar ? "مجموعات عامة" : "Public groups"}</h2>
      {others.length ? <div className="group-grid-v2">{others.map(card)}</div>
        : <p className="muted">{loading ? "…" : (ar ? "لا توجد مجموعات عامة أخرى." : "No other public groups.")}</p>}</section>
  </div>;
}

// ================================================================ group page

const statusLabel = (status: RoomStatus, ar: boolean) => ({
  idle: ar ? "حاضر" : "Present", focusing: ar ? "يركّز الآن" : "Focusing", break: ar ? "استراحة" : "On break", offline: ar ? "غير متصل" : "Offline",
})[status];
const statusRank = { focusing: 0, break: 1, idle: 2, offline: 3 } as const;

function RoomView({ lang, group, userId, onLeave }: { lang: Language; group: GroupSummary; userId: string; onLeave: () => void }) {
  const ar = lang === "ar";
  const { go } = useNav();
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  // Your presence follows the Focus timer (focusing itself comes from your real session).
  const [status, setStatus] = useState<RoomStatus>(() => getAutoStatus());
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const statusRef = useRef(status);
  const chatEnd = useRef<HTMLDivElement>(null);

  const refreshMembers = useCallback(async () => {
    if (!supabase) return;
    try { setMembers(await fetchRoomMembers(supabase, group.id)); } catch { /* keep last known roster */ }
  }, [group.id]);

  // Initial load + realtime chat. postgres_changes respects RLS, so only members receive events.
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    void (async () => {
      try {
        const [roster, history] = await Promise.all([fetchRoomMembers(client, group.id), fetchRoomMessages(client, group.id)]);
        if (active) { setMembers(roster); setMessages(history); }
      } catch { if (active) setError(genericError(ar)); }
    })();
    const filter = `group_id=eq.${group.id}`;
    const channel = client.channel(`room:${group.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "group_messages", filter }, ({ new: row }) => {
        const incoming = row as RoomMessage;
        setMessages(v => v.some(m => m.id === incoming.id) ? v : [...v, incoming].slice(-200));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "room_presence", filter }, () => void refreshMembers())
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter }, () => void refreshMembers())
      .subscribe();
    // Focusing status and today's time come from sessions, so poll the roster too.
    const poll = setInterval(() => void refreshMembers(), ROSTER_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(poll);
      void client.removeChannel(channel);
      setOpenRoom(null);
      const auto = getAutoStatus();
      void setRoomPresence(client, userId, group.id, auto === "idle" ? "offline" : auto).catch(() => undefined);
    };
  }, [group.id, userId, ar, refreshMembers]);

  useEffect(() => {
    setOpenRoom(group.id);
    return subscribeAutoStatus(next => setStatus(next));
  }, [group.id]);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    statusRef.current = status;
    const publish = () => setRoomPresence(client, userId, group.id, statusRef.current).then(refreshMembers).catch(err => console.warn("[hama] room presence failed", err));
    void publish();
    const beat = setInterval(publish, PRESENCE_HEARTBEAT_MS);
    return () => clearInterval(beat);
  }, [status, group.id, userId, refreshMembers]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  const send = async () => {
    const body = message.trim();
    if (!body || !supabase) return;
    if (body.length > 1000) { setError(ar ? "الرسالة طويلة جداً" : "Message is too long"); return; }
    setMessage("");
    try {
      const saved = await sendRoomMessage(supabase, userId, group.id, body);
      setMessages(v => v.some(m => m.id === saved.id) ? v : [...v, saved]);
      setError("");
    } catch { setMessage(body); setError(genericError(ar)); }
  };
  const copyCode = async () => {
    if (!group.invite_code) return;
    try { await navigator.clipboard.writeText(group.invite_code); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };

  const sorted = [...members].sort((a, b) => statusRank[a.status] - statusRank[b.status] || (b.today_seconds ?? -1) - (a.today_seconds ?? -1));
  const maxToday = Math.max(1, ...members.map(m => m.today_seconds || 0));
  const groupToday = members.reduce((sum, m) => sum + (m.today_seconds || 0), 0);
  const focusingNow = members.filter(m => m.status === "focusing").length;
  const names = new Map(members.map(m => [m.user_id, m.display_name || m.username || "—"]));
  const usernames = new Map(members.map(m => [m.user_id, m.username]));
  const time = (iso: string) => new Date(iso).toLocaleTimeString(ar ? "ar" : "en", { hour: "2-digit", minute: "2-digit" });

  return <div className="game-page group-page">
    <header className="glass-panel group-hero">
      <div className="gh-main">
        <p className="gh-kicker">{group.is_public ? <><Users size={13}/>{ar ? "مجموعة عامة" : "Public group"}</> : <><Lock size={13}/>{ar ? "مجموعة سرية" : "Secret group"}</>}</p>
        <h1>{group.name}</h1>
        <div className="gh-stats">
          <span><Users size={15}/>{members.length} {ar ? "عضو" : "members"}</span>
          <span className={focusingNow ? "on" : ""}><Flame size={15}/>{focusingNow} {ar ? "يركّزون الآن" : "focusing now"}</span>
          <span><b>{formatDuration(groupToday, lang)}</b> {ar ? "تركيز المجموعة اليوم" : "group focus today"}</span>
        </div>
      </div>
      <div className="gh-actions">
        <button className="btn-glow" onClick={() => go({ view: "focus" })}><Play size={16}/>
          {status === "focusing" ? (ar ? "أنت تركّز · العودة" : "You're focusing · Return") : status === "break" ? (ar ? "في استراحة · العودة" : "On a break · Return") : (ar ? "ابدأ التركيز" : "Start focusing")}</button>
        {group.invite_code && <button className="invite-chip" onClick={copyCode} title={ar ? "انسخ رمز الدعوة" : "Copy invite code"}>
          <KeyRound size={14}/><span dir="ltr">{group.invite_code}</span>{copied ? <Check size={14}/> : <Copy size={14}/>}</button>}
        <button className="btn-ghost subtle" onClick={onLeave}><LogOut size={15}/>{ar ? "رجوع" : "Back"}</button>
      </div>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}

    <div className="group-layout">
      <section className="glass-panel member-board">
        <h3 className="panel-h"><Users size={16}/>{ar ? "الأعضاء · تركيز اليوم" : "Members · today's focus"}</h3>
        <ul>{sorted.map(m => <li key={m.user_id} className={`member-row s-${m.status} ${m.user_id === userId ? "me" : ""}`}>
          <ProfileLink username={m.username} className="mr-who">
            <span className="mr-avatar"><Avatar path={m.avatar_path} glyph={m.avatar} name={m.username} userId={m.user_id} size={42} frame={m.frame} effect={m.effect}/>
              {m.status !== "offline" && <span className={`presence ${m.status === "focusing" ? "focusing" : "online"}`}/>}</span>
            <span className="mr-text"><b>{m.display_name || m.username || "—"}{m.user_id === userId && <small> ({ar ? "أنت" : "you"})</small>}</b>
              <small className={`mr-status s-${m.status}`}>{statusLabel(m.status, ar)}{m.role === "owner" && <> · {ar ? "المالك" : "owner"}</>}</small></span>
          </ProfileLink>
          <div className="mr-today">
            {m.today_seconds === null ? <small className="muted">{ar ? "مخفي" : "hidden"}</small> : <>
              <b>{formatDuration(m.today_seconds, lang)}</b>
              <div className="mr-bar"><i style={{ width: `${(m.today_seconds / maxToday) * 100}%` }}/></div></>}
          </div>
        </li>)}</ul>
      </section>

      <aside className="glass-panel group-chat">
        <h3 className="panel-h">{ar ? "المحادثة" : "Chat"}</h3>
        <div className="chat-messages">{messages.length ? messages.map(m => <p className={m.user_id === userId ? "own" : ""} key={m.id}>
          {m.user_id !== userId && <ProfileLink username={usernames.get(m.user_id)} className="chat-author">{names.get(m.user_id) || (ar ? "عضو سابق" : "Former member")}</ProfileLink>}{m.body}<time>{time(m.created_at)}</time></p>)
          : <p className="chat-empty">{ar ? "ابدأ التشجيع بهدوء" : "Send a quiet encouragement"}</p>}<div ref={chatEnd}/></div>
        <div className="chat-input"><input value={message} maxLength={1000} onChange={e => setMessage(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void send(); }} placeholder={ar ? "رسالة" : "Message"} aria-label={ar ? "رسالة" : "Message"}/><button onClick={() => void send()} aria-label={ar ? "إرسال" : "Send"}>↑</button></div>
      </aside>
    </div>
  </div>;
}
