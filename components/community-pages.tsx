"use client";

import { useEffect, useState } from "react";
import { Crown, Flame, Hourglass, Inbox, Search, Send, Sparkles, Sprout, Trophy, Users, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import { achievementInfo } from "@/lib/achievements";
import {
  BoardMetric, BoardPeriod, BoardRow, BoardScope, discoverUsers, DiscoverCategory, DiscoverRow, FriendEntry, friendsOverview, FriendsOverview,
  leaderboard, ProfileCard, searchUsers,
} from "@/lib/social-data";
import { AchievementBadge, Avatar, displayName, LevelBadge, PremiumBadge, ProfileLink, SignInRequired } from "@/components/game-ui";

const errorText = (ar: boolean) => ar ? "تعذّر التحميل. حاول مرة أخرى." : "Couldn't load. Please try again.";
const relTime = (iso: string, ar: boolean) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  const fmt = new Intl.RelativeTimeFormat(ar ? "ar" : "en", { numeric: "auto" });
  if (mins < 60) return fmt.format(-mins, "minute");
  if (mins < 1440) return fmt.format(-Math.round(mins / 60), "hour");
  return fmt.format(-Math.round(mins / 1440), "day");
};

/** A person in a list. The whole row opens their profile; there are no relationship buttons here by design. */
function PersonRow({ person, lang, meta, badge }: { person: ProfileCard & { online?: boolean | null; focusing?: boolean | null }; lang: Language; meta?: React.ReactNode; badge?: React.ReactNode }) {
  const ar = lang === "ar";
  return <ProfileLink username={person.username} className="person-row">
    <span className="pr-avatar"><Avatar path={person.avatar_path} glyph={person.avatar} name={person.username} userId={person.id} size={44} frame={person.frame} effect={person.effect}/>
      {person.focusing ? <span className="presence focusing"/> : person.online ? <span className="presence online"/> : null}</span>
    <span className="pr-text"><b>{displayName(person, ar)}{person.premium && <PremiumBadge lang={lang} compact/>}</b><small><bdi>@{person.username}</bdi></small></span>
    {meta && <span className="pr-meta">{meta}</span>}
    {badge ?? <LevelBadge level={person.level}/>}
  </ProfileLink>;
}

// ================================================================ Friends

