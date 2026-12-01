import Link from "next/link";
import type { Metadata } from "next";
import { Bilingual, PublicPage } from "@/components/public-page";

export const metadata: Metadata = {
  title: "About Hama | عن هَمّة",
  description: "Hama is a bilingual (Arabic/English) focus and productivity app: focus timer, tasks, quests, achievements and study groups.",
};

export default function AboutPage() {
  return <PublicPage>
    <section className="public-hero">
      <blockquote lang="ar" dir="rtl" className="public-slogan">صاحب <span>الهمة</span> لا يقف حتى يتم المهمة</blockquote>
      <h1>Hama | هَمّة</h1>
      <p lang="en">A bilingual focus and productivity app where your real focus time builds your progress.</p>
      <p lang="ar" dir="rtl">تطبيق للتركيز والإنتاجية بالعربية والإنجليزية، تبني فيه همّتك تقدّمك الحقيقي.</p>
      <Link className="public-cta big" href="/">Start focusing · ابدأ التركيز</Link>
    </section>
    <Bilingual
      ar={<><h2>ماذا يقدّم هَمّة؟</h2><ul>
        <li><b>وضع تركيز غامر:</b> مؤقت تركيز بتصميم ليلي هادئ وأصوات محيطة اختيارية.</li>
        <li><b>المهام:</b> خطّط ليومك واربط جلسات التركيز بمهامك.</li>
        <li><b>التقدّم:</b> نقاط خبرة ومستويات وإنجازات ومهام يومية وتحديات أسبوعية، تُحسب من جلسات حقيقية فقط.</li>
        <li><b>المجتمع:</b> أصدقاء ومجموعات دراسة ولوحات متصدرين، مع التحكم الكامل في خصوصيتك.</li>
      </ul><h2>كيف يعمل؟</h2><p>أنشئ حساباً بالبريد الإلكتروني أو بحساب Google أو X، ثم ابدأ جلسة تركيز. يُستخدم تسجيل الدخول فقط لإنشاء حسابك وحفظ تقدّمك.</p></>}
      en={<><h2>What Hama does</h2><ul>
        <li><b>Immersive Focus Mode:</b> a calm night-sky focus timer with optional ambient sound.</li>
        <li><b>Tasks:</b> plan your day and link focus sessions to your tasks.</li>
        <li><b>Progress:</b> XP, levels, achievements, daily quests and weekly challenges, earned only from real, completed sessions.</li>
        <li><b>Community:</b> friends, study groups and leaderboards, with full control over your privacy.</li>
      </ul><h2>How it works</h2><p>Create an account with email, Google or X, then start a focus session. Sign-in is used only to create your account and save your progress.</p></>}
    />
  </PublicPage>;
}
