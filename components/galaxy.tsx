"use client";

import { createContext, PointerEvent as ReactPointerEvent, useContext, useEffect, useId, useMemo, useRef, useState, WheelEvent as ReactWheelEvent } from "react";
import { Check, Crown, Lock, Minus, Orbit, Pencil, Plus, RotateCcw, Sparkles, Trophy, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { formatDuration } from "@/lib/progress";
import { ARMS, constellationLinks, EARNED_KINDS, GalaxyBody, PICKABLE_KINDS, GalaxyKind, galaxyCounts, GALAXY_KINDS, isKindUnlocked, kindInfo, layoutGalaxy, nextKindUnlock, PlacedBody, rng } from "@/lib/galaxy";

// ---------------------------------------------------------------- shared SVG defs

const STAR_TEMPS = ["#9ab6ff", "#d6e4ff", "#fff6e6", "#ffd58f", "#ff9f70"];
const HUE_BUCKETS = 12;
const DefsCtx = createContext("g");

/** Gradients shared by every body in one SVG (cheap: no filters). */
function GalaxyDefs({ uid }: { uid: string }) {
  return <defs>
    {STAR_TEMPS.map((c, i) => <radialGradient key={c} id={`${uid}-glow${i}`}>
      <stop offset="0" stopColor="#fff" stopOpacity="1"/><stop offset=".18" stopColor={c} stopOpacity=".9"/><stop offset=".45" stopColor={c} stopOpacity=".22"/><stop offset="1" stopColor={c} stopOpacity="0"/>
    </radialGradient>)}
    {Array.from({ length: HUE_BUCKETS }, (_, i) => { const h = i * (360 / HUE_BUCKETS); return <radialGradient key={i} id={`${uid}-p${i}`} cx=".34" cy=".3" r=".85">
      <stop offset="0" stopColor={`hsl(${h} 90% 82%)`}/><stop offset=".45" stopColor={`hsl(${h} 62% 52%)`}/><stop offset=".85" stopColor={`hsl(${(h + 20) % 360} 60% 20%)`}/><stop offset="1" stopColor={`hsl(${(h + 20) % 360} 60% 8%)`}/>
    </radialGradient>; })}
    {Array.from({ length: HUE_BUCKETS }, (_, i) => { const h = i * (360 / HUE_BUCKETS); return <radialGradient key={i} id={`${uid}-n${i}`}>
      <stop offset="0" stopColor={`hsl(${h} 95% 70%)`} stopOpacity=".55"/><stop offset=".5" stopColor={`hsl(${(h + 30) % 360} 90% 55%)`} stopOpacity=".2"/><stop offset="1" stopColor={`hsl(${h} 90% 50%)`} stopOpacity="0"/>
    </radialGradient>; })}
    <radialGradient id={`${uid}-atmo`}><stop offset=".78" stopColor="#bcd4ff" stopOpacity="0"/><stop offset=".9" stopColor="#bcd4ff" stopOpacity=".35"/><stop offset="1" stopColor="#bcd4ff" stopOpacity="0"/></radialGradient>
    <radialGradient id={`${uid}-disk`}><stop offset=".3" stopColor="#000" stopOpacity="0"/><stop offset=".42" stopColor="#fff2c8" stopOpacity=".95"/><stop offset=".55" stopColor="#ff9a3c" stopOpacity=".8"/><stop offset=".8" stopColor="#c2410c" stopOpacity=".25"/><stop offset="1" stopColor="#7c2d12" stopOpacity="0"/></radialGradient>
    <linearGradient id={`${uid}-tail`} x1="0" x2="1"><stop offset="0" stopColor="#dff4ff" stopOpacity=".95"/><stop offset=".3" stopColor="#7dd3fc" stopOpacity=".45"/><stop offset="1" stopColor="#38bdf8" stopOpacity="0"/></linearGradient>
    <linearGradient id={`${uid}-beam`} x1="0" x2="1"><stop offset="0" stopColor="#e0f2ff" stopOpacity=".9"/><stop offset="1" stopColor="#a5b4fc" stopOpacity="0"/></linearGradient>
    <radialGradient id={`${uid}-core`}><stop offset="0" stopColor="#fffaf0"/><stop offset=".08" stopColor="#ffe7b0" stopOpacity=".95"/><stop offset=".25" stopColor="#f6b25c" stopOpacity=".45"/><stop offset=".55" stopColor="#a855f7" stopOpacity=".12"/><stop offset="1" stopColor="#1e1b4b" stopOpacity="0"/></radialGradient>
    <filter id={`${uid}-soft`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>;
}

const sparkle = (s: number) => `M0 ${-s} Q ${s * .08} ${-s * .08} ${s} 0 Q ${s * .08} ${s * .08} 0 ${s} Q ${-s * .08} ${s * .08} ${-s} 0 Q ${-s * .08} ${-s * .08} 0 ${-s}Z`;
const tempOf = (hue: number) => Math.floor((hue / 360) * STAR_TEMPS.length) % STAR_TEMPS.length;
const bucketOf = (hue: number) => Math.floor((hue / 360) * HUE_BUCKETS) % HUE_BUCKETS;

/** One celestial body drawn around (0,0). `s` is its base radius. */
export function BodyGlyph({ kind, s, hue, angle = 0, spin = 1 }: { kind: GalaxyKind; s: number; hue: number; angle?: number; spin?: number }) {
  const uid = useContext(DefsCtx);
  const t = tempOf(hue), b = bucketOf(hue);
  const glow = `url(#${uid}-glow${t})`;
  switch (kind) {
    case "star": return <g className="gx-twinkle" style={{ ["--d" as string]: `${2.5 + spin * 2}s` }}>
      <circle r={s * 2.6} fill={glow}/><path d={sparkle(s * 2.1)} fill="#fff" opacity=".85"/><path d={sparkle(s * 1.1)} fill="#fff" transform="rotate(45)" opacity=".5"/><circle r={s * .32} fill="#fff"/></g>;
    case "planet": return <g><circle r={s * 1.5} fill={`url(#${uid}-atmo)`}/><circle r={s} fill={`url(#${uid}-p${b})`}/>
      <path d={`M${-s * .9} ${-s * .15} Q 0 ${s * .12} ${s * .9} ${-s * .2}`} stroke="#fff" strokeOpacity=".12" strokeWidth={s * .18} fill="none"/></g>;
    case "moon": return <g><circle r={s * 1.45} fill={`url(#${uid}-atmo)`}/><circle r={s * .9} fill={`url(#${uid}-p${b})`}/>
      <g className="gx-orbit" style={{ ["--d" as string]: `${6 + spin * 4}s` }}><ellipse rx={s * 1.9} ry={s * 1.9} fill="none" stroke="#fff" strokeOpacity=".12" strokeWidth=".6"/><circle cx={s * 1.9} r={s * .3} fill={`url(#${uid}-p${(b + 6) % HUE_BUCKETS})`}/></g></g>;
    case "comet": return <g transform={`rotate(${angle})`}><path d={`M0 ${-s * .45} L${s * 7} ${-s * 1.2} Q ${s * 7.6} 0 ${s * 7} ${s * 1.2} L0 ${s * .45}Z`} fill={`url(#${uid}-tail)`} opacity=".85"/>
      <path d={`M0 ${-s * .2} L${s * 9} ${-s * .5} L${s * 9} ${s * .1}Z`} fill={`url(#${uid}-tail)`} opacity=".5"/><circle r={s * 1.6} fill={`url(#${uid}-glow1)`}/><circle r={s * .45} fill="#fff"/></g>;
    case "ringed": return <g transform={`rotate(${(angle % 50) - 25})`}>
      <path d={`M${-s * 1.7} 0 A ${s * 1.7} ${s * .5} 0 0 1 ${s * 1.7} 0`} fill="none" stroke={`hsl(${hue} 70% 80%)`} strokeOpacity=".55" strokeWidth={s * .26}/>
      <circle r={s * .85} fill={`url(#${uid}-p${b})`}/>
      <path d={`M${-s * 1.7} 0 A ${s * 1.7} ${s * .5} 0 0 0 ${s * 1.7} 0`} fill="none" stroke={`hsl(${hue} 70% 82%)`} strokeOpacity=".85" strokeWidth={s * .26}/>
      <path d={`M${-s * 1.35} 0 A ${s * 1.35} ${s * .38} 0 0 0 ${s * 1.35} 0`} fill="none" stroke={`hsl(${hue} 60% 70%)`} strokeOpacity=".5" strokeWidth={s * .1}/></g>;
    case "nebula": { const r = rng(Math.floor(hue * 97 + angle)); return <g className="gx-breathe" style={{ ["--d" as string]: `${7 + spin * 3}s` }}>
      {Array.from({ length: 5 }, (_, i) => <circle key={i} cx={(r() - .5) * s * 1.6} cy={(r() - .5) * s * 1.2} r={s * (.8 + r() * .7)} fill={`url(#${uid}-n${(b + i * 2) % HUE_BUCKETS})`}/>)}
      {Array.from({ length: 4 }, (_, i) => <circle key={`s${i}`} cx={(r() - .5) * s * 1.4} cy={(r() - .5) * s} r={.8 + r()} fill="#fff" opacity=".9"/>)}</g>; }
    case "binary": return <g><circle r={s * 3} fill={`url(#${uid}-glow${t})`} opacity=".5"/><g className="gx-orbit" style={{ ["--d" as string]: `${3 + spin * 2}s` }}>
      <g transform={`translate(${s * .9} 0)`}><circle r={s * 1.6} fill={`url(#${uid}-glow0)`}/><circle r={s * .32} fill="#fff"/></g>
      <g transform={`translate(${-s * .9} 0)`}><circle r={s * 1.4} fill={`url(#${uid}-glow4)`}/><circle r={s * .28} fill="#fff"/></g></g></g>;
    case "pulsar": return <g><g className="gx-orbit" style={{ ["--d" as string]: `${1.6 + spin}s` }}>
      <path d={`M0 0 L${s * 4.2} ${-s * .4} L${s * 4.2} ${s * .4}Z`} fill={`url(#${uid}-beam)`}/><path d={`M0 0 L${s * 4.2} ${-s * .4} L${s * 4.2} ${s * .4}Z`} fill={`url(#${uid}-beam)`} transform="rotate(180)"/></g>
      <circle r={s * 2} fill={`url(#${uid}-glow0)`} className="gx-pulse"/><circle r={s * .35} fill="#fff"/></g>;
    case "supernova": return <g>
      <circle r={s * 3.2} fill={`url(#${uid}-n${b})`} className="gx-breathe" style={{ ["--d" as string]: "5s" }}/>
      <circle r={s * 2.1} fill="none" stroke={`hsl(${hue} 95% 75%)`} strokeOpacity=".55" strokeWidth={s * .16} className="gx-shock"/>
      <circle r={s * 1.4} fill="none" stroke="#fff3d6" strokeOpacity=".5" strokeWidth={s * .1} className="gx-shock" style={{ animationDelay: "-1.2s" }}/>
      <g opacity=".85">{Array.from({ length: 10 }, (_, i) => <line key={i} x1={0} y1={-s * .6} x2={0} y2={-s * (i % 2 ? 2 : 2.8)} stroke="#fff" strokeWidth={s * .08} strokeLinecap="round" transform={`rotate(${i * 36 + angle % 36})`}/>)}</g>
      <circle r={s * 1.5} fill={`url(#${uid}-glow3)`}/><circle r={s * .38} fill="#fff"/></g>;
    case "quasar": return <g transform={`rotate(${(angle % 50) - 25})`}>
      <path d={`M0 0 L${-s * .35} ${-s * 6} L${s * .35} ${-s * 6}Z`} fill={`url(#${uid}-beam)`} transform="rotate(90)"/>
      <path d={`M0 0 L${-s * .35} ${-s * 6} L${s * .35} ${-s * 6}Z`} fill={`url(#${uid}-beam)`} transform="rotate(-90)"/>
      <ellipse rx={s * .7} ry={s * 2.2} fill={`url(#${uid}-disk)`} className="gx-breathe" style={{ ["--d" as string]: "3s" }}/>
      <circle r={s * 2} fill={`url(#${uid}-glow0)`}/><circle r={s * .4} fill="#fff"/></g>;
    case "wormhole": return <g>
      <circle r={s * 2.4} fill={`url(#${uid}-n${b})`} opacity=".7"/>
      <g className="gx-orbit" style={{ ["--d" as string]: `${8 + spin * 4}s` }}>{[2, 1.6, 1.25, .95, .7].map((k, i) => <ellipse key={i} rx={s * k} ry={s * k * .62} cx={s * (2 - k) * .18} fill="none"
        stroke={`hsl(${(hue + i * 25) % 360} 90% ${70 - i * 6}%)`} strokeOpacity={.75 - i * .08} strokeWidth={s * (.16 - i * .02)} strokeDasharray={i % 2 ? `${s * .6} ${s * .3}` : undefined}/>)}</g>
      <ellipse rx={s * .5} ry={s * .32} cx={s * .3} fill="#05030f"/></g>;
    case "dyson": { const ring = (rot: number) => <ellipse key={rot} rx={s * 1.25} ry={s * .42} transform={`rotate(${rot})`} fill="none" stroke="#fcd34d" strokeOpacity=".75" strokeWidth={s * .07} strokeDasharray={`${s * .32} ${s * .14}`}/>;
      return <g>
        <circle r={s * 2.4} fill={`url(#${uid}-glow3)`} opacity=".85" className="gx-breathe" style={{ ["--d" as string]: "4s" }}/>
        <circle r={s * .55} fill="#fff7d6"/>
        <g className="gx-orbit" style={{ ["--d" as string]: "18s" }}>{[0, 45, 90, 135].map(ring)}</g>
        <circle r={s * 1.28} fill="none" stroke="#fde68a" strokeOpacity=".55" strokeWidth={s * .06}/></g>; }
    case "spiral": return <g transform={`rotate(${angle})`}>
      <circle r={s * 1.9} fill={`url(#${uid}-n${b})`} opacity=".75"/>
      <g className="gx-orbit" style={{ ["--d" as string]: "22s" }} fill="none" strokeLinecap="round">
        {[0, 180].map(rot => <path key={rot} transform={`rotate(${rot})`} d={`M0 0 C ${s * .6} ${-s * .2} ${s * 1} ${s * .5} ${s * .5} ${s * 1.1} S ${-s * .9} ${s * 1.6} ${-s * 1.6} ${s * .6}`}
          stroke={`hsl(${hue} 90% 80%)`} strokeOpacity=".8" strokeWidth={s * .2}/>)}
        {[90, 270].map(rot => <path key={rot} transform={`rotate(${rot})`} d={`M0 0 C ${s * .5} ${-s * .15} ${s * .8} ${s * .4} ${s * .4} ${s * .85}`}
          stroke="#e9d5ff" strokeOpacity=".5" strokeWidth={s * .1}/>)}</g>
      <circle r={s * .7} fill={`url(#${uid}-glow3)`}/><circle r={s * .22} fill="#fff"/></g>;
    case "eye": return <g transform={`rotate(${(angle % 40) - 20})`}>
      <ellipse rx={s * 2.2} ry={s * 1.6} fill={`url(#${uid}-n${(b + 7) % HUE_BUCKETS})`} opacity=".7" className="gx-breathe" style={{ ["--d" as string]: "7s" }}/>
      <ellipse rx={s * 1.45} ry={s * 1.05} fill="none" stroke="#fb7185" strokeOpacity=".75" strokeWidth={s * .34}/>
      <ellipse rx={s * 1.1} ry={s * .8} fill="none" stroke="#38bdf8" strokeOpacity=".7" strokeWidth={s * .22}/>
      <ellipse rx={s * .8} ry={s * .58} fill="#0c1a3a" opacity=".85"/>
      <circle r={s * .5} fill={`url(#${uid}-glow0)`}/><circle r={s * .16} fill="#fff"/></g>;
    case "crystal": { const pts = (k: number) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i - Math.PI / 2; return `${(Math.cos(a) * s * k).toFixed(2)},${(Math.sin(a) * s * k).toFixed(2)}`; }).join(" ");
      return <g transform={`rotate(${angle % 60})`}>
        <circle r={s * 2.2} fill={`url(#${uid}-glow1)`} opacity=".7"/>
        <polygon points={pts(1.15)} fill="#7dd3fc" fillOpacity=".35" stroke="#e0f2fe" strokeWidth={s * .07}/>
        <polygon points={pts(.72)} fill="#bae6fd" fillOpacity=".55" stroke="#f0f9ff" strokeOpacity=".8" strokeWidth={s * .05}/>
        {Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i - Math.PI / 2; return <line key={i} x1={0} y1={0} x2={Math.cos(a) * s * 1.15} y2={Math.sin(a) * s * 1.15} stroke="#f0f9ff" strokeOpacity=".45" strokeWidth={s * .04}/>; })}
        <path d={sparkle(s * .9)} fill="#fff" className="gx-twinkle" style={{ ["--d" as string]: "2.2s" }}/></g>; }
    case "aurora": return <g>
      <circle r={s * 1.9} fill={`url(#${uid}-n4)`} opacity=".8" className="gx-breathe" style={{ ["--d" as string]: "6s" }}/>
      <circle r={s} fill={`url(#${uid}-p${(b + 5) % HUE_BUCKETS})`}/>
      <g className="gx-orbit" style={{ ["--d" as string]: "14s" }} fill="none" strokeLinecap="round">
        <path d={`M${-s * 1.5} ${-s * .2} Q ${-s * .7} ${-s * 1.1} 0 ${-s * .45} T ${s * 1.5} ${-s * .35}`} stroke="#6ee7b7" strokeOpacity=".85" strokeWidth={s * .22}/>
        <path d={`M${-s * 1.45} ${s * .3} Q ${-s * .5} ${-s * .4} ${s * .2} ${s * .15} T ${s * 1.45} ${s * .05}`} stroke="#f0abfc" strokeOpacity=".7" strokeWidth={s * .16}/>
        <path d={`M${-s * 1.3} ${s * .7} Q 0 ${s * .2} ${s * 1.3} ${s * .6}`} stroke="#a5f3fc" strokeOpacity=".55" strokeWidth={s * .1}/></g></g>;
    case "magnetar": return <g>
      <circle r={s * 3.4} fill={`url(#${uid}-glow0)`} opacity=".55" className="gx-pulse"/>
      <g className="gx-orbit" style={{ ["--d" as string]: "5s" }} fill="none" stroke="#a5b4fc" strokeWidth={s * .09}>
        {[0, 60, 120].map(rot => <ellipse key={rot} rx={s * 2.4} ry={s * .9} transform={`rotate(${rot})`} strokeOpacity=".7"/>)}</g>
      <g className="gx-orbit" style={{ ["--d" as string]: "2.4s" }}>
        <path d={`M0 0 L${s * .45} ${-s * 5.5} L${-s * .45} ${-s * 5.5}Z`} fill={`url(#${uid}-beam)`} transform="rotate(90)"/>
        <path d={`M0 0 L${s * .45} ${-s * 5.5} L${-s * .45} ${-s * 5.5}Z`} fill={`url(#${uid}-beam)`} transform="rotate(-90)"/></g>
      <circle r={s * 1.3} fill={`url(#${uid}-glow0)`}/><circle r={s * .5} fill="#fff"/>
      <circle r={s * .78} fill="none" stroke="#e0e7ff" strokeWidth={s * .08} className="gx-pulse"/></g>;
    case "blackhole": return <g transform={`rotate(${(angle % 40) - 20})`}>
      <ellipse rx={s * 2.4} ry={s * .75} fill={`url(#${uid}-disk)`}/>
      <circle r={s * 1.05} fill="none" stroke="#ffd9a0" strokeOpacity=".7" strokeWidth={s * .14}/>
      <circle r={s * .92} fill="#000"/>
      <path d={`M${-s * 2.2} ${s * .05} A ${s * 2.2} ${s * .6} 0 0 0 ${s * 2.2} ${s * .05}`} fill="none" stroke="#ffb35c" strokeOpacity=".9" strokeWidth={s * .22}/></g>;
  }
}