export function FriendsPage({ lang, userId, onIncomingCount }: { lang: Language; userId: string | null; onIncomingCount: (n: number) => void }) {
  const ar = lang === "ar";
  const [data, setData] = useState<FriendsOverview | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<"friends" | "requests">("friends");

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    friendsOverview(supabase).then(d => { if (!active) return; setData(d); onIncomingCount(d.incoming.length); }).catch(() => { if (active) setError(errorText(ar)); });
    return () => { active = false; };
  }, [userId, ar, onIncomingCount]);

  if (!supabase || !userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;

  const q = filter.trim().toLowerCase();
  const friends = (data?.friends || []).filter(f => !q || f.username.toLowerCase().includes(q) || (f.display_name || "").toLowerCase().includes(q));
  const focusing = (data?.friends || []).filter(f => f.focusing);
  const online = (data?.friends || []).filter(f => f.online && !f.focusing);
  const requestCount = (data?.incoming.length || 0) + (data?.outgoing.length || 0);

  return <div className="game-page">
    <header className="page-hero"><div><p>{ar ? "رفاق الرحلة" : "Your party"}</p><h1>{ar ? "الأصدقاء" : "Friends"}</h1></div>
      <span className="hero-count"><Users size={16}/>{data?.friends.length ?? "…"}</span></header>
    {error && <p className="form-error" role="alert">{error}</p>}

    {focusing.length > 0 && <section className="focus-strip"><h3><span className="pulse-dot"/>{ar ? "يركّزون الآن" : "Focusing now"}</h3>
      <div>{focusing.map(f => <ProfileLink key={f.id} username={f.username} className="focus-buddy"><Avatar path={f.avatar_path} glyph={f.avatar} name={f.username} userId={f.id} size={54}/><small>{displayName(f, ar)}</small></ProfileLink>)}</div></section>}

    <nav className="seg-tabs" role="tablist">
      <button role="tab" aria-selected={tab === "friends"} className={tab === "friends" ? "on" : ""} onClick={() => setTab("friends")}>{ar ? "الأصدقاء" : "Friends"}</button>
      <button role="tab" aria-selected={tab === "requests"} className={tab === "requests" ? "on" : ""} onClick={() => setTab("requests")}>{ar ? "الطلبات" : "Requests"}{requestCount > 0 && <b className="count-pill">{requestCount}</b>}</button>
    </nav>

    {tab === "friends" && <div className="community-grid">
      <section className="glass-panel">
        <label className="search-field"><Search size={16}/><input value={filter} onChange={e => setFilter(e.target.value)} placeholder={ar ? "ابحث بين أصدقائك" : "Search your friends"} aria-label={ar ? "بحث" : "Search"}/></label>
        {data && !data.friends.length ? <div className="game-empty small"><Users size={24}/><h3>{ar ? "لا أصدقاء بعد" : "No friends yet"}</h3><p>{ar ? "زر ملفات الأشخاص من لوحة المتصدرين أو الاكتشاف لإرسال طلب صداقة." : "Visit people's profiles from the leaderboard or Discover to send a friend request."}</p></div>
          : <div className="person-list">{friends.map(f => <PersonRow key={f.id} person={f} lang={lang} meta={f.focusing ? <span className="chip focusing">{ar ? "يركّز" : "Focusing"}</span> : f.online ? <span className="chip online">{ar ? "متصل" : "Online"}</span> : null}/>)}</div>}
        {online.length > 0 && <p className="muted small">{ar ? `${online.length} متصل الآن` : `${online.length} online now`}</p>}
      </section>
      <section className="glass-panel"><h3 className="panel-h"><Trophy size={16}/>{ar ? "إنجازات الأصدقاء" : "Friends' achievements"}</h3>
        {data?.achievements.length ? <ul className="feed">{data.achievements.map(a => <li key={`${a.id}-${a.code}`}>
          <ProfileLink username={a.username} className="feed-who"><Avatar path={a.avatar_path} glyph={a.avatar} name={a.username} userId={a.id} size={34}/></ProfileLink>
          <div><p><ProfileLink username={a.username}><b>{displayName(a, ar)}</b></ProfileLink> {ar ? "حصل على" : "unlocked"} <b className="gold">{achievementInfo(a.code)?.[lang] || a.code}</b></p><small>{relTime(a.unlocked_at, ar)}</small></div>
          <AchievementBadge code={a.code} lang={lang} showText={false}/></li>)}</ul>
          : <p className="muted">{ar ? "لا إنجازات حديثة لأصدقائك" : "No recent achievements from friends"}</p>}
      </section>
    </div>}

    {tab === "requests" && <div className="community-grid">
      <section className="glass-panel"><h3 className="panel-h"><Inbox size={16}/>{ar ? "طلبات واردة" : "Incoming requests"}</h3>
        {data?.incoming.length ? <div className="person-list">{data.incoming.map(f => <PersonRow key={f.id} person={f} lang={lang} meta={<span className="pr-hint">{ar ? "افتح الملف للرد" : "Open profile to respond"}</span>}/>)}</div> : <p className="muted">{ar ? "لا طلبات واردة" : "No incoming requests"}</p>}
      </section>
      <section className="glass-panel"><h3 className="panel-h"><Send size={16}/>{ar ? "طلبات مرسلة" : "Sent requests"}</h3>
        {data?.outgoing.length ? <div className="person-list">{data.outgoing.map((f: FriendEntry) => <PersonRow key={f.id} person={f} lang={lang} meta={f.since ? <small className="muted">{relTime(f.since, ar)}</small> : null}/>)}</div> : <p className="muted">{ar ? "لا طلبات معلّقة" : "No pending requests"}</p>}
      </section>
    </div>}
  </div>;
}

// ================================================================ Leaderboard

type BoardMode = "day" | "week" | "month" | "all" | "xp" | "streak";

