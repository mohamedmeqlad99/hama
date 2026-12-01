"use client";

import { createContext, ReactNode, useContext } from "react";
import { Check, Crown, Flag, Flame, Hourglass, Lock, Moon, Mountain, Shield, Sparkles, Star, Sun, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { avatarUrl } from "@/lib/social-data";
import { levelProgress } from "@/lib/progress";
import { achievementInfo, RARITY_LABEL, Rarity } from "@/lib/achievements";
import { rewardName } from "@/lib/rewards";
import { Route } from "@/lib/routes";

// ---------------------------------------------------------------- navigation
interface MyLook { frame: string | null; effect: string | null }
interface Nav { go: (route: Route) => void; lang: Language; myAvatarPath: string | null; myId: string | null; myLook?: MyLook; notifyProgress?: () => void }
export const NavContext = createContext<Nav>({ go: () => undefined, lang: "ar", myAvatarPath: null, myId: null });
export const useNav = () => useContext(NavContext);

/** Any name/avatar that opens a profile. Friendship actions live only on the profile page. */
export function ProfileLink({ username, className, children, label }: { username: string | null | undefined; className?: string; children: ReactNode; label?: string }) {
  const { go } = useNav();
  if (!username) return <span className={className}>{children}</span>;
  return <a className={`profile-link ${className || ""}`} href={`/profile/${encodeURIComponent(username)}`} aria-label={label}
    onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); go({ view: "profile", username }); }}>{children}</a>;
}

// ---------------------------------------------------------------- avatar
const HUES = [212, 262, 32, 162, 340, 190];
const hueFor = (seed: string) => HUES[[...seed].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % HUES.length];

/**
 * One avatar component for the whole app: uploaded picture when there is one,
 * otherwise the user's glyph on a colour derived from their name.
 */
export function Avatar({ path, glyph, name, size = 40, level, userId, className, frame, effect }: {
  path?: string | null; glyph?: string | null; name?: string | null; size?: number; level?: number; userId?: string | null; className?: string;
  frame?: string | null; effect?: string | null;
}) {
  const { myAvatarPath, myId, myLook } = useNav();
  // Your own avatar and cosmetics update everywhere the moment you change them.
  const self = Boolean(userId && userId === myId);
  const effectivePath = self ? myAvatarPath : path;
  const effectiveFrame = self && myLook ? myLook.frame : frame;
  const effectiveEffect = self && myLook ? myLook.effect : effect;
  const url = avatarUrl(supabase, effectivePath);
  const seed = name || glyph || "hama";
  return <span className={`avatar-orb ${effectiveFrame ? `has-frame ${effectiveFrame}` : ""} ${effectiveEffect || ""} ${className || ""}`} style={{ width: size, height: size, ["--hue" as string]: hueFor(seed) }}>
    {url
      // eslint-disable-next-line @next/next/no-img-element -- Supabase public URL; already a 512px webp
      ? <img src={url} alt="" width={size} height={size} loading="lazy" decoding="async"/>
      : <span className="avatar-glyph" style={{ fontSize: size * 0.42 }}>{glyph && glyph !== "◉" ? glyph : (name || "?").slice(0, 1).toUpperCase()}</span>}
    {level !== undefined && <LevelBadge level={level} small/>}
  </span>;
}

/** The brand slogan. Always Arabic (and RTL) whatever the interface language; "الهمة" carries the accent. */
export function Slogan({ size = "md", lang, showTranslation = true, className }: { size?: "sm" | "md" | "lg" | "xl"; lang?: Language; showTranslation?: boolean; className?: string }) {
  return <figure className={`slogan slogan-${size} ${className || ""}`}>
    <blockquote lang="ar" dir="rtl" aria-label="صاحب الهمة لا يقف حتى يتم المهمة">
      <span className="sw" style={{ ["--d" as string]: 0 }}>صاحب</span>{" "}
      <span className="sw slogan-accent" style={{ ["--d" as string]: 1 }}>الهمة</span>{" "}
      <span className="sw" style={{ ["--d" as string]: 2 }}>لا يقف</span>{" "}
      <span className="sw" style={{ ["--d" as string]: 3 }}>حتى يتم</span>{" "}
      <span className="sw" style={{ ["--d" as string]: 4 }}>المهمة</span>
    </blockquote>
    {showTranslation && lang === "en" && <figcaption>The determined never stop until the task is done.</figcaption>}
  </figure>;
}

