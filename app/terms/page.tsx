import Link from "next/link";
import type { Metadata } from "next";
import { Bilingual, contactLine, PublicPage } from "@/components/public-page";

export const metadata: Metadata = { title: "Terms of Service | شروط الاستخدام — Hama", description: "The rules for using Hama." };

export default function TermsPage() {
  return <PublicPage>
    <article className="legal">
      <h1>Terms of Service · شروط الاستخدام</h1>
      <p className="legal-date">Last updated · آخر تحديث: 2026-12-01</p>
      <Bilingual
        en={<>
          <h2>Using Hama</h2><p>Hama is provided free of charge, as is. By creating an account you agree to use it lawfully and respectfully.</p>
          <h2>Your account</h2><p>Keep your sign-in details secure. You are responsible for activity on your account. Usernames that impersonate others or are offensive may be changed.</p>
          <h2>Community rules</h2><p>Do not harass other users, post illegal or hateful content in groups, or attempt to manipulate XP, leaderboards or other users&apos; data. We may remove content or suspend accounts that break these rules.</p>
          <h2>Your content</h2><p>You own the content you add (tasks, messages, profile picture). You give us permission to store and display it only to provide the app.</p>
          <h2>Availability</h2><p>We work to keep Hama available but cannot guarantee uninterrupted service, and features may change.</p>
          <h2>Privacy</h2><p>See our <Link href="/privacy">Privacy Policy</Link>.</p>
          <h2>Contact</h2><p>{contactLine("en")}</p>
        </>}
        ar={<>
          <h2>استخدام هَمّة</h2><p>يُقدَّم هَمّة مجاناً وكما هو. بإنشاء حساب فإنك توافق على استخدامه بشكل قانوني ومحترم.</p>
          <h2>حسابك</h2><p>حافظ على أمان بيانات الدخول، فأنت مسؤول عن النشاط في حسابك. قد تُغيَّر أسماء المستخدمين المسيئة أو التي تنتحل شخصية الآخرين.</p>
          <h2>قواعد المجتمع</h2><p>لا تضايق المستخدمين الآخرين، ولا تنشر محتوى مخالفاً للقانون أو يحضّ على الكراهية في المجموعات، ولا تحاول التلاعب بنقاط الخبرة أو لوحات المتصدرين أو بيانات الآخرين. قد نحذف المحتوى أو نوقف الحسابات المخالفة.</p>
          <h2>محتواك</h2><p>المحتوى الذي تضيفه (المهام والرسائل وصورة الملف) ملك لك، وتمنحنا الإذن بحفظه وعرضه فقط لتقديم خدمات التطبيق.</p>
          <h2>توفّر الخدمة</h2><p>نسعى لإبقاء هَمّة متاحاً لكن لا نضمن خدمة دون انقطاع، وقد تتغير الميزات.</p>
          <h2>الخصوصية</h2><p>راجع <Link href="/privacy">سياسة الخصوصية</Link>.</p>
          <h2>التواصل</h2><p>{contactLine("ar")}</p>
        </>}
      />
    </article>
  </PublicPage>;
}