export function LeaderboardPage({ lang, userId, compact }: { lang: Language; userId: string | null; compact?: boolean }) {
  const ar = lang === "ar";
  const [mode, setMode] = useState<BoardMode>("week");
  const [scope, setScope] = useState<BoardScope>("global");
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [error, setError] = useState("");
  const metric: BoardMetric = mode === "xp" ? "xp" : mode === "streak" ? "streak" : "focus";
  const period: BoardPeriod = mode === "xp" || mode === "streak" ? "all" : mode;

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    leaderboard(supabase, metric, period, scope, compact ? 5 : 50).then(r => { if (active) { setRows(r); setError(""); } }).catch(() => { if (active) setError(errorText(ar)); });
    return () => { active = false; };
  }, [userId, metric, period, scope, compact, ar]);

  if (!supabase || !userId) return compact ? null : <div className="game-page"><SignInRequired lang={lang}/></div>;

  const score = (r: BoardRow) => metric === "focus" ? formatDuration(r.score, lang) : metric === "xp" ? `${r.score.toLocaleString(ar ? "ar-EG" : "en-US")} XP` : `${r.score} ${ar ? "يوم" : r.score === 1 ? "day" : "days"}`;
  const top = (rows || []).filter(r => r.rank <= 3).slice(0, 3);
  const rest = (rows || []).filter(r => !top.includes(r));
  const self = rows?.find(r => r.is_self);
  const modes: { key: BoardMode; label: string }[] = [
    { key: "day", label: ar ? "اليوم" : "Daily" }, { key: "week", label: ar ? "الأسبوع" : "Weekly" }, { key: "month", label: ar ? "الشهر" : "Monthly" },
    { key: "all", label: ar ? "كل الأوقات" : "All time" }, { key: "xp", label: "XP" }, { key: "streak", label: ar ? "السلسلة" : "Streak" },
  ];

  if (compact) return <div className="board-mini">
    {rows === null ? <p className="muted small">…</p> : rows.length === 0 ? <p className="muted small">{ar ? "لا أحد في الترتيب هذا الأسبوع بعد. كن الأول!" : "No one has ranked this week yet. Be the first!"}</p>
      : rows.slice(0, 5).map(r => <ProfileLink key={r.user_id} username={r.username} className={`board-mini-row rank-${r.rank} ${r.is_self ? "self" : ""}`}>
        <span className="bm-rank">{r.rank}</span><Avatar path={r.avatar_path} glyph={r.avatar} name={r.username} userId={r.user_id} size={30}/><b>{displayName(r, ar)}</b><span className="bm-score" dir="auto">{score(r)}</span></ProfileLink>)}
  </div>;

  return <div className="game-page">
    <header className="page-hero"><div><p>{ar ? "قاعة الأبطال" : "Hall of focus"}</p><h1>{ar ? "لوحة المتصدرين" : "Leaderboard"}</h1></div>
      <div className="seg-tabs small" role="radiogroup" aria-label={ar ? "النطاق" : "Scope"}>
        <button role="radio" aria-checked={scope === "global"} className={scope === "global" ? "on" : ""} onClick={() => setScope("global")}>{ar ? "الجميع" : "Everyone"}</button>
        <button role="radio" aria-checked={scope === "friends"} className={scope === "friends" ? "on" : ""} onClick={() => setScope("friends")}>{ar ? "الأصدقاء" : "Friends"}</button>
      </div></header>
    <nav className="seg-tabs" role="tablist">{modes.map(m => <button key={m.key} role="tab" aria-selected={mode === m.key} className={mode === m.key ? "on" : ""} onClick={() => setMode(m.key)}>{m.label}</button>)}</nav>
    {error && <p className="form-error" role="alert">{error}</p>}

    {rows && rows.length === 0 && <div className="game-empty"><Trophy size={30}/><h3>{ar ? "لا أحد في هذا الترتيب بعد" : "Nobody on this board yet"}</h3><p>{ar ? "أكمل جلسة تركيز لتظهر هنا." : "Complete a focus session to appear here."}</p></div>}

    {top.length > 0 && <section className="podium" aria-label={ar ? "المراكز الثلاثة الأولى" : "Top three"}>
      {[top[1], top[0], top[2]].filter(Boolean).map(r => <ProfileLink key={r.user_id} username={r.username} className={`podium-spot place-${r.rank} ${r.is_self ? "self" : ""}`}>
        {r.rank === 1 && <Crown className="podium-crown" size={22}/>}
        <Avatar path={r.avatar_path} glyph={r.avatar} name={r.username} userId={r.user_id} size={r.rank === 1 ? 88 : 68} level={r.level}/>
        <b>{displayName(r, ar)}</b><span className="podium-score">{score(r)}</span>
        <div className="podium-plinth"><span>{r.rank}</span></div>
      </ProfileLink>)}
    </section>}

    {rest.length > 0 && <ol className="board-list">{rest.map(r => <li key={r.user_id}><ProfileLink username={r.username} className={`board-row ${r.is_self ? "self" : ""}`}>
      <span className="br-rank">{r.rank}</span>
      <Avatar path={r.avatar_path} glyph={r.avatar} name={r.username} userId={r.user_id} size={40}/>
      <span className="br-name"><b>{displayName(r, ar)}</b><small><bdi>@{r.username}</bdi></small></span>
      <LevelBadge level={r.level}/>
      {metric !== "streak" && r.streak > 0 && <span className="br-streak"><Flame size={13}/>{r.streak}</span>}
      <span className="br-score">{score(r)}</span>
    </ProfileLink></li>)}</ol>}

    {rows && !self && rows.length > 0 && <p className="muted center small">{scope === "global"
      ? (ar ? "لست في هذا الترتيب بعد، أو أن ظهورك في لوحة المتصدرين مخفي من إعدادات الخصوصية." : "You're not on this board yet, or your leaderboard visibility is limited in your privacy settings.")
      : (ar ? "أكمل جلسة لتظهر هنا." : "Complete a session to appear here.")}</p>}
    <p className="muted center small">{ar ? "تُحتسب فقط جلسات التركيز المكتملة والمتحقق منها. الأيام والأسابيع حسب توقيتك المحلي." : "Only completed, server-verified focus sessions count. Days and weeks follow your local time."}</p>
  </div>;
}

