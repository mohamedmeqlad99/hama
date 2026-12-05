"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { currentSubscription, disablePush, enablePush, getNotifyPrefs, NotifyPrefs, pushSupported, setNotifyPrefs, showLocalNotification } from "@/lib/push";
import { sessionDoneMessage } from "@/lib/push-messages";

export function NotificationSettings({ lang }: { lang: Language }) {
  const ar = lang === "ar";
  const [supported, setSupported] = useState<boolean | null>(null);
  const [on, setOn] = useState(false);
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let active = true;
    const ok = pushSupported();
    // Browser capabilities are only known after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(ok);
    if (!ok || !supabase) return;
    void Promise.all([currentSubscription(), getNotifyPrefs(supabase)]).then(([sub, p]) => {
      if (active) { setOn(!!sub && Notification.permission === "granted"); setPrefs(p); }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (supported === null || !supabase) return null;
  const toggle = async () => {
    if (!supabase) return;
    setBusy(true); setMsg("");
    try {
      if (on) { await disablePush(supabase); setOn(false); }
      else { await enablePush(supabase); setOn(true); setPrefs(p => p && { ...p, devices: p.devices + 1 }); }
    } catch (e) {
      const m = String((e as Error)?.message || e);
      setMsg(m === "denied" ? (ar ? "الإشعارات محظورة في المتصفح. فعّلها من إعدادات الموقع (رمز القفل بجانب الرابط)." : "Notifications are blocked. Allow them in the site settings (lock icon next to the URL).")
        : m === "unsupported" ? (ar ? "هذا المتصفح لا يدعم الإشعارات. على آيفون: ثبّت التطبيق أولاً من «إضافة إلى الشاشة الرئيسية»." : "This browser doesn't support notifications. On iPhone, install the app first (Add to Home Screen).")
        : (ar ? "تعذّر تفعيل الإشعارات." : "Couldn't turn on notifications."));
    } finally { setBusy(false); }
  };
  const setPref = async (k: "reminders" | "sessions", v: boolean) => {
    if (!supabase || !prefs) return;
    const next = { ...prefs, [k]: v }; setPrefs(next);
    try { await setNotifyPrefs(supabase, { reminders: next.reminders, sessions: next.sessions }); } catch { setPrefs(prefs); }
  };

  return <section className="glass-panel setting-v2 notify-settings">
    <div><h3>{on ? <Bell size={17}/> : <BellOff size={17}/>}{ar ? "الإشعارات" : "Notifications"}</h3>
      <p>{ar ? "تذكير يومي قبل أن تخسر سلسلتك، وتنبيه عند انتهاء الجلسة." : "A daily reminder before you lose your streak, and an alert when a session ends."}</p></div>
    {!supported ? <p className="muted small">{ar ? "غير مدعومة في هذا المتصفح. على آيفون ثبّت التطبيق أولاً." : "Not supported in this browser. On iPhone, install the app first."}</p> : <>
      <button className={on ? "btn-ghost" : "btn-glow"} disabled={busy} onClick={() => void toggle()}>{on ? (ar ? "إيقاف على هذا الجهاز" : "Turn off on this device") : (ar ? "تفعيل الإشعارات" : "Turn on notifications")}</button>
      {on && prefs && <div className="notify-prefs">
        <label><input type="checkbox" checked={prefs.reminders} onChange={e => void setPref("reminders", e.target.checked)}/>{ar ? "تذكيرات يومية (السلسلة، والغياب)" : "Daily reminders (streak, time away)"}</label>
        <label><input type="checkbox" checked={prefs.sessions} onChange={e => void setPref("sessions", e.target.checked)}/>{ar ? "عند انتهاء جلسة التركيز" : "When a focus session ends"}</label>
        <button className="btn-ghost subtle" onClick={() => void showLocalNotification({ ...sessionDoneMessage(25, null, lang), tag: "hama-test" })}><Send size={14}/>{ar ? "إرسال إشعار تجريبي" : "Send a test notification"}</button>
      </div>}
      {msg && <p className="form-error">{msg}</p>}
    </>}
  </section>;
}