/** Little standalone icon of a kind (picker, legend, summary). */
export function KindIcon({ kind, size = 40, hue = 210 }: { kind: GalaxyKind; size?: number; hue?: number }) {
  const uid = useId().replace(/:/g, "");
  const s = kind === "dyson" ? 8 : kind === "spiral" ? 8.5 : kind === "eye" ? 7 : kind === "magnetar" ? 5 : kind === "aurora" ? 8 : kind === "crystal" ? 9 : kind === "supernova" ? 5.5 : kind === "quasar" ? 4.2 : kind === "wormhole" ? 7.5 : kind === "comet" ? 3 : kind === "pulsar" || kind === "binary" ? 4.6 : kind === "nebula" ? 9 : kind === "ringed" ? 8 : kind === "blackhole" ? 7 : kind === "star" ? 5.5 : 9;
  return <svg width={size} height={size} viewBox="-20 -20 40 40" aria-hidden="true" className="gx-icon">
    <DefsCtx.Provider value={uid}><GalaxyDefs uid={uid}/><g transform={kind === "comet" ? "translate(-11 6)" : undefined}><BodyGlyph kind={kind} s={s} hue={hue} angle={kind === "comet" ? -25 : 10}/></g></DefsCtx.Provider>
  </svg>;
}

/** Focus Mode: the chosen body takes shape as the session progresses. */
export function FormingBody({ kind, progress, lang, paused }: { kind: GalaxyKind; progress: number; lang: Language; paused?: boolean }) {
  const uid = "fb" + useId().replace(/:/g, "");
  const p = Math.min(1, Math.max(0, progress));
  const s = kind === "dyson" ? 12 : kind === "spiral" ? 12 : kind === "eye" ? 10 : kind === "magnetar" ? 7 : kind === "aurora" ? 11 : kind === "crystal" ? 13 : kind === "supernova" ? 8 : kind === "quasar" ? 6 : kind === "wormhole" ? 11 : kind === "comet" ? 4 : kind === "pulsar" || kind === "binary" ? 6 : kind === "nebula" ? 12 : kind === "ringed" ? 10 : kind === "blackhole" ? 9 : kind === "star" ? 8 : 11;
  const C = 2 * Math.PI * 46;
  const dust = useMemo(() => { const r = rng(kind.length * 977); return Array.from({ length: 18 }, (_, i) => ({ a: r() * 360, d: 2.5 + r() * 3.5, delay: -r() * 6, size: .6 + r() * 1.2, i })); }, [kind]);
  return <div className={`fb ${paused ? "paused" : ""} ${p >= 1 ? "done" : ""}`} style={{ ["--fp" as string]: p }} aria-label={lang === "ar" ? `يتشكّل: ${kindInfo(kind).ar}` : `Forming: ${kindInfo(kind).en}`}>
    <svg viewBox="-60 -60 120 120" aria-hidden="true">
      <DefsCtx.Provider value={uid}><GalaxyDefs uid={uid}/>
        <circle r={46} className="fb-track"/>
        <circle r={46} className="fb-ring" strokeDasharray={C} strokeDashoffset={C * (1 - p)} transform="rotate(-90)"/>
        <g className="fb-dust">{dust.map(d => <g key={d.i} transform={`rotate(${f1(d.a)})`}><circle className="fb-mote" r={d.size} style={{ animationDuration: `${d.d}s`, animationDelay: `${d.delay}s` }}/></g>)}</g>
        <g className="fb-body" transform={`scale(${f1((0.3 + 0.7 * p) * 1.7 * 100) / 100})`} opacity={f1(0.35 + 0.65 * p)}><BodyGlyph kind={kind} s={s} hue={210} angle={kind === "comet" ? -30 : 10}/></g>
      </DefsCtx.Provider>
    </svg>
    <span>{lang === "ar" ? "يتشكّل" : "Forming"} · <b>{kindInfo(kind)[lang]}</b> <i dir="ltr">{Math.floor(p * 100)}%</i></span>
  </div>;
}

