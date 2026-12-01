"use client";

import { PointerEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Camera, Check, Clock3, Flame, Gem, Hourglass, ImageOff, Lock, Palette, Pencil, Star, Target, Trophy, UserCheck, UserMinus, UserPlus, Users, X } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration, heatmapGrid, levelProgress, levelTitle, todayIn } from "@/lib/progress";
import { ACHIEVEMENTS } from "@/lib/achievements";
import { AVATAR_OUTPUT, AvatarError, cropRect, validateAvatarDimensions, validateAvatarFile } from "@/lib/avatar-image";
import {
  cancelFriendRequest, FullProfile, getMyProfile, getProfile, ProfileSettings, Relationship, removeAvatar, removeFriend, replaceAvatar,
  respondFriendRequest, sendFriendRequest, updateProfile,
} from "@/lib/social-data";
import { AchievementBadge, Avatar, displayName, LevelBadge, RarityTag, SignInRequired, TitleTag, useNav, WorldMini, XpBar } from "@/components/game-ui";
import { getProfileExtras, ProfileExtras } from "@/lib/progression-data";

type Tab = "overview" | "stats" | "achievements" | "activity" | "world" | "groups";

export function ProfilePage({ lang, username, userId, onOwnProfileChanged }: {
  lang: Language; username: string | null; userId: string | null; onOwnProfileChanged: (p: FullProfile) => void;
}) {
  const ar = lang === "ar";
  const { go } = useNav();
  const [profile, setProfile] = useState<FullProfile | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);
  const [extras, setExtras] = useState<{ key: string; data: ProfileExtras | null } | null>(null);
  const extrasKey = profile?.username || null;

  useEffect(() => {
    if (!supabase || !extrasKey) return;
    let active = true;
    getProfileExtras(supabase, extrasKey).then(data => { if (active) setExtras({ key: extrasKey, data }); }).catch(() => undefined);
    return () => { active = false; };
  }, [extrasKey, version]);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    (username ? getProfile(supabase, username) : getMyProfile(supabase))
      .then(p => { if (!active) return; setProfile(p); setState(p ? "ready" : "missing"); if (p?.relationship === "self") onOwnProfileChanged(p); })
      .catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, [username, userId, version, onOwnProfileChanged]);

  if (!supabase || !userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;
  if (state === "loading" && !profile) return <div className="game-page"><div className="profile-skeleton"/></div>;
  if (state === "missing") return <div className="game-page"><div className="game-empty"><Users size={28}/><h3>{ar ? "لم نجد هذا المستخدم" : "We couldn't find that user"}</h3><button className="btn-glow" onClick={() => go({ view: "discover" })}>{ar ? "اكتشف أشخاصاً" : "Discover people"}</button></div></div>;
  if (state === "error" || !profile) return <div className="game-page"><div className="game-empty"><h3>{ar ? "تعذّر تحميل الملف الشخصي" : "Couldn't load this profile"}</h3><button className="btn-glow" onClick={() => setVersion(v => v + 1)}>{ar ? "إعادة المحاولة" : "Try again"}</button></div></div>;

  const self = profile.relationship === "self";
  const ex = extras && extras.key === profile.username ? extras.data : null;
  const lp = levelProgress(profile.total_xp);
  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: "overview", label: ar ? "نظرة عامة" : "Overview", show: true },
    { key: "stats", label: ar ? "الإحصاءات" : "Statistics", show: Boolean(profile.stats) },
    { key: "achievements", label: ar ? "الإنجازات" : "Achievements", show: Boolean(profile.achievements) },
    { key: "activity", label: ar ? "النشاط" : "Activity", show: Boolean(profile.heatmap) },
    { key: "world", label: ar ? "العالم" : "World", show: !profile.private },
    { key: "groups", label: ar ? "المجموعات" : "Groups", show: Boolean(profile.groups) },
  ];
  const activeTab = tabs.find(t => t.key === tab && t.show) ? tab : "overview";
  const joined = new Date(profile.joined_at).toLocaleDateString(ar ? "ar" : "en", { year: "numeric", month: "long" });

  return <div className="game-page profile-v2">
    <section className={`hero-card profile-hero-v2 stage-${profile.world.stage} ${ex?.background || ""}`}>
      <div className="phv-glow" aria-hidden="true"/>
      <div className="phv-avatar">
        <Avatar path={profile.avatar_path} glyph={profile.avatar} name={profile.username} userId={profile.id} size={116} frame={profile.frame} effect={profile.effect}/>
        <LevelBadge level={lp.level} large/>
        {profile.focusing ? <span className="presence focusing" title={ar ? "يركّز الآن" : "Focusing now"}/> : profile.online ? <span className="presence online" title={ar ? "متصل" : "Online"}/> : null}
      </div>
      <div className="phv-main">
        <p className="phv-title">{profile.title ? <TitleTag code={profile.title} lang={lang}/> : levelTitle(lp.level, lang)}{profile.focusing ? <b className="chip focusing">{ar ? "يركّز الآن" : "Focusing now"}</b> : profile.online ? <b className="chip online">{ar ? "متصل" : "Online"}</b> : null}</p>
        <h1 className={`name-text ${profile.name_effect || ""}`}>{displayName(profile, ar)}</h1>
        <p className="phv-handle"><bdi>@{profile.username}</bdi></p>
        {profile.bio && <p className="phv-bio">{profile.bio}</p>}
        <div className="phv-meta">
          <span><CalendarDays size={14}/>{ar ? `انضم في ${joined}` : `Joined ${joined}`}</span>
          <span><Users size={14}/>{profile.friend_count} {ar ? "صديق" : profile.friend_count === 1 ? "friend" : "friends"}</span>
          {profile.stats && <span className="phv-streak"><Flame size={14}/>{profile.stats.current_streak} {ar ? "يوم متتالي" : "day streak"}</span>}
        </div>
        <XpBar xp={profile.total_xp} lang={lang}/>
      </div>
      <div className="phv-actions">
        {self ? <div className="self-actions"><button className="btn-glow" onClick={() => setEditing(true)}><Pencil size={15}/>{ar ? "تعديل الملف" : "Edit profile"}</button><button className="btn-ghost" onClick={() => go({ view: "achievements" })}><Palette size={15}/>{ar ? "تخصيص ومجموعة" : "Customize & collection"}</button></div>
          : <FriendshipActions lang={lang} profile={profile} onChange={relationship => setProfile(p => p && { ...p, relationship, friend_count: p.friend_count + (relationship === "friends" ? 1 : p.relationship === "friends" ? -1 : 0) })} onRefresh={() => setVersion(v => v + 1)}/>}
      </div>
    </section>

    {profile.private && <div className="private-note"><Lock size={16}/>{ar ? "هذا الملف خاص. أصبح صديقاً لرؤية إحصاءاته ونشاطه." : "This profile is private. Become friends to see their stats and activity."}</div>}

    <nav className="seg-tabs" role="tablist">{tabs.filter(t => t.show).map(t => <button key={t.key} role="tab" aria-selected={activeTab === t.key} className={activeTab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}</nav>

    {activeTab === "overview" && ex?.showcase && ex.showcase.length > 0 && <section className={`glass-panel showcase ${ex.layout || "layout_grid"}`}>
      <h3 className="panel-h"><Star size={16}/>{ar ? "معرض الإنجازات" : "Showcase"}{ex.achievement_count !== null && <span className="panel-count">{ex.achievement_count}/{ACHIEVEMENTS.length}</span>}</h3>
      <div className="showcase-items">{ex.showcase.map(a => <div key={a.code} className={`showcase-item r-${a.rarity}`}><AchievementBadge code={a.code} lang={lang} unlockedAt={a.unlocked_at}/><RarityTag rarity={a.rarity} lang={lang}/></div>)}</div>
    </section>}
    {activeTab === "overview" && <div className="profile-grid">
      {profile.stats && <StatPanel lang={lang} profile={profile}/>}
      {ex?.rare && ex.rare.length > 0 && <section className="glass-panel"><h3 className="panel-h"><Gem size={16}/>{ar ? "إنجازات نادرة" : "Rare achievements"}</h3>
        <div className="achievement-row">{ex.rare.slice(0, 4).map(a => <AchievementBadge key={a.code} code={a.code} lang={lang} unlockedAt={a.unlocked_at}/>)}</div></section>}
      {profile.achievements && <section className="glass-panel"><h3 className="panel-h"><Trophy size={16}/>{ar ? "أحدث الإنجازات" : "Latest achievements"}</h3>
        {profile.achievements.length ? <div className="achievement-row">{profile.achievements.slice(0, 4).map(a => <AchievementBadge key={a.code} code={a.code} lang={lang} unlockedAt={a.unlocked_at}/>)}</div> : <p className="muted">{ar ? "لا إنجازات بعد" : "No achievements yet"}</p>}
      </section>}
      {profile.heatmap && <section className="glass-panel span-2"><h3 className="panel-h"><Clock3 size={16}/>{ar ? "النشاط" : "Activity"}</h3><Heatmap lang={lang} entries={profile.heatmap} timezone={profile.timezone}/></section>}
      {!profile.private && <section className="glass-panel profile-world-panel"><WorldMini lang={lang} level={lp.level} stage={profile.world.stage}/></section>}
    </div>}
    {activeTab === "stats" && profile.stats && <div className="profile-grid"><StatPanel lang={lang} profile={profile} detailed/>{profile.heatmap && <section className="glass-panel span-2"><h3 className="panel-h">{ar ? "آخر 14 يوماً" : "Last 14 days"}</h3><RecentChart lang={lang} entries={profile.heatmap} timezone={profile.timezone}/></section>}</div>}
    {activeTab === "achievements" && profile.achievements && <section className="glass-panel"><div className="achievement-grid">
      {ACHIEVEMENTS.map(a => { const got = profile.achievements!.find(x => x.code === a.code); return <AchievementBadge key={a.code} code={a.code} lang={lang} locked={!got} unlockedAt={got?.unlocked_at}/>; })}
    </div></section>}
    {activeTab === "activity" && profile.heatmap && <section className="glass-panel"><Heatmap lang={lang} entries={profile.heatmap} timezone={profile.timezone}/></section>}
    {activeTab === "world" && <section className="glass-panel profile-world-panel tall"><WorldMini lang={lang} level={lp.level} stage={profile.world.stage}/><p className="muted">{ar ? `${profile.world.minutes} دقيقة تركيز محتسبة في الرحلة` : `${profile.world.minutes} journey minutes`}</p></section>}
    {activeTab === "groups" && profile.groups && <section className="glass-panel">{profile.groups.length ? <ul className="group-chips">{profile.groups.map(g => <li key={g.id}><button onClick={() => go({ view: "groups" })}><Users size={14}/>{g.name}</button></li>)}</ul> : <p className="muted">{ar ? "لم ينضم إلى مجموعات بعد" : "Not in any groups yet"}</p>}</section>}

    {editing && self && <EditProfile lang={lang} profile={profile} userId={userId} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setVersion(v => v + 1); }}/>}
  </div>;
}