// ================================================================ Discover

export function DiscoverPage({ lang, userId }: { lang: Language; userId: string | null }) {
  const ar = lang === "ar";
  const [category, setCategory] = useState<DiscoverCategory>("focused");
  const [rows, setRows] = useState<DiscoverRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<(ProfileCard & { bio: string })[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    discoverUsers(supabase, category).then(r => { if (active) setRows(r); }).catch(() => { if (active) setError(errorText(ar)); });
    return () => { active = false; };
  }, [userId, category, ar]);

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    const term = query.trim();
    const timeout = setTimeout(() => {
      if (!term) { setResults(null); return; }
      searchUsers(supabase!, term).then(r => { if (active) setResults(r); }).catch(() => { if (active) setError(errorText(ar)); });
    }, 300);
    return () => { active = false; clearTimeout(timeout); };
  }, [query, userId, ar]);

  if (!supabase || !userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;

  const cats: { key: DiscoverCategory; label: string; icon: typeof Zap }[] = [
    { key: "focused", label: ar ? "الأكثر تركيزاً هذا الأسبوع" : "Most focused this week", icon: Hourglass },
    { key: "rising", label: ar ? "نجوم صاعدة" : "Rising", icon: Sprout },
    { key: "consistent", label: ar ? "الأكثر انتظاماً" : "Most consistent", icon: Flame },
    { key: "achievers", label: ar ? "أصحاب الإنجازات" : "Top achievers", icon: Trophy },
    { key: "active", label: ar ? "الأكثر تفاعلاً" : "Active members", icon: Users },
  ];

  return <div className="game-page">
    <header className="page-hero"><div><p>{ar ? "رفاق محتملون" : "Find your people"}</p><h1>{ar ? "اكتشف" : "Discover"}</h1></div></header>
    <label className="search-field big"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={ar ? "ابحث باسم المستخدم أو الاسم" : "Search by username or name"} aria-label={ar ? "بحث" : "Search"}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    {results !== null ? <section className="glass-panel">{results.length ? <div className="person-list">{results.map(p => <PersonRow key={p.id} person={p} lang={lang} meta={p.bio ? <small className="muted clamp">{p.bio}</small> : null}/>)}</div>
      : <p className="muted">{ar ? "لا نتائج" : "No results"}</p>}</section>
    : <>
      <nav className="cat-chips">{cats.map(c => <button key={c.key} className={category === c.key ? "on" : ""} onClick={() => setCategory(c.key)}><c.icon size={15}/>{c.label}</button>)}</nav>
      {rows && rows.length === 0 ? <div className="game-empty"><Sparkles size={28}/><h3>{ar ? "لا أحد هنا بعد" : "No one here yet"}</h3></div>
        : <div className="discover-grid">{(rows || []).map(r => <ProfileLink key={r.user_id} username={r.username} className="discover-card">
          <Avatar path={r.avatar_path} glyph={r.avatar} name={r.username} userId={r.user_id} size={72} level={r.level}/>
          <b>{displayName(r, ar)}</b><small><bdi>@{r.username}</bdi></small>
          <div className="dc-stats">
            {r.week_focus_seconds !== null && <span title={ar ? "هذا الأسبوع" : "This week"}><Hourglass size={13}/>{formatDuration(r.week_focus_seconds, lang)}</span>}
            {r.streak !== null && r.streak > 0 && <span><Flame size={13}/>{r.streak}</span>}
            {r.achievement_count !== null && r.achievement_count > 0 && <span><Trophy size={13}/>{r.achievement_count}</span>}
          </div>
        </ProfileLink>)}</div>}
    </>}
  </div>;
}