// ---------------------------------------------------------------- the galaxy scene

const R = 520;
/** Viewing tilt: the disc is seen at an angle, so it fills wide frames. */
const TILT = 0.56;
const f1 = (n: number) => Math.round(n * 10) / 10;
function Backdrop({ uid, seed, count }: { uid: string; seed: number; count: number }) {
  // Dust lanes + faint arm stars make even a young galaxy look like a galaxy.
  const { dust, field, arms } = useMemo(() => {
    const r = rng(seed);
    const reach = Math.min(R, 200 + Math.sqrt(count) * 32);
    const arms = Array.from({ length: ARMS }, (_, a) => {
      const pts: string[] = [];
      for (let d = 18; d <= reach; d += 12) { const th = (a * 2 * Math.PI) / ARMS + Math.log(1 + d / 40) * 1.55; pts.push(`${f1(Math.cos(th) * d)},${f1(Math.sin(th) * d * TILT)}`); }
      return `M${pts.join(" L")}`;
    });
    const dust = Array.from({ length: 1100 }, () => {
      const a = Math.floor(r() * ARMS), d = 14 + Math.pow(r(), .8) * reach;
      const th = (a * 2 * Math.PI) / ARMS + Math.log(1 + d / 40) * 1.55 + (r() - .5) * (0.35 + 22 / (d + 20));
      return { x: f1(Math.cos(th) * d), y: f1(Math.sin(th) * d * TILT), o: f1(.15 + r() * .6), s: f1(.35 + r() * 1.05), c: r() < .2 ? "#ffd9a8" : r() < .3 ? "#a5c8ff" : "#eef1ff" };
    });
    const field = Array.from({ length: 220 }, () => ({ x: f1((r() - .5) * R * 2.2), y: f1((r() - .5) * R * 1.3), o: f1(.12 + r() * .5), s: f1(.3 + r() * .9) }));
    return { dust, field, arms };
  }, [seed, count]);
  return <>
    <g className="gx-field">{field.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.s} fill="#cdd9ff" opacity={p.o}/>)}</g>
    <ellipse rx={R * .95} ry={R * .95 * TILT} fill={`url(#${uid}-core)`} opacity=".6"/>
    <g filter={`url(#${uid}-soft)`} opacity=".55">{arms.map((d, i) => <path key={i} d={d} stroke={i % 2 ? "#7c6cff" : "#4f8dff"} strokeWidth="40" strokeOpacity=".42" fill="none" strokeLinecap="round"/>)}</g>
    <g>{arms.map((d, i) => <path key={i} d={d} stroke="#c4b5fd" strokeWidth="1.2" strokeOpacity=".16" fill="none" strokeDasharray="2 9"/>)}</g>
    <g>{dust.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.s} fill={p.c} opacity={p.o}/>)}</g>
    <ellipse rx={150} ry={150 * TILT + 20} fill={`url(#${uid}-core)`}/>
    <circle r={10} fill="#fffaf0" className="gx-pulse"/>
  </>;
}

