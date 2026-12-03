"use client";

import { useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Crown, Download, Share2, X } from "lucide-react";
import { Language } from "@/lib/i18n";
import { DEMO_GALAXY, fetchGalaxy, GalaxyScene } from "@/components/galaxy";
import { GalaxyBody } from "@/lib/galaxy";

// A 1200×675 PNG (X / Twitter's 16:9 in-feed size) of today's focus stats
// next to the user's own galaxy. Drawn on a canvas in the browser.

export const CARD_W = 1200, CARD_H = 675;
export const SITE = "hama-alpha-two.vercel.app";

export interface ShareStats {
  seconds: number; sessions: number; xp: number; streak: number; level: number;
  week: { name: string; v: number }[]; name: string | null;
}

const fontVar = (name: string, fallback: string) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || getComputedStyle(document.body).getPropertyValue(name).trim();
  return v ? `${v}, ${fallback}` : fallback;
};

/** The galaxy as a standalone SVG image (no CSS animation, crop-to-fill). */
async function galaxyImage(bodies: GalaxyBody[], w = CARD_W, h = CARD_H): Promise<HTMLImageElement> {
  const html = renderToStaticMarkup(<GalaxyScene bodies={bodies} lang="en" interactive={false}/>);
  const svg = (html.match(/<svg[\s\S]*<\/svg>/) || [""])[0]
    .replace("<svg", `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"`);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export type CardDesign = "galaxy" | "minimal" | "story";
export const PREMIUM_DESIGNS: CardDesign[] = ["minimal", "story"];

export async function renderShareCard(stats: ShareStats, bodies: GalaxyBody[], lang: Language, design: CardDesign = "galaxy"): Promise<Blob> {
  if (design === "minimal") return renderMinimal(stats, lang);
  if (design === "story") return renderStory(stats, bodies, lang);
  const ar = lang === "ar";
  await document.fonts?.ready;
  const body = fontVar("--font-body", "system-ui, sans-serif"), display = ar ? body : fontVar("--font-display", body), logo = fontVar("--font-logo", body);
  const c = document.createElement("canvas");
  c.width = CARD_W; c.height = CARD_H;
  const g = c.getContext("2d")!;
  // Text sits on the reading-start side; the galaxy fills the other.
  const X = (x: number) => (ar ? CARD_W - x : x);
  g.direction = ar ? "rtl" : "ltr";
  g.textAlign = "start";

  // Backdrop + galaxy.
  const bg = g.createLinearGradient(0, 0, CARD_W, CARD_H);
  bg.addColorStop(0, "#060818"); bg.addColorStop(1, "#120d30");
  g.fillStyle = bg; g.fillRect(0, 0, CARD_W, CARD_H);
  try {
    const img = await galaxyImage(bodies.length ? bodies : DEMO_GALAXY);
    const w = 900, h = CARD_H;
    g.drawImage(img, ar ? -150 : CARD_W - w + 150, 0, w, h);
  } catch { /* the card still works without the galaxy */ }
  const fade = g.createLinearGradient(X(0), 0, X(820), 0);
  fade.addColorStop(0, "rgba(6,8,24,1)"); fade.addColorStop(.55, "rgba(6,8,24,.9)"); fade.addColorStop(1, "rgba(6,8,24,0)");
  g.fillStyle = fade; g.fillRect(0, 0, CARD_W, CARD_H);

  // Brand.
  g.fillStyle = "#f3c36b"; g.font = `700 44px ${logo}`;
  g.fillText("هـ", X(64), 104);
  g.fillStyle = "#eef1fb"; g.font = `600 24px ${body}`;
  g.fillText("Hama | هَمّة", X(116), 96);

  // Headline.
  const mins = Math.floor(stats.seconds / 60), hh = Math.floor(mins / 60), mm = mins % 60;
  const nf = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  g.fillStyle = "#a5b4fc"; g.font = `600 22px ${body}`;
  g.fillText(ar ? "تركيزي اليوم" : "MY FOCUS TODAY", X(64), 180);
  g.fillStyle = "#ffffff"; g.font = `700 112px ${display}`;
  g.fillText(ar ? `${nf(hh)}س ${nf(mm)}د` : `${hh}h ${mm}m`, X(60), 296);

  // Tiles.
  const tiles = [
    { v: nf(stats.sessions), l: ar ? "جلسات" : "sessions", c: "#7dd3fc" },
    { v: `+${nf(stats.xp)}`, l: "XP", c: "#c4b5fd" },
    { v: nf(stats.streak), l: ar ? "أيام متتالية" : "day streak", c: "#fdba74" },
    { v: nf(stats.level), l: ar ? "المستوى" : "level", c: "#f3c36b" },
  ];
  tiles.forEach((t, i) => {
    const x = 64 + i * 150, y = 336;
    g.fillStyle = "rgba(255,255,255,.06)"; g.strokeStyle = "rgba(255,255,255,.12)"; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(ar ? CARD_W - x - 134 : x, y, 134, 96, 18); g.fill(); g.stroke();
    g.fillStyle = t.c; g.font = `700 38px ${display}`; g.fillText(t.v, X(x + 18), y + 52);
    g.fillStyle = "#aab3d4"; g.font = `500 17px ${body}`; g.fillText(t.l, X(x + 18), y + 80);
  });

  // Last 7 days.
  g.fillStyle = "#cfd5ee"; g.font = `600 18px ${body}`;
  g.fillText(ar ? "آخر 7 أيام" : "Last 7 days", X(64), 486);
  const max = Math.max(30, ...stats.week.map(d => d.v));
  const days = ar ? [...stats.week].reverse() : stats.week;
  days.forEach((d, i) => {
    const x0 = ar ? CARD_W - 64 - 590 : 64;
    const x = x0 + i * 85, bh = Math.max(4, (d.v / max) * 86), y = 600 - bh;
    const last = ar ? i === 0 : i === days.length - 1;
    const grad = g.createLinearGradient(0, y, 0, 600);
    grad.addColorStop(0, last ? "#ffe7a8" : "rgba(165,180,252,.9)"); grad.addColorStop(1, last ? "#7aa2ff" : "rgba(122,162,255,.35)");
    g.fillStyle = grad; g.beginPath(); g.roundRect(x, y, 52, bh, 8); g.fill();
    g.fillStyle = "#8b93b5"; g.font = `500 14px ${body}`; g.textAlign = "center";
    g.fillText(d.name, x + 26, 624);
    g.textAlign = "start";
  });

  // Footer.
  g.fillStyle = "#8b93b5"; g.font = `500 18px ${body}`;
  g.fillText(`${stats.name ? (ar ? `${stats.name} · ` : `${stats.name} · `) : ""}${SITE}`, X(64), 656);

  return await new Promise<Blob>((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error("toBlob failed"))), "image/png"));
}

