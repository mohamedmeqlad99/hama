"use client";

import { useEffect, useState } from "react";
import { Bot, Download, PlusSquare, Share, ShieldCheck, Smartphone, X } from "lucide-react";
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
  const [apkGuide, setApkGuide] = useState(false);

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

  if (installed || !platform) return null;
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
    {platform !== "ios" && <button className={`apk-button ${className}`} onClick={() => setApkGuide(true)}>
      <Bot size={17}/>{ar ? "حمّل تطبيق أندرويد" : "Download the Android app"}<span className="apk-size">APK · 1.3 MB</span></button>}
    {apkGuide && <div className="install-veil" onMouseDown={e => { if (e.target === e.currentTarget) setApkGuide(false); }}>
      <div className="install-help apk-guide" role="dialog" aria-modal="true" aria-label={ar ? "تثبيت تطبيق أندرويد" : "Install the Android app"}>
        <button className="install-close" onClick={() => setApkGuide(false)} aria-label={ar ? "إغلاق" : "Close"}><X size={16}/></button>
        <h3>{ar ? "تثبيت هَمّة على أندرويد" : "Installing Hama on Android"}</h3>
        {platform === "desktop" && <p className="apk-desktop-note"><Smartphone size={15}/>{ar ? "هذا التطبيق لهواتف أندرويد. افتح هذا الرابط من هاتفك:" : "This app is for Android phones. Open this link on your phone:"}<b dir="ltr">hamma.site/hama.apk</b></p>}
        <ol className="apk-steps">
          <li><b>1</b><div><strong>{ar ? "حمّل الملف" : "Download the file"}</strong><small>{ar ? "اضغط زر «تحميل» بالأسفل. سيُحفظ ملف hama.apk." : "Tap “Download” below. The file hama.apk will be saved."}</small></div></li>
          <li><b>2</b><div><strong>{ar ? "افتح الملف" : "Open the file"}</strong><small>{ar ? "من إشعار اكتمال التحميل، أو من تطبيق «الملفات» ← «التنزيلات»." : "From the download-complete notification, or Files → Downloads."}</small></div></li>
          <li><b>3</b><div><strong>{ar ? "اسمح بالتثبيت" : "Allow installing"}</strong><small>{ar ? "إذا ظهرت رسالة «لأسباب أمنية…»، اضغط «الإعدادات» وفعّل «السماح من هذا المصدر»، ثم ارجع. هذا طبيعي لأي تطبيق خارج متجر Play." : "If you see “For your security…”, tap Settings, turn on “Allow from this source”, then go back. This is normal for apps outside the Play Store."}</small></div></li>
          <li><b>4</b><div><strong>{ar ? "ثبّت وافتح" : "Install and open"}</strong><small>{ar ? "اضغط «تثبيت» ثم «فتح». ستجد هَمّة بين تطبيقاتك." : "Tap Install, then Open. Hama is now with your apps."}</small></div></li>
        </ol>
        <p className="apk-note"><ShieldCheck size={14}/>{ar ? "التطبيق موقّع ورسمي من hamma.site، ويتحدّث تلقائياً مع الموقع." : "Official, signed app from hamma.site — it updates automatically with the website."}</p>
        <a className="btn-glow apk-download" href={APK_URL} download onClick={() => setTimeout(() => setApkGuide(false), 1500)}><Download size={16}/>{ar ? "تحميل التطبيق" : "Download"}</a>
      </div>
    </div>}
    {help && <div className="install-veil" onMouseDown={e => { if (e.target === e.currentTarget) setHelp(false); }}>
      <div className="install-help" role="dialog" aria-modal="true" aria-label={ar ? "تثبيت التطبيق" : "Install the app"}>
        <button className="install-close" onClick={() => setHelp(false)} aria-label={ar ? "إغلاق" : "Close"}><X size={16}/></button>
        <h3>{platform === "desktop" ? (ar ? "ثبّت هَمّة على جهازك" : "Install Hama on your computer") : (ar ? "ثبّت هَمّة على هاتفك" : "Install Hama on your phone")}</h3>
        {platform === "desktop" ? <ol>
          <li><Download size={16}/>{ar ? "Chrome أو Edge: اضغط أيقونة التثبيت في شريط العنوان (يمين الرابط)، أو القائمة ⋮ ← «حفظ ومشاركة» ← «تثبيت الصفحة كتطبيق»." : "Chrome or Edge: click the install icon in the address bar (right of the URL), or menu ⋮ → “Cast, save and share” → “Install page as app”."}</li>
          <li><Share size={16}/>{ar ? "Safari على ماك: القائمة «ملف» ← «إضافة إلى Dock»." : "Safari on Mac: File menu → “Add to Dock”."}</li>
          <li><Smartphone size={16}/>{ar ? "Firefox لا يدعم التثبيت — افتح hamma.site في Chrome أو Edge، أو ثبّته على هاتفك." : "Firefox can't install apps — open hamma.site in Chrome or Edge, or install it on your phone."}</li>
        </ol> : platform === "ios" ? <ol>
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