export function GalaxyScene({ bodies, lang, interactive = true, highlightId, className = "", seed = 7, onRename }: {
  bodies: GalaxyBody[]; lang: Language; interactive?: boolean; highlightId?: number | string | null; className?: string; seed?: number;
  onRename?: (id: GalaxyBody["id"], name: string) => Promise<void>;
}) {
  const ar = lang === "ar";
  const uid = "gx" + useId().replace(/:/g, "");
  const placed = useMemo(() => layoutGalaxy(bodies, R - 40), [bodies]);
  const links = useMemo(() => constellationLinks(bodies), [bodies]);
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const [picked, setPicked] = useState<PlacedBody | null>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const half = R / view.z, halfY = half * TILT * 1.12;
  const zoomBy = (f: number) => setView(v => ({ ...v, z: Math.min(8, Math.max(1, v.z * f)) }));
  const onWheel = (e: ReactWheelEvent) => { if (!interactive) return; zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); };
  const onDown = (e: ReactPointerEvent) => { if (!interactive) return; drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current; if (!d || !svgRef.current) return;
    const k = (2 * half) / svgRef.current.getBoundingClientRect().width;
    const dx = (e.clientX - d.x) * k, dy = (e.clientY - d.y) * k;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    const lim = R - half, limY = (R - half) * TILT;
    setView(v => ({ ...v, x: Math.max(-lim, Math.min(lim, d.vx - dx)), y: Math.max(-limY, Math.min(limY, d.vy - dy)) }));
  };
  const onUp = () => { setTimeout(() => { drag.current = null; }, 0); };
  // Prevent the page from scrolling while zooming the galaxy with the wheel.
  useEffect(() => {
    const el = svgRef.current; if (!el || !interactive) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", stop, { passive: false });
    return () => el.removeEventListener("wheel", stop);
  }, [interactive]);

  return <div className={`gx-scene ${className}`}>
    <svg ref={svgRef} viewBox={`${f1(view.x - half)} ${f1(view.y - halfY)} ${f1(half * 2)} ${f1(halfY * 2)}`} preserveAspectRatio={interactive ? "xMidYMid meet" : "xMidYMid slice"} className={interactive ? "gx-svg interactive" : "gx-svg"}
      onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} role="img" aria-label={ar ? `مجرتك: ${bodies.length} جرماً` : `Your galaxy: ${bodies.length} bodies`}>
      <DefsCtx.Provider value={uid}>
        <GalaxyDefs uid={uid}/>
        <g>
          <Backdrop uid={uid} seed={seed} count={bodies.length}/>
          <g className="gx-links">{links.map(l => { const a = placed[l.a], b = placed[l.b]; return <line key={`${l.a}-${l.b}`} x1={f1(a.x)} y1={f1(a.y * TILT)} x2={f1(b.x)} y2={f1(b.y * TILT)}
            className={l.streak ? "gx-link streak" : "gx-link"}/>; })}</g>
          {placed.map(p => <g key={p.id} transform={`translate(${f1(p.x)} ${f1(p.y * TILT)})`} className={`gx-body ${p.id === highlightId ? "gx-new" : ""} ${picked?.id === p.id ? "on" : ""}`}
            onClick={() => { if (interactive && !drag.current?.moved) setPicked(p); }}>
            {interactive && <circle r={Math.max(p.size * 2, 12)} fill="transparent"/>}
            <BodyGlyph kind={p.kind} s={p.size} hue={p.hue} angle={p.angle} spin={p.spin}/>
            {p.id === highlightId && <circle r={p.size * 3.2} className="gx-new-ring"/>}
          </g>)}
        </g>
      </DefsCtx.Provider>
    </svg>
    {interactive && <div className="gx-zoom">
      <button onClick={() => zoomBy(1.4)} aria-label={ar ? "تكبير" : "Zoom in"}><Plus size={16}/></button>
      <button onClick={() => zoomBy(1 / 1.4)} aria-label={ar ? "تصغير" : "Zoom out"}><Minus size={16}/></button>
      <button onClick={() => setView({ z: 1, x: 0, y: 0 })} aria-label={ar ? "إعادة الضبط" : "Reset view"}><RotateCcw size={15}/></button>
    </div>}
    {picked && <div className="gx-card" role="dialog">
      <KindIcon kind={picked.kind} size={48} hue={picked.hue}/>
      <div><b>{picked.name || kindInfo(picked.kind)[lang]}</b>{picked.name && <small>{kindInfo(picked.kind)[lang]}</small>}
        {picked.task && <small className="gx-task">{ar ? "مهمة: " : "Task: "}{picked.task}</small>}<small>{new Date(picked.created_at).toLocaleDateString(ar ? "ar" : "en", { day: "numeric", month: "long", year: "numeric" })}</small>
        <small>{ar ? `وُلد من ${formatDuration(picked.minutes * 60, lang)} تركيز` : `Born from ${formatDuration(picked.minutes * 60, lang)} of focus`}</small>
        {onRename && <RenameBody key={picked.id} lang={lang} initial={picked.name || picked.task?.slice(0, 40) || ""} onSave={async name => { await onRename(picked.id, name); setPicked({ ...picked, name: name.trim() || null }); }}/>}</div>
      <button onClick={() => setPicked(null)} aria-label={ar ? "إغلاق" : "Close"}><X size={15}/></button>
    </div>}
  </div>;
}