function StatPanel({ lang, profile, detailed }: { lang: Language; profile: FullProfile; detailed?: boolean }) {
  const ar = lang === "ar";
  const s = profile.stats!;
  const items = [
    { icon: Hourglass, label: ar ? "ساعات التركيز" : "Focus hours", value: (s.total_focus_seconds / 3600).toFixed(1) },
    { icon: Clock3, label: ar ? "دقائق التركيز" : "Focus minutes", value: Math.floor(s.total_focus_seconds / 60).toLocaleString(ar ? "ar-EG" : "en-US"), hide: !detailed },
    { icon: Target, label: ar ? "الجلسات" : "Sessions", value: String(s.session_count) },
    { icon: Check, label: ar ? "مهام منجزة" : "Tasks done", value: String(s.completed_tasks) },
    { icon: Flame, label: ar ? "السلسلة الحالية" : "Current streak", value: String(s.current_streak) },
    { icon: Trophy, label: ar ? "أطول سلسلة" : "Longest streak", value: String(s.longest_streak) },
    { icon: CalendarDays, label: ar ? "هذا الأسبوع" : "This week", value: formatDuration(s.week_focus_seconds, lang) },
  ].filter(i => !i.hide);
  return <section className={`glass-panel stat-tiles ${detailed ? "span-2" : ""}`}>{items.map(({ icon: Icon, label, value }) => <div key={label} className="stat-tile"><Icon size={16}/><small>{label}</small><strong>{value}</strong></div>)}</section>;
}