/** Preview + download / share dialog. */
export function ShareCardDialog({ lang, stats, onClose, premium = false }: { lang: Language; stats: ShareStats; onClose: () => void; premium?: boolean }) {
  const [design, setDesign] = useState<CardDesign>("galaxy");
  const ar = lang === "ar";
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  // The focus page re-renders every second; only redraw when the numbers change.
  const key = JSON.stringify(stats);
  useEffect(() => {
    const data = JSON.parse(key) as ShareStats;
    let active = true, made: string | null = null;
    (async () => {
      let bodies: GalaxyBody[] = [];
      try { bodies = (await fetchGalaxy())?.bodies || []; } catch {}
      const b = await renderShareCard(data, bodies, lang, design);
      if (!active) return;
      made = URL.createObjectURL(b); setBlob(b); setUrl(made);
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (made) URL.revokeObjectURL(made); };
  }, [key, lang, design]);

  const text = ar ? `ركّزت اليوم ${Math.floor(stats.seconds / 60)} دقيقة على هَمّة ✦` : `Focused ${Math.floor(stats.seconds / 60)} minutes today on Hama ✦`;
  const fileName = `hama-focus-${design}.png`;
  const file = blob ? new File([blob], fileName, { type: "image/png" }) : null;
  const canShareFile = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });
  const download = () => { if (!url) return; const a = document.createElement("a"); a.href = url; a.download = fileName; a.click(); };
  const share = async () => { if (file) try { await navigator.share({ files: [file], text: `${text} https://${SITE}` }); } catch {} };
  const postX = () => {
    download();
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(`${text} https://${SITE}`)}`, "_blank", "noopener");
  };

  return <div className="fw-stats-veil share-veil" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="share-dialog" role="dialog" aria-modal="true" aria-label={ar ? "مشاركة إحصاءاتك" : "Share your stats"}>
      <button className="fw-icon fw-stats-close" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"}><X size={18}/></button>
      <h3>{ar ? "شارك يومك" : "Share your day"}</h3>
      <div className="share-designs" role="radiogroup" aria-label={ar ? "التصميم" : "Design"}>{(["galaxy", "minimal", "story"] as CardDesign[]).map(d => {
        const locked = PREMIUM_DESIGNS.includes(d) && !premium;
        return <button key={d} role="radio" aria-checked={design === d} className={design === d ? "on" : ""} disabled={locked} onClick={() => { setUrl(null); setDesign(d); }}
          title={locked ? (ar ? "للمشتركين المميزين" : "Premium only") : undefined}>
          {d === "galaxy" ? (ar ? "المجرة" : "Galaxy") : d === "minimal" ? (ar ? "بسيط" : "Minimal") : (ar ? "قصة 9:16" : "Story 9:16")}{PREMIUM_DESIGNS.includes(d) && <Crown size={11}/>}</button>; })}</div>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: URL */}
      <div className={`share-preview ${design === "story" ? "story" : ""}`}>{url ? <img src={url} alt={ar ? "بطاقة إحصاءات التركيز" : "Focus stats card"}/> : failed ? <p>{ar ? "تعذّر إنشاء الصورة." : "Couldn't create the image."}</p> : <div className="share-loading"/>}</div>
      <div className="share-actions">
        <button className="share-x" disabled={!url} onClick={postX}><XLogo/>{ar ? "انشر على X" : "Post on X"}</button>
        <button className="share-sec" disabled={!url} onClick={download}><Download size={16}/>{ar ? "حفظ الصورة" : "Save image"}</button>
        {canShareFile && <button className="share-sec" onClick={() => void share()}><Share2 size={16}/>{ar ? "مشاركة" : "Share"}</button>}
      </div>
      <p className="share-hint">{ar ? "«انشر على X» يحفظ الصورة ويفتح منشوراً جاهزاً — أرفق الصورة المحفوظة." : "“Post on X” saves the image and opens a ready post — attach the saved image."}</p>
    </section>
  </div>;
}

const XLogo = () => <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.9 2H22l-7.6 8.7L23 22h-6.8l-5.3-6.9L4.8 22H1.7l8.1-9.3L1 2h7l4.8 6.3L18.9 2Zm-1.2 18h1.9L7 3.9H5L17.7 20Z"/></svg>;

// ---------------------------------------------------------------- extra designs (premium)

const fmtTime = (secs: number, ar: boolean) => { const m = Math.floor(secs / 60), h = Math.floor(m / 60), nf = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  return ar ? `${nf(h)}س ${nf(m % 60)}د` : `${h}h ${m % 60}m`; };
const toPng = (c: HTMLCanvasElement) => new Promise<Blob>((ok, fail) => c.toBlob(b => (b ? ok(b) : fail(new Error("toBlob failed"))), "image/png"));

function drawBars(g: CanvasRenderingContext2D, week: ShareStats["week"], x0: number, baseY: number, w: number, maxH: number, ar: boolean, font: string, labels = true) {
  const days = ar ? [...week].reverse() : week, step = w / days.length, bw = step * .58;
  const max = Math.max(30, ...days.map(d => d.v));
  days.forEach((d, i) => {
    const last = ar ? i === 0 : i === days.length - 1, h = Math.max(4, (d.v / max) * maxH), x = x0 + i * step + (step - bw) / 2;
    g.fillStyle = last ? "#f3c36b" : "rgba(238,241,251,.28)"; g.beginPath(); g.roundRect(x, baseY - h, bw, h, 6); g.fill();
    if (labels) { g.fillStyle = "rgba(238,241,251,.55)"; g.font = font; g.textAlign = "center"; g.fillText(d.name, x + bw / 2, baseY + 26); g.textAlign = "start"; }
  });
}

async function renderMinimal(stats: ShareStats, lang: Language): Promise<Blob> {
  const ar = lang === "ar";
  await document.fonts?.ready;
  const body = fontVar("--font-body", "system-ui, sans-serif"), display = ar ? body : fontVar("--font-display", body), logo = fontVar("--font-logo", body);
  const c = document.createElement("canvas"); c.width = CARD_W; c.height = CARD_H;
  const g = c.getContext("2d")!; g.direction = ar ? "rtl" : "ltr";
  const bg = g.createLinearGradient(0, 0, 0, CARD_H); bg.addColorStop(0, "#14121f"); bg.addColorStop(1, "#0b0a12");
  g.fillStyle = bg; g.fillRect(0, 0, CARD_W, CARD_H);
  g.strokeStyle = "rgba(243,195,107,.35)"; g.lineWidth = 2; g.beginPath(); g.roundRect(28, 28, CARD_W - 56, CARD_H - 56, 28); g.stroke();
  g.textAlign = "center";
  g.fillStyle = "#f3c36b"; g.font = `700 40px ${logo}`; g.fillText("هـ", CARD_W / 2, 110);
  g.fillStyle = "rgba(238,241,251,.6)"; g.font = `600 20px ${body}`; g.fillText(ar ? "ركّزتُ اليوم" : "TODAY I FOCUSED FOR", CARD_W / 2, 170);
  g.fillStyle = "#fff"; g.font = `700 150px ${display}`; g.fillText(fmtTime(stats.seconds, ar), CARD_W / 2, 320);
  const nf = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  const line = ar ? `${nf(stats.sessions)} جلسات  ·  ${nf(stats.streak)} يوماً متتالياً  ·  المستوى ${nf(stats.level)}` : `${stats.sessions} sessions  ·  ${stats.streak}-day streak  ·  level ${stats.level}`;
  g.fillStyle = "rgba(238,241,251,.75)"; g.font = `500 24px ${body}`; g.fillText(line, CARD_W / 2, 378);
  drawBars(g, stats.week, CARD_W / 2 - 230, 540, 460, 90, ar, `500 14px ${body}`);
  g.fillStyle = "rgba(238,241,251,.45)"; g.font = `500 17px ${body}`; g.fillText(`${stats.name ? `${stats.name} · ` : ""}${SITE}`, CARD_W / 2, 620);
  return toPng(c);
}

const STORY_W = 1080, STORY_H = 1920;
async function renderStory(stats: ShareStats, bodies: GalaxyBody[], lang: Language): Promise<Blob> {
  const ar = lang === "ar";
  await document.fonts?.ready;
  const body = fontVar("--font-body", "system-ui, sans-serif"), display = ar ? body : fontVar("--font-display", body), logo = fontVar("--font-logo", body);
  const c = document.createElement("canvas"); c.width = STORY_W; c.height = STORY_H;
  const g = c.getContext("2d")!; g.direction = ar ? "rtl" : "ltr"; g.textAlign = "center";
  g.fillStyle = "#05060f"; g.fillRect(0, 0, STORY_W, STORY_H);
  try { const img = await galaxyImage(bodies.length ? bodies : DEMO_GALAXY, 1600, 1100); g.drawImage(img, -260, 120, 1600, 1100); } catch {}
  const fade = g.createLinearGradient(0, 760, 0, 1240); fade.addColorStop(0, "rgba(5,6,15,0)"); fade.addColorStop(1, "rgba(5,6,15,1)");
  g.fillStyle = fade; g.fillRect(0, 760, STORY_W, 480); g.fillStyle = "#05060f"; g.fillRect(0, 1240, STORY_W, STORY_H - 1240);
  g.fillStyle = "#f3c36b"; g.font = `700 56px ${logo}`; g.fillText("هـ", STORY_W / 2, 130);
  g.fillStyle = "#c4b5fd"; g.font = `600 34px ${body}`; g.fillText(ar ? "تركيزي اليوم" : "MY FOCUS TODAY", STORY_W / 2, 1150);
  g.fillStyle = "#fff"; g.font = `700 190px ${display}`; g.fillText(fmtTime(stats.seconds, ar), STORY_W / 2, 1340);
  const nf = (v: number) => v.toLocaleString(ar ? "ar-EG" : "en-US");
  const tiles = [{ v: nf(stats.sessions), l: ar ? "جلسات" : "sessions" }, { v: nf(stats.streak), l: ar ? "أيام متتالية" : "day streak" }, { v: nf(stats.level), l: ar ? "المستوى" : "level" }];
  tiles.forEach((t, i) => { const x = 120 + i * 290;
    g.fillStyle = "rgba(255,255,255,.06)"; g.beginPath(); g.roundRect(x, 1420, 260, 170, 28); g.fill();
    g.fillStyle = "#f3c36b"; g.font = `700 64px ${display}`; g.fillText(t.v, x + 130, 1505);
    g.fillStyle = "rgba(238,241,251,.65)"; g.font = `500 28px ${body}`; g.fillText(t.l, x + 130, 1555); });
  drawBars(g, stats.week, 160, 1760, 760, 110, ar, `500 22px ${body}`, false);
  g.fillStyle = "rgba(238,241,251,.5)"; g.font = `500 28px ${body}`; g.fillText(`${stats.name ? `${stats.name} · ` : ""}${SITE}`, STORY_W / 2, 1850);
  return toPng(c);
}