/** A fixed sample galaxy (welcome screen). */
export const DEMO_GALAXY: GalaxyBody[] = (() => {
  const r = rng(2026), kinds = GALAXY_KINDS.map(k => k.id);
  return Array.from({ length: 70 }, (_, i) => ({ id: i, kind: r() < .5 ? "star" : kinds[Math.floor(r() * kinds.length)], seed: Math.floor(r() * 1e9), minutes: 15 + Math.floor(r() * 60), created_at: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 3), 12)).toISOString() }));
})();

function RenameBody({ lang, initial, onSave }: { lang: Language; initial: string; onSave: (name: string) => Promise<void> }) {
  const ar = lang === "ar";
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!open) return <button className="gx-rename" onClick={() => setOpen(true)}><Pencil size={12}/>{ar ? "سمِّه" : "Name it"}</button>;
  const save = async () => { setBusy(true); setError(false); try { await onSave(value); setOpen(false); } catch { setError(true); } finally { setBusy(false); } };
  return <form className="gx-rename-form" onSubmit={e => { e.preventDefault(); void save(); }}>
    <input value={value} maxLength={40} autoFocus onChange={e => setValue(e.target.value)} placeholder={ar ? "اسم هذا الجرم" : "Name this body"} aria-label={ar ? "الاسم" : "Name"}/>
    <button type="submit" disabled={busy}><Check size={14}/></button>
    {error && <small className="gx-err">{ar ? "تعذّر الحفظ" : "Couldn't save"}</small>}
  </form>;
}