function Heatmap({ lang, entries, timezone }: { lang: Language; entries: { day: string; seconds: number }[]; timezone?: string }) {
  const ar = lang === "ar";
  const cells = heatmapGrid(entries, todayIn(timezone), 26);
  return <div className="heatmap-wrap"><div className="heatmap" dir="ltr" role="img" aria-label={ar ? "خريطة نشاط آخر 6 أشهر" : "Activity over the last 6 months"}>
    {cells.map(c => <i key={c.day} className={`hm-${c.level}`} title={`${new Date(`${c.day}T12:00:00Z`).toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "short" })}: ${formatDuration(c.seconds, lang)}`}/>)}
  </div><div className="heatmap-legend"><span>{ar ? "أقل" : "Less"}</span>{[0, 1, 2, 3, 4].map(l => <i key={l} className={`hm-${l}`}/>)}<span>{ar ? "أكثر" : "More"}</span></div></div>;
}

function RecentChart({ lang, entries, timezone }: { lang: Language; entries: { day: string; seconds: number }[]; timezone?: string }) {
  const ar = lang === "ar";
  const data = heatmapGrid(entries, todayIn(timezone), 3).slice(-14).map(c => ({ name: new Date(`${c.day}T12:00:00Z`).toLocaleDateString(ar ? "ar" : "en", { weekday: "narrow" }), v: Math.round(c.seconds / 60) }));
  return <div className="recent-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }}/><Tooltip cursor={{ fill: "rgba(255,255,255,.04)" }}/><Bar dataKey="v" name={ar ? "دقائق" : "Minutes"} fill="url(#xpGrad)" radius={[6, 6, 2, 2]}/><defs><linearGradient id="xpGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6c768"/><stop offset="1" stopColor="#7aa2ff"/></linearGradient></defs></BarChart></ResponsiveContainer></div>;
}

// ---------------------------------------------------------------- friendship (profile page only)

function FriendshipActions({ lang, profile, onChange, onRefresh }: { lang: Language; profile: FullProfile; onChange: (r: Relationship) => void; onRefresh: () => void }) {
  const ar = lang === "ar";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const { notifyProgress } = useNav();
  const run = async (action: () => Promise<Relationship>) => {
    if (!supabase) return;
    setBusy(true); setError("");
    // Friend milestones are evaluated server-side on accept/remove; refresh the reward feed.
    try { onChange(await action()); notifyProgress?.(); } catch { setError(ar ? "تعذّر تنفيذ الطلب" : "Couldn't complete that"); onRefresh(); } finally { setBusy(false); setConfirmRemove(false); }
  };
  const c = supabase!;
  const r = profile.relationship;
  return <div className="friend-actions">
    {r === "none" && <button className="btn-glow" disabled={busy} onClick={() => run(() => sendFriendRequest(c, profile.id))}><UserPlus size={15}/>{ar ? "إضافة صديق" : "Add Friend"}</button>}
    {r === "outgoing" && <><span className="chip">{ar ? "تم إرسال طلب الصداقة" : "Friend Request Sent"}</span><button className="btn-ghost" disabled={busy} onClick={() => run(() => cancelFriendRequest(c, profile.id))}><X size={14}/>{ar ? "إلغاء الطلب" : "Cancel request"}</button></>}
    {r === "incoming" && <><span className="chip">{ar ? "أرسل لك طلب صداقة" : "Sent you a friend request"}</span><button className="btn-glow" disabled={busy} onClick={() => run(() => respondFriendRequest(c, profile.id, true))}><Check size={15}/>{ar ? "قبول" : "Accept"}</button><button className="btn-ghost" disabled={busy} onClick={() => run(() => respondFriendRequest(c, profile.id, false))}>{ar ? "رفض" : "Decline"}</button></>}
    {r === "friends" && (confirmRemove
      ? <div className="confirm-inline"><span>{ar ? `إزالة ${displayName(profile, ar)} من أصدقائك؟` : `Remove ${displayName(profile, ar)} from your friends?`}</span><button className="btn-danger" disabled={busy} onClick={() => run(() => removeFriend(c, profile.id))}><UserMinus size={14}/>{ar ? "إزالة" : "Remove"}</button><button className="btn-ghost" onClick={() => setConfirmRemove(false)}>{ar ? "تراجع" : "Keep"}</button></div>
      : <><span className="chip friends"><UserCheck size={14}/>{ar ? "أصدقاء" : "Friends"}</span><button className="btn-ghost subtle" onClick={() => setConfirmRemove(true)}>{ar ? "إزالة الصداقة" : "Remove friend"}</button></>)}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

// ---------------------------------------------------------------- edit profile + avatar

const AVATAR_ERRORS: Record<AvatarError, { ar: string; en: string }> = {
  type: { ar: "استخدم صورة JPG أو PNG أو WebP.", en: "Use a JPG, PNG or WebP image." },
  size: { ar: "الصورة أكبر من 5 ميغابايت.", en: "That image is larger than 5 MB." },
  too_small: { ar: "الصورة صغيرة جداً (96 بكسل على الأقل).", en: "That image is too small (at least 96px)." },
  too_large: { ar: "أبعاد الصورة كبيرة جداً.", en: "That image's dimensions are too large." },
};

function EditProfile({ lang, profile, userId, onClose, onSaved }: { lang: Language; profile: FullProfile; userId: string; onClose: () => void; onSaved: () => void }) {
  const ar = lang === "ar";
  const [name, setName] = useState(profile.display_name || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [settings, setSettings] = useState<ProfileSettings>(profile.settings!);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const objectUrl = useRef<string | null>(null);

  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Live crop preview.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !image) return;
    const { x, y, side } = cropRect(image.naturalWidth, image.naturalHeight, zoom, offset.x, offset.y);
    ctx.clearRect(0, 0, 240, 240);
    ctx.drawImage(image, x, y, side, side, 0, 0, 240, 240);
  }, [image, zoom, offset]);

  const pick = (file: File | undefined) => {
    if (!file) return;
    const invalid = validateAvatarFile(file);
    if (invalid) { setError(AVATAR_ERRORS[invalid][lang]); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const bad = validateAvatarDimensions(img.naturalWidth, img.naturalHeight);
      if (bad) { setError(AVATAR_ERRORS[bad][lang]); URL.revokeObjectURL(url); return; }
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = url;
      setError(""); setImage(img); setZoom(1); setOffset({ x: 0, y: 0 }); setRemovePhoto(false);
    };
    img.onerror = () => { setError(AVATAR_ERRORS.type[lang]); URL.revokeObjectURL(url); };
    img.src = url;
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }; };
  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    // Dragging the picture right reveals more of its left side, so offsets move opposite to the pointer.
    const scale = 2 / 240 * zoom;
    setOffset({ x: Math.max(-1, Math.min(1, drag.current.ox - (e.clientX - drag.current.x) * scale)), y: Math.max(-1, Math.min(1, drag.current.oy - (e.clientY - drag.current.y) * scale)) });
  };

  const encode = (): Promise<Blob> => new Promise((resolve, reject) => {
    const out = document.createElement("canvas");
    out.width = out.height = AVATAR_OUTPUT;
    const ctx = out.getContext("2d");
    if (!ctx || !image) { reject(new Error("no image")); return; }
    const { x, y, side } = cropRect(image.naturalWidth, image.naturalHeight, zoom, offset.x, offset.y);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, x, y, side, side, 0, 0, AVATAR_OUTPUT, AVATAR_OUTPUT);
    out.toBlob(webp => {
      if (webp && webp.type === "image/webp") resolve(webp);
      else out.toBlob(jpeg => jpeg ? resolve(jpeg) : reject(new Error("encode")), "image/jpeg", 0.9);
    }, "image/webp", 0.9);
  });

  const save = async () => {
    if (!supabase) return;
    setBusy(true); setError("");
    try {
      if (image) await replaceAvatar(supabase, userId, await encode(), profile.avatar_path);
      else if (removePhoto && profile.avatar_path) await removeAvatar(supabase, userId, profile.avatar_path);
      await updateProfile(supabase, userId, { display_name: name.trim().slice(0, 40) || null, bio: bio.trim().slice(0, 280), ...settings });
      onSaved();
    } catch { setError(ar ? "تعذّر حفظ التغييرات. حاول مرة أخرى." : "Couldn't save your changes. Please try again."); }
    finally { setBusy(false); }
  };

  const toggle = (key: keyof ProfileSettings, label: string, hint: string) => <label className="switch-row"><span><b>{label}</b><small>{hint}</small></span>
    <input type="checkbox" role="switch" checked={Boolean(settings[key])} onChange={e => setSettings(s => ({ ...s, [key]: e.target.checked }))}/></label>;

  return createPortal(<div className="modal-veil" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="game-modal" role="dialog" aria-modal="true" aria-label={ar ? "تعديل الملف الشخصي" : "Edit profile"}>
      <header><h2>{ar ? "تعديل الملف الشخصي" : "Edit profile"}</h2><button className="fw-icon" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"}><X size={18}/></button></header>
      <section className="avatar-editor">
        {image ? <canvas ref={canvas} width={240} height={240} className="avatar-canvas" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null; }} aria-label={ar ? "اسحب لتحريك الصورة" : "Drag to reposition"}/>
          : <div className="avatar-current">{removePhoto ? <Avatar glyph={profile.avatar} name={profile.username} size={160}/> : <Avatar path={profile.avatar_path} glyph={profile.avatar} name={profile.username} size={160}/>}</div>}
        <div className="avatar-tools">
          <label className="btn-glow file-btn"><Camera size={15}/>{ar ? "رفع صورة" : "Upload photo"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }}/></label>
          {image && <><label className="zoom-row"><span>{ar ? "تكبير" : "Zoom"}</span><input type="range" min={1} max={3} step={0.01} value={zoom} onChange={e => setZoom(Number(e.target.value))}/></label>
            <p className="muted small">{ar ? "اسحب الصورة لتحريكها." : "Drag the picture to reposition it."}</p>
            <button className="btn-ghost" onClick={() => setImage(null)}>{ar ? "إلغاء الصورة الجديدة" : "Discard new photo"}</button></>}
          {!image && profile.avatar_path && !removePhoto && <button className="btn-ghost" onClick={() => setRemovePhoto(true)}><ImageOff size={14}/>{ar ? "إزالة الصورة" : "Remove photo"}</button>}
          {removePhoto && <p className="muted small">{ar ? "ستُزال الصورة عند الحفظ." : "Your photo will be removed when you save."}</p>}
          <p className="muted small">{ar ? "JPG أو PNG أو WebP، حتى 5 ميغابايت." : "JPG, PNG or WebP, up to 5 MB."}</p>
        </div>
      </section>
      <label className="field"><span>{ar ? "الاسم الظاهر" : "Display name"}</span><input value={name} maxLength={40} onChange={e => setName(e.target.value)}/></label>
      <label className="field"><span>{ar ? "نبذة" : "Bio"}</span><textarea value={bio} maxLength={280} rows={3} onChange={e => setBio(e.target.value)}/><small>{bio.length}/280</small></label>
      <h3 className="modal-sub">{ar ? "الخصوصية" : "Privacy"}</h3>
      {toggle("is_public", ar ? "ملف عام" : "Public profile", ar ? "عند الإيقاف، يرى أصدقاؤك فقط إحصاءاتك" : "When off, only friends see your stats")}
      {toggle("searchable", ar ? "الظهور في البحث والاكتشاف" : "Show in search & discovery", ar ? "يسمح للآخرين بإيجادك" : "Let others find you")}
      <label className="switch-row"><span><b>{ar ? "لوحات المتصدرين" : "Leaderboards"}</b><small>{ar ? "أين تظهر في الترتيب" : "Where you appear in rankings"}</small></span>
        <select value={settings.leaderboard_visibility} onChange={e => setSettings(s => ({ ...s, leaderboard_visibility: e.target.value as ProfileSettings["leaderboard_visibility"] }))}>
          <option value="public">{ar ? "الجميع" : "Everyone"}</option><option value="friends">{ar ? "الأصدقاء فقط" : "Friends only"}</option><option value="hidden">{ar ? "مخفي" : "Hidden"}</option>
        </select></label>
      {toggle("show_focus_hours", ar ? "إظهار الإحصاءات" : "Show statistics", ar ? "ساعات التركيز والجلسات والسلسلة" : "Focus hours, sessions and streak")}
      {toggle("show_achievements", ar ? "إظهار الإنجازات" : "Show achievements", "")}
      {toggle("show_activity", ar ? "إظهار خريطة النشاط" : "Show activity heatmap", "")}
      {toggle("show_activity_status", ar ? "إظهار حالة الاتصال والتركيز" : "Show online & focusing status", ar ? "للأصدقاء وزوار ملفك" : "To friends and profile visitors")}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer><button className="btn-ghost" onClick={onClose}>{ar ? "إلغاء" : "Cancel"}</button><button className="btn-glow" disabled={busy} onClick={save}>{busy ? (ar ? "جارٍ الحفظ…" : "Saving…") : (ar ? "حفظ" : "Save")}</button></footer>
    </div>
  </div>, document.body);
}