export function TitleTag({ code, lang }: { code: string | null | undefined; lang: Language }) {
  const name = rewardName(code, lang);
  return name ? <span className="title-tag">{name}</span> : null;
}

export function RarityTag({ rarity, lang }: { rarity: Rarity; lang: Language }) {
  return <span className={`rarity-tag r-${rarity}`}>{RARITY_LABEL[rarity][lang]}</span>;
}

// ---------------------------------------------------------------- level & XP
export function LevelBadge({ level, small, large }: { level: number; small?: boolean; large?: boolean }) {
  return <span className={`level-badge ${small ? "small" : ""} ${large ? "large" : ""}`} aria-label={`Level ${level}`}><b>{level}</b></span>;
}

export function XpBar({ xp, lang, compact }: { xp: number; lang: Language; compact?: boolean }) {
  const { level, into, needed, pct } = levelProgress(xp);
  const ar = lang === "ar";
  return <div className={`xp-bar ${compact ? "compact" : ""}`}>
    {!compact && <div className="xp-bar-labels"><span>{ar ? `المستوى ${level}` : `Level ${level}`}</span><span dir="ltr">{into} / {needed} XP</span></div>}
    <div className="xp-track" role="progressbar" aria-valuemin={0} aria-valuemax={needed} aria-valuenow={into} aria-label={ar ? "التقدم نحو المستوى التالي" : "Progress to next level"}>
      <i style={{ width: `${Math.max(2, pct * 100)}%` }}/>
    </div>
  </div>;
}

// ---------------------------------------------------------------- achievements
export const ACH_ICONS = { spark: Sparkles, flame: Flame, hourglass: Hourglass, crown: Crown, mountain: Mountain, check: Check, users: Users, flag: Flag, moon: Moon, sun: Sun, shield: Shield, star: Star };

export function AchievementBadge({ code, lang, locked, unlockedAt, showText = true, hidden }: { code: string; lang: Language; locked?: boolean; unlockedAt?: string | null; showText?: boolean; hidden?: boolean }) {
  const info = achievementInfo(code);
  if (!info) return null;
  const ar = lang === "ar";
  const Icon = hidden ? Lock : ACH_ICONS[info.icon];
  return <div className={`achievement r-${info.rarity} ${locked ? "locked" : ""}`} title={hidden ? "" : ar ? info.descAr : info.descEn}>
    <span className="achievement-gem"><Icon size={18}/></span>
    {showText && <div><strong>{hidden ? (ar ? "إنجاز سري" : "Secret achievement") : ar ? info.ar : info.en}</strong><small>{hidden ? (ar ? "استمر لتكتشفه" : "Keep going to discover it") : locked ? (ar ? info.descAr : info.descEn) : unlockedAt ? new Date(unlockedAt).toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "short" }) : ""}</small></div>}
  </div>;
}

export function SignInRequired({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  return <div className="game-empty"><Sparkles size={28}/><h3>{ar ? "سجّل الدخول لاستخدام هذه الميزة" : "Sign in to use this feature"}</h3></div>;
}

export const displayName = (p: { display_name?: string | null; username?: string | null } | null | undefined, ar: boolean) =>
  p?.display_name || p?.username || (ar ? "مستكشف" : "Explorer");

export const STAGE_NAMES = { ar: ["المخيم الأول", "مدرسة صغيرة", "القرية", "المكتبة", "المدينة"], en: ["First Camp", "Small School", "Village", "Library", "City"] };

export function WorldMini({ lang, level, stage }: { lang: Language; level: number; stage: number }) {
  const ar = lang === "ar";
  return <div className={`world-mini stage-${stage}`}><div className="world-head"><div><p>{ar ? "رحلتك" : "Your journey"}</p><h3>{STAGE_NAMES[lang][stage - 1]}</h3></div><span>{ar ? "مستوى" : "Lv."} {level}</span></div><div className="mini-island"><div className="island-glow"/><div className="house"><i/><b/></div><div className="path"><i/><i/><i/></div><div className="tree a"/><div className="tree b"/><div className="camp"><i/></div></div></div>;
}