// ---------------------------------------------------------------- data

export interface GalaxyData { level: number; bodies: GalaxyBody[] }
export async function fetchGalaxy(username?: string | null): Promise<GalaxyData | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_galaxy", { p_username: username ?? null });
  if (error) throw error;
  return (data as GalaxyData | null) || null;
}

export function useGalaxy(username: string | null | undefined, enabled = true, version = 0) {
  const [state, setState] = useState<{ key: string; data: GalaxyData | null; error: boolean } | null>(null);
  const key = `${username || ""}:${version}`;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetchGalaxy(username).then(data => { if (active) setState({ key, data, error: false }); }).catch(() => { if (active) setState({ key, data: null, error: true }); });
    return () => { active = false; };
  }, [username, enabled, key]);
  return state && state.key === key ? state : null;
}

// ---------------------------------------------------------------- page

export function GalaxyPage({ lang, level, signedIn, premium = false }: { lang: Language; level: number; signedIn: boolean; premium?: boolean }) {
  const ar = lang === "ar";
  const [version, setVersion] = useState(0);
  const g = useGalaxy(null, signedIn && !!supabase, version);
  const bodies = g?.data?.bodies || [];
  const rename = async (id: GalaxyBody["id"], name: string) => {
    if (!supabase) return;
    const { error } = await supabase.rpc("name_galaxy_body", { p_body: id, p_name: name });
    if (error) throw error;
    setVersion(v => v + 1);
  };
  const counts = galaxyCounts(bodies);
  const minutes = bodies.reduce((a, b) => a + b.minutes, 0);
  const next = nextKindUnlock(level);
  const newest = bodies.length ? bodies[bodies.length - 1].id : null;
  return <div className="game-page galaxy-page">
    <section className="gx-hero">
      <GalaxyScene bodies={bodies} lang={lang} highlightId={newest} className="gx-big" onRename={signedIn ? rename : undefined}/>
      <div className="gx-hero-text">
        <p><Orbit size={14}/>{ar ? "مجرتك" : "Your galaxy"}</p>
        <h1>{bodies.length ? (ar ? `${bodies.length.toLocaleString("ar-EG")} جرماً سماوياً` : `${bodies.length.toLocaleString()} celestial bodies`) : (ar ? "مجرة تنتظر نجمها الأول" : "A galaxy waiting for its first star")}</h1>
        <span>{bodies.length ? (ar ? `صُنعت من ${formatDuration(minutes * 60, lang)} من التركيز` : `Forged from ${formatDuration(minutes * 60, lang)} of focus`) : (ar ? "أكمل جلسة تركيز ليولد أول جرم" : "Complete a focus session to create your first body")}</span>
      </div>
    </section>
    {!signedIn && <p className="muted">{ar ? "سجّل الدخول لحفظ مجرتك." : "Sign in to keep your galaxy."}</p>}
    {g?.error && <p className="form-error">{ar ? "تعذّر تحميل المجرة." : "Couldn't load your galaxy."}</p>}
    <section className="glass-panel">
      <h3 className="panel-h"><Sparkles size={16}/>{ar ? "أجرام المجرة" : "Celestial bodies"}</h3>
      <p className="muted small">{ar ? "اختر نوع الجرم من صفحة التركيز قبل أن تبدأ. كلما ارتفع مستواك فُتحت أجرام أندر." : "Pick the kind of body on the Focus page before you start. Rarer bodies unlock as your level rises."}</p>
      <div className="gx-legend">{PICKABLE_KINDS.map(k => { const open = isKindUnlocked(k.id, level, premium); return <div key={k.id} className={`gx-kind ${open ? "" : "locked"} ${k.premium ? "prem" : ""}`}>
        <KindIcon kind={k.id} size={54}/>
        <div><b>{k[lang]}{k.premium && <span className="prem-tag"><Crown size={10}/>{ar ? "مميز" : "Premium"}</span>}</b><small>{open || k.premium ? (ar ? k.descAr : k.descEn) : (ar ? `يُفتح في المستوى ${k.level}` : `Unlocks at level ${k.level}`)}</small></div>
        {open ? <span className="gx-count">{(counts[k.id] || 0).toLocaleString(ar ? "ar-EG" : "en-US")}</span> : k.premium ? <Crown size={15}/> : <Lock size={15}/>}
      </div>; })}</div>
      <h3 className="panel-h gx-earned-h"><Trophy size={16}/>{ar ? "أجرام تُكتسب بالإنجاز" : "Earned by achievement"}</h3>
      <p className="muted small">{ar ? "لا تُختار — تحصل على واحد تلقائياً في كل مرة تحقق الهدف." : "These can't be picked — you get one automatically every time you hit the goal."}</p>
      <div className="gx-legend">{EARNED_KINDS.map(k => { const have = counts[k.id] || 0; return <div key={k.id} className={`gx-kind earned ${k.id === "magnetar" ? "legend" : ""} ${have ? "" : "locked"}`}>
        <KindIcon kind={k.id} size={54}/>
        <div><b>{k[lang]}</b><small>{ar ? k.earned!.ar : k.earned!.en}</small></div>
        <span className="gx-count">{have.toLocaleString(ar ? "ar-EG" : "en-US")}</span></div>; })}</div>
      {next && <p className="gx-next"><Lock size={13}/>{ar ? `التالي: ${next.ar} في المستوى ${next.level}` : `Next: ${next.en} at level ${next.level}`}</p>}
    </section>
  </div>;
}

