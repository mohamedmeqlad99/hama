import Link from "next/link";
// Server-rendered public pages (about, privacy, terms). They must work
// without JavaScript or sign-in so visitors and Google's reviewers can read them.
import type { ReactNode } from "react";

export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://hama-alpha-two.vercel.app";

export function PublicPage({ children }: { children: ReactNode }) {
  return <div className="public-page">
    <header className="public-nav">
      <Link href="/about" className="public-brand"><span className="brand-mark">هـ</span><b>Hama | هَمّة</b></Link>
      <nav><Link href="/about">About · عن هَمّة</Link><Link href="/privacy">Privacy · الخصوصية</Link><Link href="/terms">Terms · الشروط</Link><Link className="public-cta" href="/">Open app · افتح التطبيق</Link></nav>
    </header>
    <main>{children}</main>
    <footer className="public-footer">
      <p>© 2026 Hama | هَمّة</p>
      <p><Link href="/privacy">Privacy Policy</Link> · <Link href="/terms">Terms of Service</Link>{CONTACT_EMAIL && <> · <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></>}</p>
    </footer>
  </div>;
}

/** Two-column section: Arabic (RTL) and English (LTR) side by side. */
export function Bilingual({ ar, en }: { ar: ReactNode; en: ReactNode }) {
  return <section className="bilingual"><div lang="ar" dir="rtl">{ar}</div><div lang="en" dir="ltr">{en}</div></section>;
}

export const contactLine = (lang: "ar" | "en") => CONTACT_EMAIL
  ? <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
  : (lang === "ar" ? "من خلال صفحة الإعدادات داخل التطبيق" : "through the Settings page in the app");
