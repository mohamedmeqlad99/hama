"use client";

import { useEffect, useState } from "react";
import { Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { Language } from "@/lib/i18n";

// "Install app": uses the browser's install prompt where available (Android /
// desktop Chrome, Edge), and shows a short how-to elsewhere (iPhone Safari,
// browsers without a prompt). Hidden when already running as an installed app.

/** The signed Android app (Trusted Web Activity). Replaced in place on each release. */
export const APK_URL = "/hama.apk";

interface InstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

const standalone = () => typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export function InstallApp({ lang, className = "" }: { lang: Language; className?: string }) {
  const ar = lang === "ar";
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop" | null>(null);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    // State comes from the browser, so it's read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(ios ? "ios" : /Android/.test(ua) ? "android" : "desktop");
    setInstalled(standalone());
    navigator.serviceWorker?.register("/sw.js").catch(() => undefined);
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  if (installed || !platform || (platform === "desktop" && !prompt)) return null;
  const install = async () => {
    if (!prompt) { setHelp(true); return; }
    await prompt.prompt();
    const choice = await prompt.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") setInstalled(true);
    setPrompt(null);
  };

  return <>
    <button className={`install-app ${className}`} onClick={() => void install()}>
      <Smartphone size={17}/>{ar ? "ثبّت التطبيق مجاناً" : "Install the app — free"}<Download size={15}/>
    </button>
    {platform === "android" && <a className={`apk-link ${className}`} href={APK_URL} download>
      <Download size={14}/>{ar ? "أو حمّل تطبيق أندرويد (APK)" : "or download the Android app (APK)"}</a>}
    {help && <div className="install-veil" onMouseDown={e => { if (e.target === e.currentTarget) setHelp(false); }}>
      <div className="install-help" role="dialog" aria-modal="true" aria-label={ar ? "تثبيت التطبيق" : "Install the app"}>
        <button className="install-close" onClick={() => setHelp(false)} aria-label={ar ? "إغلاق" : "Close"}><X size={16}/></button>
        <h3>{ar ? "ثبّت هَمّة على هاتفك" : "Install Hama on your phone"}</h3>
        {platform === "ios" ? <ol>
          <li><Share size={16}/>{ar ? "اضغط زر المشاركة في Safari (أسفل الشاشة)." : "Tap the Share button in Safari (bottom of the screen)."}</li>
          <li><PlusSquare size={16}/>{ar ? "اختر «إضافة إلى الشاشة الرئيسية»." : "Choose “Add to Home Screen”."}</li>
          <li><Smartphone size={16}/>{ar ? "اضغط «إضافة» — ستجد هَمّة بين تطبيقاتك." : "Tap “Add” — Hama is now on your home screen."}</li>
        </ol> : <ol>
          <li><span className="install-dots">⋮</span>{ar ? "افتح قائمة المتصفح (⋮ أعلى الشاشة)." : "Open the browser menu (⋮ at the top)."}</li>
          <li><Download size={16}/>{ar ? "اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»." : "Choose “Install app” or “Add to Home screen”."}</li>
          <li><Smartphone size={16}/>{ar ? "أكّد — ستجد هَمّة بين تطبيقاتك." : "Confirm — Hama is now with your apps."}</li>
        </ol>}
        <p>{ar ? "مجاني، بلا متجر تطبيقات، ويتحدّث تلقائياً." : "Free, no app store, and it updates automatically."}</p>
      </div>
    </div>}
  </>;
}