/** Compact galaxy (dashboard card, profile). */
export function GalaxyMini({ lang, username, enabled = true }: { lang: Language; username?: string | null; enabled?: boolean }) {
  const ar = lang === "ar";
  const g = useGalaxy(username, enabled && !!supabase);
  const bodies = g?.data?.bodies || [];
  if (g && !g.data && username) return <p className="muted">{ar ? "المجرة خاصة." : "This galaxy is private."}</p>;
  return <div className="gx-mini"><GalaxyScene bodies={bodies} lang={lang} interactive={!!username} className="gx-small"/>
    <span className="gx-mini-count"><Orbit size={13}/>{ar ? `${bodies.length.toLocaleString("ar-EG")} جرماً` : `${bodies.length} bodies`}</span></div>;
}

/** Focus page: what this session will become. */
export function KindPicker({ lang, level, value, onChange, premium = false }: { lang: Language; level: number; value: GalaxyKind; onChange: (k: GalaxyKind) => void; premium?: boolean }) {
  const ar = lang === "ar";
  return <div className="gx-picker"><span>{ar ? "ماذا ستضيف لمجرتك؟" : "What will this session become?"}</span>
    <div role="radiogroup" aria-label={ar ? "نوع الجرم" : "Body kind"}>{PICKABLE_KINDS.map(k => { const open = isKindUnlocked(k.id, level, premium); return <button key={k.id} role="radio" aria-checked={value === k.id} disabled={!open}
      className={`${value === k.id ? "on" : ""} ${k.premium ? "prem" : ""}`} onClick={() => onChange(k.id)}
      title={open ? k[lang] : k.premium ? (ar ? "للمشتركين المميزين" : "Premium only") : (ar ? `يُفتح في المستوى ${k.level}` : `Unlocks at level ${k.level}`)}>
      <KindIcon kind={k.id} size={34}/>{open ? <small>{k[lang]}</small> : k.premium ? <small className="gx-lock"><Crown size={10}/>{ar ? "مميز" : "Pro"}</small> : <small className="gx-lock"><Lock size={10}/>{k.level}</small>}</button>; })}</div></div>;
}
