"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LockKeyhole, Search, UserCheck, UserPlus, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import {
  createGroup, fetchRoomMembers, fetchRoomMessages, GroupSummary, joinGroup, leaveGroup, listFollowing, listGroups, PublicProfile,
  RoomMember, RoomMessage, RoomStatus, searchProfiles, sendRoomMessage, setFollowing, setRoomPresence,
} from "@/lib/hama-data";

const PRESENCE_HEARTBEAT_MS = 60_000;

const genericError = (ar: boolean) => ar ? "حدث خطأ. حاول مرة أخرى." : "Something went wrong. Please try again.";

function SignInRequired({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  return <div className="e-panel empty-content"><LockKeyhole size={30}/><h3>{ar ? "سجّل الدخول لاستخدام هذه الميزة" : "Sign in to use this feature"}</h3></div>;
}

export function GroupsView({ lang, userId }: { lang: Language; userId: string | null }) {
  const ar = lang === "ar";
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [room, setRoom] = useState<GroupSummary | null>(null);
  const [version, setVersion] = useState(0);
  const load = () => setVersion(v => v + 1);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    listGroups(supabase).then(list => { if (active) { setGroups(list); setError(""); } })
      .catch(() => { if (active) setError(genericError(ar)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, ar, version]);

  if (!supabase || !userId) return <div className="content-page"><SignInRequired lang={lang}/></div>;
  if (room) return <RoomView lang={lang} group={room} userId={userId} onLeave={() => { setRoom(null); load(); }}/>;

  const run = async (id: string, action: () => Promise<void>) => {
    setBusy(id);
    try { await action(); load(); } catch { setError(genericError(ar)); } finally { setBusy(null); }
  };
  const onCreate = () => {
    const name = window.prompt(ar ? "اسم المجموعة" : "Group name")?.trim();
    if (!name) return;
    if (name.length > 80) { setError(ar ? "الاسم طويل جداً (80 حرفاً كحد أقصى)" : "Name is too long (80 characters max)"); return; }
    void run("create", () => createGroup(supabase!, userId, name));
  };

  return <div className="content-page">
    <div className="content-head"><div><p>{ar ? "اعمل بجوار الآخرين" : "Work beside others"}</p><h1>{ar ? "مجموعات التركيز" : "Study groups"}</h1></div>
      <button className="primary-cta small" disabled={busy === "create"} onClick={onCreate}>+ {ar ? "إنشاء مجموعة" : "Create group"}</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <div className="group-grid">{groups.length ? groups.map(g => <article className="group-card" key={g.id}>
      <div className="group-art"><Users/><b>{g.focusing_count} {ar ? "يركّزون الآن" : "focusing now"}</b></div>
      <p>{g.category}{!g.is_public && <> · <LockKeyhole size={10}/> {ar ? "خاصة" : "Private"}</>}</p>
      <h3>{g.name}</h3>
      <div className="group-meta"><span><Users size={14}/>{g.member_count} {ar ? "عضو" : g.member_count === 1 ? "member" : "members"}</span>{g.is_owner && <span>{ar ? "أنت المالك" : "You own this"}</span>}</div>
      {g.is_member
        ? <><button className="joined" onClick={() => setRoom(g)}>{ar ? "فتح الغرفة" : "Open room"}</button>
          {!g.is_owner && <button className="group-leave" disabled={busy === g.id} onClick={() => void run(g.id, () => leaveGroup(supabase!, userId, g.id))}>{ar ? "مغادرة المجموعة" : "Leave group"}</button>}</>
        : <button className="join" disabled={busy === g.id} onClick={() => void run(g.id, () => joinGroup(supabase!, userId, g.id))}>{ar ? "انضمام" : "Join"}</button>}
    </article>) : <div className="empty-content"><Users size={30}/><h3>{loading ? (ar ? "جارٍ التحميل…" : "Loading…") : (ar ? "لا توجد مجموعات بعد" : "No groups yet")}</h3></div>}</div>
  </div>;
}

const statusLabel = (status: RoomStatus, ar: boolean) => ({
  idle: ar ? "حاضر" : "Present", focusing: ar ? "يركّز" : "Focusing", break: ar ? "استراحة" : "On break", offline: ar ? "غير متصل" : "Offline",
})[status];

function RoomView({ lang, group, userId, onLeave }: { lang: Language; group: GroupSummary; userId: string; onLeave: () => void }) {
  const ar = lang === "ar";
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [status, setStatus] = useState<RoomStatus>("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const statusRef = useRef(status);
  const chatEnd = useRef<HTMLDivElement>(null);

  const refreshMembers = useCallback(async () => {
    if (!supabase) return;
    try { setMembers(await fetchRoomMembers(supabase, group.id)); } catch { /* keep last known roster */ }
  }, [group.id]);

  // Initial load + realtime. postgres_changes is filtered by the same RLS
  // policies as normal reads, so only members of this group receive events.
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
      .subscribe(state => { if (active) setLive(state === "SUBSCRIBED"); });
    // Presence older than 3 minutes is reported offline by the server; poll so the roster ages out.
    const poll = setInterval(() => void refreshMembers(), PRESENCE_HEARTBEAT_MS);
    return () => {
      active = false;
      clearInterval(poll);
      void client.removeChannel(channel);
      void setRoomPresence(client, userId, group.id, "offline").catch(() => undefined);
    };
  }, [group.id, userId, ar, refreshMembers]);

  // Publish own status now and on a heartbeat so it doesn't go stale.
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    statusRef.current = status;
    const publish = () => setRoomPresence(client, userId, group.id, statusRef.current).then(refreshMembers).catch(() => setError(genericError(ar)));
    void publish();
    const beat = setInterval(publish, PRESENCE_HEARTBEAT_MS);
    return () => clearInterval(beat);
  }, [status, group.id, userId, ar, refreshMembers]);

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

  const names = new Map(members.map(m => [m.user_id, m.display_name || m.username || "—"]));
  const others = members.filter(m => m.user_id !== userId);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(ar ? "ar" : "en", { hour: "2-digit", minute: "2-digit" });

  return <div className="room-page">
    <header className="room-header"><div><p>{ar ? "غرفة تركيز" : "Focus room"} · {live ? (ar ? "متصل مباشرة" : "Live") : (ar ? "جارٍ الاتصال…" : "Connecting…")}</p><h1>{group.name}</h1></div>
      <button onClick={onLeave}>{ar ? "خروج من الغرفة" : "Exit room"}</button></header>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <div className="room-layout">
      <section className="room-stage">
        <div className="room-lamps"/>
        <ul className="room-roster" aria-label={ar ? "الأعضاء" : "Members"}>
          {others.length ? others.map(m => <li key={m.user_id} className={m.status}><span>{m.avatar || "◉"}</span><b>{m.display_name || m.username || "—"}</b><small>{statusLabel(m.status, ar)}</small></li>)
            : <li className="room-roster-empty">{ar ? "لا يوجد أعضاء آخرون بعد" : "No other members yet"}</li>}
        </ul>
        <div className="room-table"><div className="room-seat self"><span>هـ</span><b>{ar ? "أنت" : "You"}</b><small>{statusLabel(status, ar)}</small></div></div>
        <div className="room-controls">
          <button className={status === "focusing" ? "active" : ""} onClick={() => setStatus(status === "focusing" ? "idle" : "focusing")}>{status === "focusing" ? (ar ? "إنهاء" : "Stop") : (ar ? "تركيز" : "Focus")}</button>
          <button className={status === "break" ? "active" : ""} onClick={() => setStatus(status === "break" ? "idle" : "break")}>{ar ? "استراحة" : "Break"}</button>
        </div>
      </section>
      <aside className="room-chat"><h3>{ar ? "المحادثة" : "Room chat"}</h3>
        <div className="chat-messages">{messages.length ? messages.map(m => <p className={m.user_id === userId ? "own" : ""} key={m.id}>
          {m.user_id !== userId && <b className="chat-author">{names.get(m.user_id) || (ar ? "عضو سابق" : "Former member")}</b>}{m.body}<time>{time(m.created_at)}</time></p>)
          : <p className="chat-empty">{ar ? "ابدأ التشجيع بهدوء" : "Send a quiet encouragement"}</p>}<div ref={chatEnd}/></div>
        <div className="chat-input"><input value={message} maxLength={1000} onChange={e => setMessage(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void send(); }} placeholder={ar ? "رسالة" : "Message"} aria-label={ar ? "رسالة" : "Message"}/><button onClick={() => void send()} aria-label={ar ? "إرسال" : "Send"}>↑</button></div>
      </aside>
    </div>
  </div>;
}

