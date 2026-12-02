import type { Metadata } from "next";
import { Bilingual, contactLine, PublicPage } from "@/components/public-page";

export const metadata: Metadata = { title: "Privacy Policy | سياسة الخصوصية — Hama", description: "What data Hama collects, how it is used, and your choices." };

const UPDATED = "2026-12-01";

export default function PrivacyPage() {
  return <PublicPage>
    <article className="legal">
      <h1>Privacy Policy · سياسة الخصوصية</h1>
      <p className="legal-date">Last updated · آخر تحديث: {UPDATED}</p>
      <Bilingual
        en={<>
          <h2>1. Who we are</h2><p>Hama (“we”) is a focus and productivity web app available at this website. This policy explains what we collect when you use Hama and how we use it.</p>
          <h2>2. Information we collect</h2><ul>
            <li><b>Account information:</b> your email address and a password (stored only as a secure hash by our authentication provider), or, if you sign in with Google or X, the basic profile those services share with us: your name, email address and account identifier. We do not receive your Google or X password and we do not access your contacts, posts, files or any other data.</li>
            <li><b>Profile information you provide:</b> username, display name, bio, an optional profile picture you upload, and your privacy settings.</li>
            <li><b>Activity you create in the app:</b> focus sessions (start time and duration), tasks, study-group memberships and messages, friend requests and friendships, XP, levels, achievements, quests and rewards.</li>
            <li><b>Technical information:</b> your time zone (to calculate daily streaks), the time you were last active (shown to friends only if you allow it), and preferences stored in your browser such as language and theme.</li>
            <li><b>Visit counts:</b> to count daily visitors, your browser stores a random identifier (not linked to any personal data) and reports at most one visit per day. If you are signed in, the visit is linked to your account so we can count active users.</li>
          </ul>
          <h2>3. How we use it</h2><ul>
            <li>To create and secure your account and keep you signed in.</li>
            <li>To provide the app: saving your sessions, tasks and progress, and calculating XP, streaks, achievements and leaderboards.</li>
            <li>To show the social features you choose to use (profiles, friends, groups, leaderboards) according to your privacy settings.</li>
          </ul>
          <p>We do <b>not</b> sell your data, show advertising, or use your data to train AI models.</p>
          <h2>4. What others can see</h2><p>Your username, display name and picture can appear to other users in search, groups, friends and leaderboards. Statistics, achievements, activity and online status are shown only as allowed by your privacy settings (public profile, leaderboard visibility, and individual show/hide options). Group messages are visible only to members of that group.</p>
          <h2>5. Service providers</h2><p>We use Supabase (database, authentication and file storage) and Vercel (website hosting) to run Hama. They process data on our behalf only to provide these services. Google and X are used only if you choose to sign in with them.</p>
          <h2>6. Retention and deletion</h2><p>We keep your data while your account exists. You can edit or delete your profile picture, tasks and friendships at any time in the app. To delete your account and all associated data, contact us at {contactLine("en")}; we will delete it within 30 days.</p>
          <h2>7. Security</h2><p>Data is transmitted over HTTPS and access is restricted with database-level security rules so that users can only read and change what they are permitted to.</p>
          <h2>8. Children</h2><p>Hama is not directed to children under 13, and we do not knowingly collect their data.</p>
          <h2>9. Changes and contact</h2><p>We will update this page if this policy changes. Questions or requests: {contactLine("en")}.</p>
        </>}
        ar={<>
          <h2>1. من نحن</h2><p>هَمّة تطبيق ويب للتركيز والإنتاجية متاح عبر هذا الموقع. توضّح هذه السياسة البيانات التي نجمعها عند استخدامك له وكيف نستخدمها.</p>
          <h2>2. البيانات التي نجمعها</h2><ul>
            <li><b>بيانات الحساب:</b> بريدك الإلكتروني وكلمة مرور (تُحفظ مشفّرة فقط لدى مزوّد المصادقة)، أو عند الدخول بحساب Google أو X: المعلومات الأساسية التي يشاركها معنا (الاسم والبريد الإلكتروني ومعرّف الحساب). لا نحصل على كلمة مرورك ولا نصل إلى جهات اتصالك أو منشوراتك أو ملفاتك أو أي بيانات أخرى.</li>
            <li><b>بيانات الملف الشخصي التي تضيفها:</b> اسم المستخدم والاسم الظاهر والنبذة وصورة اختيارية ترفعها وإعدادات الخصوصية.</li>
            <li><b>نشاطك داخل التطبيق:</b> جلسات التركيز (وقت البدء والمدة) والمهام وعضوية المجموعات ورسائلها وطلبات الصداقة والصداقات ونقاط الخبرة والمستويات والإنجازات والمهام اليومية والمكافآت.</li>
            <li><b>بيانات تقنية:</b> منطقتك الزمنية (لحساب السلسلة اليومية) ووقت آخر نشاط (يظهر للأصدقاء فقط إذا سمحت بذلك) وتفضيلات محفوظة في متصفحك مثل اللغة والمظهر.</li>
            <li><b>عدد الزيارات:</b> لحساب الزوار اليوميين يحفظ متصفحك معرّفاً عشوائياً (غير مرتبط بأي بيانات شخصية) ويسجّل زيارة واحدة يومياً على الأكثر. إذا كنت مسجّل الدخول تُربط الزيارة بحسابك لحساب المستخدمين النشطين.</li>
          </ul>
          <h2>3. كيف نستخدمها</h2><ul>
            <li>لإنشاء حسابك وحمايته وإبقائك مسجّلاً.</li>
            <li>لتقديم خدمات التطبيق: حفظ جلساتك ومهامك وتقدّمك، وحساب نقاط الخبرة والسلاسل والإنجازات ولوحات المتصدرين.</li>
            <li>لعرض الميزات الاجتماعية التي تختار استخدامها وفق إعدادات خصوصيتك.</li>
          </ul>
          <p><b>لا</b> نبيع بياناتك ولا نعرض إعلانات ولا نستخدم بياناتك لتدريب نماذج الذكاء الاصطناعي.</p>
          <h2>4. ما يراه الآخرون</h2><p>قد يظهر اسم المستخدم والاسم الظاهر والصورة للمستخدمين الآخرين في البحث والمجموعات والأصدقاء ولوحات المتصدرين. أما الإحصاءات والإنجازات والنشاط وحالة الاتصال فتظهر فقط بحسب إعدادات خصوصيتك. رسائل المجموعات لا يراها إلا أعضاؤها.</p>
          <h2>5. مزوّدو الخدمة</h2><p>نستخدم Supabase (قاعدة البيانات والمصادقة وتخزين الملفات) وVercel (استضافة الموقع) لتشغيل هَمّة، ويعالجون البيانات نيابةً عنا لتقديم هذه الخدمات فقط. ويُستخدم Google وX فقط إذا اخترت تسجيل الدخول بهما.</p>
          <h2>6. الاحتفاظ والحذف</h2><p>نحتفظ ببياناتك طالما حسابك موجود. يمكنك تعديل صورتك ومهامك وصداقاتك أو حذفها في أي وقت. لحذف حسابك وجميع بياناته تواصل معنا {contactLine("ar")}، وسنحذفها خلال 30 يوماً.</p>
          <h2>7. الأمان</h2><p>تُنقل البيانات عبر HTTPS، ويُقيَّد الوصول بقواعد أمان على مستوى قاعدة البيانات بحيث لا يقرأ المستخدم أو يعدّل إلا ما يُسمح له به.</p>
          <h2>8. الأطفال</h2><p>هَمّة غير موجّه للأطفال دون 13 عاماً، ولا نجمع بياناتهم عن قصد.</p>
          <h2>9. التغييرات والتواصل</h2><p>سنحدّث هذه الصفحة عند تغيير السياسة. للأسئلة أو الطلبات: {contactLine("ar")}.</p>
        </>}
      />
    </article>
  </PublicPage>;
}
