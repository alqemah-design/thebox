// Privacy & terms page (/privacy). Describes exactly what the game stores; payment gateways and
// app stores ask for a page like this. The contact email is set in the admin panel.
import { useEffect, useState } from 'react';
import { call } from './socket';

export function PrivacyPage() {
  const [contact, setContact] = useState('');
  useEffect(() => {
    document.title = 'الخصوصية والشروط · الصندوق';
    call<{ config?: { contactEmail?: string } }>('app:config', {}).then((res) => {
      if (res.ok) setContact(res.config?.contactEmail ?? '');
    });
  }, []);

  return (
    <main className="privacy-page" dir="rtl">
      <a className="link" href="/">→ العودة للعبة</a>
      <h1>الخصوصية وشروط الاستخدام</h1>

      <h2>ما الذي نحفظه</h2>
      <ul>
        <li><strong>اللعب بدون حساب:</strong> الاسم والأيقونة التي تختارها يبقيان داخل الروم فقط، والروم يُحذف تلقائياً بعد ٣ ساعات بلا نشاط.</li>
        <li><strong>الحساب بالبريد (إن وُجد):</strong> نحفظ بريدك، وعدد الجولات التي بدأتها، وتاريخ انتهاء اشتراكك. رمز الدخول يُحفظ مشفّراً وينتهي بعد ١٠ دقائق.</li>
        <li><strong>الدفع:</strong> يتم في صفحة بوابة الدفع نفسها. لا نرى رقم بطاقتك ولا نحفظه، ونحفظ فقط رقم الطلب والمبلغ وحالته.</li>
        <li><strong>الأسئلة المكتوبة:</strong> نحفظ نص السؤال الذي يكتبه اللاعب بدون اسمه، ومنها الأسئلة التي لم تفهمها اللعبة، لنحسّن فهمها للأسئلة.</li>
        <li><strong>إحصائيات عامة:</strong> نعدّ الزيارات والرومات وعدد اللاعبين في كل روم ومدة اللعب، كأرقام فقط بدون أسماء. لا ملفات تعريف ارتباط (كوكيز): يتذكر متصفحك فقط آخر يوم عُدّت فيه زيارته.</li>
        <li><strong>على جهازك:</strong> يحفظ المتصفح اسمك وإعداداتك وإحصائياتك حتى لا تعيد إدخالها.</li>
      </ul>

      <h2>ما الذي لا نفعله</h2>
      <ul>
        <li>لا إعلانات، ولا ملفات تتبّع، ولا بيع أو مشاركة لبياناتك مع أي جهة.</li>
        <li>لا نرسل لبريدك إلا رمز الدخول.</li>
      </ul>

      <h2>جهات تساعدنا في التشغيل</h2>
      <ul>
        <li>الاستضافة على Cloudflare، وخط الكتابة من Google Fonts، وبوابة الدفع عند الاشتراك، ومزوّد إرسال البريد لرموز الدخول.</li>
      </ul>

      <h2>شروط الاستخدام</h2>
      <ul>
        <li>اللعبة للترفيه العائلي. يُمنع استخدام أسماء أو كتابات مسيئة، ويحق لنا إغلاق أي روم مخالف.</li>
        <li>الاشتراك يفتح المزايا المذكورة عند الدفع لمدته المحددة، ولا يتجدد تلقائياً.</li>
        <li>للاستفسار عن الاشتراك أو طلب استرجاع المبلغ أو حذف حسابك وبياناتك، تواصل معنا.</li>
      </ul>

      <h2>التواصل</h2>
      {contact ? (
        <p>
          البريد: <a href={`mailto:${contact}`} dir="ltr">{contact}</a>
        </p>
      ) : (
        <p className="muted">سيُضاف بريد التواصل قريباً.</p>
      )}
    </main>
  );
}