export function PeopleView({ lang, userId }: { lang: Language; userId: string | null }) {
  const ar = lang === "ar";
  const [following, setFollowingList] = useState<PublicProfile[]>([]);
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    listFollowing(supabase).then(list => { if (active) setFollowingList(list); }).catch(() => { if (active) setError(genericError(ar)); });
    return () => { active = false; };
  }, [userId, ar, version]);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    const timeout = setTimeout(() => {
      searchProfiles(supabase!, query).then(r => { if (active) setResults(r); }).catch(() => { if (active) setError(genericError(ar)); });
    }, 300);
    return () => { active = false; clearTimeout(timeout); };
  }, [query, userId, ar]);

  if (!supabase || !userId) return <div className="content-page"><SignInRequired lang={lang}/></div>;

  const toggle = async (person: PublicProfile) => {
    setBusy(person.id);
    try {
      await setFollowing(supabase!, userId, person.id, !person.is_following);
      setResults(v => v.map(p => p.id === person.id ? { ...p, is_following: !person.is_following } : p));
      setVersion(v => v + 1);
      setError("");
    } catch { setError(genericError(ar)); } finally { setBusy(null); }
  };
  const card = (person: PublicProfile) => <div className="e-panel friend-card" key={person.id}>
    <div className="friend-avatar">{person.avatar || person.username?.[0]?.toUpperCase()}</div>
    <div><h3>{person.display_name || person.username}</h3><p>@{person.username}</p>{person.bio && <p>{person.bio}</p>}</div>
    <button disabled={busy === person.id} onClick={() => void toggle(person)} aria-pressed={person.is_following}>
      {person.is_following ? <><UserCheck size={14}/> {ar ? "تتابعه" : "Following"}</> : <><UserPlus size={14}/> {ar ? "متابعة" : "Follow"}</>}
    </button>
  </div>;

  return <div className="content-page">
    <div className="content-head"><div><p>{ar ? "المنحى المشترك" : "Shared momentum"}</p><h1>{ar ? "الأشخاص" : "People"}</h1></div></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <h2 className="people-heading">{ar ? "تتابعهم" : "Following"} · {following.length}</h2>
    {following.length ? <div className="friend-grid">{following.map(card)}</div>
      : <p className="muted-center people-empty">{ar ? "لا تتابع أحداً بعد. ابحث عن أشخاص بالأسفل." : "You aren't following anyone yet. Find people below."}</p>}
    <h2 className="people-heading">{ar ? "اكتشف" : "Discover"}</h2>
    <label className="quick-task people-search"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={ar ? "ابحث باسم المستخدم" : "Search by username"} aria-label={ar ? "بحث" : "Search"}/></label>
    {results.length ? <div className="friend-grid">{results.map(card)}</div>
      : <div className="e-panel empty-content"><Users size={30}/><h3>{ar ? "لا يوجد مستخدمون مطابقون" : "No matching users"}</h3></div>}
  </div>;
}

