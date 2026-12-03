"use client";

import { useEffect, useState } from "react";
import { Ban, BarChart3, Check, Clock3, Copy, Crown, ImageIcon, Orbit, Send, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Language } from "@/lib/i18n";
import { BillingConfig, cancelPremiumRequest, getBillingConfig, myPremiumRequests, PayMethod, PremiumPlan, PremiumRequest, requestPremium } from "@/lib/billing-data";
import { PremiumBadge, SignInRequired } from "@/components/game-ui";

const METHOD_LABEL: Record<PayMethod, { ar: string; en: string }> = {
  instapay: { ar: "إنستاباي", en: "InstaPay" }, wallet: { ar: "محفظة (فودافون كاش وغيرها)", en: "Mobile wallet (Vodafone Cash…)" },
  bank: { ar: "تحويل بنكي", en: "Bank transfer" }, other: { ar: "أخرى", en: "Other" },
};
const STATUS_LABEL = { pending: { ar: "قيد المراجعة", en: "Under review" }, approved: { ar: "تمت الموافقة", en: "Approved" }, rejected: { ar: "مرفوض", en: "Rejected" } };

export function UpgradePage({ lang, userId, premium, premiumUntil }: { lang: Language; userId: string | null; premium: boolean; premiumUntil: string | null }) {
  const ar = lang === "ar";
  const [config, setConfig] = useState<BillingConfig | null>(null);
  const [requests, setRequests] = useState<PremiumRequest[] | null>(null);
  const [version, setVersion] = useState(0);
  const [plan, setPlan] = useState<PremiumPlan>("monthly");
  const [method, setMethod] = useState<PayMethod>("instapay");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    if (!supabase || !userId) return;
    let active = true;
    Promise.all([getBillingConfig(supabase), myPremiumRequests(supabase, userId)])
      .then(([c, r]) => { if (active) { setConfig(c); setRequests(r); } }).catch(() => { if (active) setMessage({ ok: false, text: ar ? "تعذّر تحميل البيانات." : "Couldn't load the page." }); });
    return () => { active = false; };
  }, [userId, version, ar]);

  if (!userId) return <div className="game-page"><SignInRequired lang={lang}/></div>;
  const priceOf = (p: PremiumPlan) => !config ? 0 : p === "monthly" ? config.monthly_price : p === "yearly" ? config.yearly_price : config.lifetime_price;
  const price = priceOf(plan);
  const plans: PremiumPlan[] = config && config.lifetime_price > 0 ? ["monthly", "yearly", "lifetime"] : ["monthly", "yearly"];
  const planName = (p: PremiumPlan) => p === "monthly" ? (ar ? "شهري" : "Monthly") : p === "yearly" ? (ar ? "سنوي" : "Yearly") : (ar ? "للأبد" : "Forever");
  const money = (v: number) => `${v.toLocaleString(ar ? "ar-EG" : "en-US")} ${config?.currency || "EGP"}`;
  const pending = requests?.find(r => r.status === "pending") || null;
  const methods = (["instapay", "wallet", "bank"] as const).filter(m => config && config[m].trim());
  const payTo = config && method !== "other" ? config[method] : "";
  const copy = async (text: string, key: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 1500); } catch {} };

  const submit = async () => {
    if (!supabase) return;
    const paid = amount.trim() ? Number(amount) : price;
    if (reference.trim().length < 3) { setMessage({ ok: false, text: ar ? "اكتب رقم العملية أو مرجع التحويل." : "Enter the transaction or transfer reference." }); return; }
    if (!Number.isFinite(paid) || paid <= 0) { setMessage({ ok: false, text: ar ? "اكتب المبلغ المدفوع." : "Enter the amount you paid." }); return; }
    setBusy(true); setMessage(null);
    try {
      await requestPremium(supabase, plan, method, paid, reference.trim(), note.trim());
      setReference(""); setNote(""); setAmount("");
      setMessage({ ok: true, text: ar ? "تم إرسال طلبك. سنراجعه ونفعّل اشتراكك قريباً." : "Request sent. We'll check it and activate your premium soon." });
      setVersion(v => v + 1);
    } catch (e) {
      const m = String((e as { message?: string })?.message || "");
      setMessage({ ok: false, text: m.includes("pending") ? (ar ? "لديك طلب قيد المراجعة بالفعل." : "You already have a request under review.") : m.includes("too many") ? (ar ? "طلبات كثيرة اليوم، حاول غداً." : "Too many requests today; try again tomorrow.") : (ar ? "تعذّر إرسال الطلب." : "Couldn't send the request.") });
    } finally { setBusy(false); }
  };
  const cancel = async (id: number) => { if (!supabase) return; try { await cancelPremiumRequest(supabase, id); setVersion(v => v + 1); } catch {} };

  return <div className="game-page upgrade-page">
    <header className="page-hero"><div><p><Crown size={13}/> {ar ? "هَمّة المميزة" : "Hama Premium"}</p><h1>{premium ? (ar ? "أنت عضو مميز" : "You're Premium") : (ar ? "ارتقِ إلى المميز" : "Upgrade to Premium")}{premium && <PremiumBadge lang={lang}/>}</h1></div></header>
    {premium && <p className="upgrade-status">{premiumUntil ? (ar ? `اشتراكك فعّال حتى ${new Date(premiumUntil).toLocaleDateString("ar", { day: "numeric", month: "long", year: "numeric" })}. يمكنك التجديد مبكراً وتُضاف المدة إلى المتبقي.` : `Active until ${new Date(premiumUntil).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" })}. Renew early and the time is added on top.`) : (ar ? "اشتراكك المميز دائم." : "Your premium has no end date.")}</p>}

    <section className="upgrade-perks">
      {[{ i: Orbit, t: ar ? "أجرام مميزة" : "Premium galaxy bodies", d: ar ? "6 أجرام حصرية: مستعر أعظم، كوازار، ثقب دودي، كرة دايسون، مجرة حلزونية، العين الكونية" : "6 exclusive bodies: supernova, quasar, wormhole, Dyson sphere, spiral galaxy, cosmic eye" },
        { i: BarChart3, t: ar ? "التحليلات" : "Insights", d: ar ? "تقارير، أفضل ساعاتك، وقتك على كل مهمة، CSV" : "Reports, best hours, time per task, CSV" },
        { i: ImageIcon, t: ar ? "تصاميم مشاركة" : "Share designs", d: ar ? "بسيط وقصة 9:16" : "Minimal and Story 9:16" },
        { i: Crown, t: ar ? "شارة مميزة" : "Premium badge", d: ar ? "بجانب اسمك في كل مكان" : "Next to your name everywhere" },
        { i: Ban, t: ar ? "بلا إعلانات" : "No ads", d: ar ? "تجربة تركيز نظيفة بلا أي إعلانات" : "A clean focus experience, ad-free" }].map(p =>
        <div key={p.t}><p.i size={18}/><b>{p.t}</b><small>{p.d}</small></div>)}
    </section>

    {!config ? <div className="profile-skeleton"/> : !methods.length
      ? <div className="game-empty"><Clock3 size={26}/><h3>{ar ? "الدفع غير متاح بعد" : "Payments aren't open yet"}</h3><p>{ar ? "سيُتاح الاشتراك المميز قريباً." : "Premium will be available soon."}</p></div>
      : <section className="glass-panel upgrade-form">
        <h3 className="panel-h">1 · {ar ? "اختر خطتك" : "Choose a plan"}</h3>
        <div className={`plan-pick n${plans.length}`}>{plans.map(p => <button key={p} className={`${plan === p ? "on" : ""} ${p === "lifetime" ? "forever" : ""}`} onClick={() => setPlan(p)}>
          <b>{planName(p)}</b><span>{money(priceOf(p))}</span><em>{p === "monthly" ? (ar ? "كل شهر" : "per month") : p === "yearly" ? (ar ? "كل سنة" : "per year") : (ar ? "دفعة واحدة، بلا تجديد" : "one payment, never renew")}</em>
          {p === "lifetime" && <small>{ar ? "للأبد" : "Forever"}</small>}
          {p === "yearly" && config.monthly_price * 12 > config.yearly_price && <small>{ar ? `وفّر ${Math.round((1 - config.yearly_price / (config.monthly_price * 12)) * 100)}٪` : `Save ${Math.round((1 - config.yearly_price / (config.monthly_price * 12)) * 100)}%`}</small>}</button>)}</div>

        <h3 className="panel-h">2 · {ar ? `حوّل ${money(price)}` : `Send ${money(price)}`}</h3>
        <div className="seg-tabs small method-pick">{[...methods, "other" as PayMethod].map(m => <button key={m} className={method === m ? "on" : ""} onClick={() => setMethod(m)}>{METHOD_LABEL[m][lang]}</button>)}</div>
        {payTo && <div className="pay-to"><div><small>{METHOD_LABEL[method][lang]}</small><b dir="ltr">{payTo}</b></div>
          <button className="btn-ghost" onClick={() => void copy(payTo, method)}>{copied === method ? <Check size={14}/> : <Copy size={14}/>}{copied === method ? (ar ? "نُسخ" : "Copied") : (ar ? "نسخ" : "Copy")}</button></div>}
        {config.instructions && <p className="muted small pay-instructions">{config.instructions}</p>}

        <h3 className="panel-h">3 · {ar ? "أرسل بيانات التحويل" : "Send us the transfer details"}</h3>
        {pending ? <p className="upgrade-status">{ar ? "لديك طلب قيد المراجعة. سنفعّل اشتراكك بعد التأكد من التحويل." : "You have a request under review. We'll activate premium once the transfer is confirmed."}</p>
          : <div className="pay-fields">
            <label>{ar ? "رقم العملية / مرجع التحويل" : "Transaction / transfer reference"}<input value={reference} maxLength={100} onChange={e => setReference(e.target.value)} dir="ltr" placeholder={ar ? "مثال: 123456789" : "e.g. 123456789"}/></label>
            <label>{ar ? "المبلغ المدفوع" : "Amount paid"}<input value={amount} inputMode="decimal" onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder={String(price)} dir="ltr"/></label>
            <label className="wide">{ar ? "ملاحظة (اختياري) — مثل الاسم أو الرقم الذي حوّلت منه" : "Note (optional) — e.g. the name or number you paid from"}<input value={note} maxLength={300} onChange={e => setNote(e.target.value)}/></label>
            <button className="btn-glow" disabled={busy} onClick={() => void submit()}><Send size={15}/>{ar ? "أرسل الطلب" : "Send request"}</button>
          </div>}
        {message && <p className={message.ok ? "form-ok" : "form-error"} role="status">{message.text}</p>}
      </section>}

    {!!requests?.length && <section className="glass-panel">
      <h3 className="panel-h">{ar ? "طلباتك" : "Your requests"}</h3>
      <ul className="my-requests">{requests.map(r => <li key={r.id} className={r.status}>
        <div><b>{planName(r.plan)} · {money(r.amount)}</b>
          <small>{METHOD_LABEL[r.method][lang]} · <bdi>{r.reference}</bdi> · {new Date(r.created_at).toLocaleDateString(ar ? "ar" : "en")}</small>
          {r.admin_note && <small className="req-note">{r.admin_note}</small>}</div>
        <span className={`chip req-${r.status}`}>{STATUS_LABEL[r.status][lang]}</span>
        {r.status === "pending" && <button className="btn-ghost subtle" onClick={() => void cancel(r.id)} aria-label={ar ? "إلغاء الطلب" : "Cancel request"}><X size={14}/></button>}
      </li>)}</ul>
    </section>}
  </div>;
}
