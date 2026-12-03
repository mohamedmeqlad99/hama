"use client";

import { PointerEvent as ReactPointerEvent, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Award, BarChart3, ChevronLeft, ChevronRight, Crown, Flame, Orbit, Share2, Trophy, Users } from "lucide-react";
import { Language } from "@/lib/i18n";
import { DEMO_GALAXY, FormingBody, GalaxyScene, KindIcon } from "@/components/galaxy";

// Welcome page slideshow: one slide per benefit, each with a small live visual.
// Auto-advances (paused on hover/focus, off with reduced motion), swipeable.

interface Slide { key: string; icon: typeof Orbit; title: { ar: string; en: string }; text: { ar: string; en: string }; visual: (lang: Language) => ReactNode }

const bars = [35, 0, 60, 95, 45, 75, 110];

const SLIDES: Slide[] = [
  { key: "galaxy", icon: Orbit,
    title: { ar: "ابنِ مجرتك", en: "Build your own galaxy" },
    text: { ar: "كل جلسة تركيز تضيف نجماً أو كوكباً أو مذنّباً إلى مجرتك. أيام التتابع تتحول إلى أبراج ذهبية.", en: "Every focus session adds a star, planet or comet to your galaxy. Streak days turn into golden constellations." },
    visual: lang => <GalaxyScene bodies={DEMO_GALAXY} lang={lang} interactive={false} className="ws-galaxy"/> },
  { key: "focus", icon: Flame,
    title: { ar: "تركيز عميق بلا تشتت", en: "Deep, distraction-free focus" },
    text: { ar: "مؤقت بومودورو بأصوات هادئة وبيئات جميلة. اختر ما ستصنعه وشاهده يتشكّل أثناء تركيزك.", en: "A Pomodoro timer with calm sounds and beautiful scenes. Pick what you'll create and watch it form as you focus." },
    visual: lang => <div className="ws-focus"><FormingBody kind="ringed" progress={0.68} lang={lang}/><b dir="ltr">17:12</b></div> },
  { key: "stats", icon: BarChart3,
    title: { ar: "شاهد تقدّمك", en: "See your progress" },
    text: { ar: "إحصاءات يومية وأسبوعية، سلاسل أيام، ومستويات وخبرة تُظهر لك كم تطوّرت.", en: "Daily and weekly stats, streaks, levels and XP that show how far you've come." },
    visual: lang => <div className="ws-stats" dir="ltr">
      <div className="ws-tiles"><span><b>2h 15m</b><small>{lang === "ar" ? "اليوم" : "today"}</small></span><span><b>12</b><small>{lang === "ar" ? "يوماً متتالياً" : "day streak"}</small></span><span><b>Lv 9</b><small>XP</small></span></div>
      <div className="ws-bars">{bars.map((v, i) => <i key={i} style={{ height: `${Math.max(4, v / 1.2)}%` }} className={i === bars.length - 1 ? "on" : ""}/>)}</div></div> },
  { key: "together", icon: Users,
    title: { ar: "ركّز مع أصدقائك", en: "Focus together" },
    text: { ar: "مجموعات دراسة وغرف تركيز مباشرة، أصدقاء، ولوحات متصدرين تحفّزك على الاستمرار.", en: "Study groups, live focus rooms, friends and leaderboards that keep you going." },
    visual: () => <div className="ws-people">{["◉", "◆", "▲", "✦", "●", "■"].map((g, i) => <span key={i} className={i < 4 ? "focusing" : ""} style={{ ["--i" as string]: i }}>{g}</span>)}
      <div className="ws-board">{[1, 2, 3].map(r => <p key={r}><Trophy size={14}/><b>#{r}</b><i style={{ width: `${100 - r * 22}%` }}/></p>)}</div></div> },
  { key: "rewards", icon: Award,
    title: { ar: "إنجازات ومكافآت", en: "Achievements & rewards" },
    text: { ar: "افتح إنجازات ومهام يومية وأجراماً أندر كلما ارتفع مستواك.", en: "Unlock achievements, daily quests and rarer galaxy bodies as you level up." },
    visual: () => <div className="ws-kinds">{(["star", "planet", "comet", "nebula", "binary", "blackhole"] as const).map((k, i) => <span key={k} style={{ ["--i" as string]: i }}><KindIcon kind={k} size={64}/></span>)}</div> },
  { key: "share", icon: Share2,
    title: { ar: "شارك إنجازك", en: "Share your day" },
    text: { ar: "حوّل يومك إلى صورة أنيقة جاهزة للنشر على X أو في القصص.", en: "Turn your day into a sharp image, ready for X or your stories." },
    visual: lang => <div className="ws-card" dir="ltr"><small>{lang === "ar" ? "تركيزي اليوم" : "MY FOCUS TODAY"}</small><b>2h 15m</b><div className="ws-bars mini">{bars.map((v, i) => <i key={i} style={{ height: `${Math.max(4, v / 1.2)}%` }} className={i === bars.length - 1 ? "on" : ""}/>)}</div><em>hama-alpha-two.vercel.app</em></div> },
  { key: "premium", icon: Crown,
    title: { ar: "هَمّة المميزة", en: "Hama Premium" },
    text: { ar: "أجرام حصرية، تحليلات عميقة لأفضل ساعاتك، تصاميم مشاركة إضافية، وبلا إعلانات.", en: "Exclusive galaxy bodies, deep insights into your best hours, extra share designs, and no ads." },
    visual: () => <div className="ws-kinds premium">{(["supernova", "quasar", "wormhole", "dyson", "spiral", "eye"] as const).map((k, i) => <span key={k} style={{ ["--i" as string]: i }}><KindIcon kind={k} size={80}/></span>)}</div> },
];

const INTERVAL = 4000;

export function WelcomeSlides({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const drag = useRef<number | null>(null);
  const n = SLIDES.length;
  const go = useCallback((i: number) => setIndex(((i % n) + n) % n), [n]);

  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (paused || reduce) return;
    const id = setTimeout(() => go(index + 1), INTERVAL);
    return () => clearTimeout(id);
  }, [index, paused, go]);

  const next = () => go(index + (ar ? -1 : 1)), prev = () => go(index + (ar ? 1 : -1));
  const onDown = (e: ReactPointerEvent) => { drag.current = e.clientX; };
  const onUp = (e: ReactPointerEvent) => {
    if (drag.current === null) return;
    const dx = e.clientX - drag.current; drag.current = null;
    if (Math.abs(dx) > 40) { if (dx < 0) next(); else prev(); }
  };

  return <section className="welcome-slides" aria-roledescription="carousel" aria-label={ar ? "مزايا هَمّة" : "What Hama offers"}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
    onPointerDown={onDown} onPointerUp={onUp}>
    <div className="ws-track" dir="ltr" style={{ transform: `translateX(${-index * 100}%)` }}>
      {SLIDES.map((s, i) => <article key={s.key} className={`ws-slide ws-${s.key} ${i === index ? "on" : ""}`} aria-roledescription="slide" aria-label={`${i + 1} / ${n}`} aria-hidden={i !== index} dir={ar ? "rtl" : "ltr"}>
        <div className="ws-visual">{s.visual(lang)}</div>
        <div className="ws-caption"><p><s.icon size={15}/>{i + 1} / {n}</p><h2>{s.title[lang]}</h2><span>{s.text[lang]}</span></div>
      </article>)}
    </div>
    <div className="ws-controls">
      <button onClick={prev} aria-label={ar ? "السابق" : "Previous"}>{ar ? <ChevronRight size={18}/> : <ChevronLeft size={18}/>}</button>
      <div className="ws-dots" role="tablist">{SLIDES.map((s, i) => <button key={s.key} role="tab" aria-selected={i === index} aria-label={s.title[lang]} className={i === index ? "on" : ""} onClick={() => go(i)}>
        {i === index && !paused && <i key={index} style={{ animationDuration: `${INTERVAL}ms` }}/>}</button>)}</div>
      <button onClick={next} aria-label={ar ? "التالي" : "Next"}>{ar ? <ChevronLeft size={18}/> : <ChevronRight size={18}/>}</button>
    </div>
  </section>;
}
