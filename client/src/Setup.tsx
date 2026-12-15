// First-run set-up wizard (/setup), like installing a CMS: the server has already created its
// database tables; the owner only chooses options and types a few details, then presses install.
import { useEffect, useState } from 'react';
import { TOKEN_KEY } from './adminToken';
import { countLabel } from '../../src/shared/countLabel';
import { BrandBox } from './Brand';

interface Status {
  ok: boolean;
  installed: boolean;
  checks: { database: boolean; tables: boolean; rooms: boolean; assets: boolean };
  version: string;
  origin: string;
  siteUrl: string;
}

const STEPS = ['الفحص', 'المدير', 'الموقع', 'طريقة اللعب', 'البريد', 'التثبيت'];
const MIN_PW = 10;

export function SetupWizard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState(0);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [requireAccount, setRequireAccount] = useState(false);
  const [freeGames, setFreeGames] = useState(3);
  const [mailKey, setMailKey] = useState('');
  const [mailFrom, setMailFrom] = useState('الصندوق <no-reply@albox.fun>');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    document.title = 'تثبيت الصندوق';
    fetch('/api/setup/status')
      .then((r) => r.json())
      .then((s: Status) => {
        if (!s.ok) throw new Error();
        setStatus(s);
        setSiteUrl(s.siteUrl || (s.origin.startsWith('https://') ? s.origin : ''));
      })
      .catch(() => setLoadError('تعذّر الاتصال بالخادم. تأكد أن النشر اكتمل ثم حدّث الصفحة.'));
  }, []);

  const mailNeeded = requireAccount;
  const mailOk = !!mailKey.trim() && /@/.test(mailFrom);
  const pwError = pw && Array.from(pw).length < MIN_PW ? `${countLabel(MIN_PW, 'حرف')} على الأقل` : pw2 && pw !== pw2 ? 'كلمتا المرور غير متطابقتين' : '';

  const canNext = [
    !!status && status.checks.database && status.checks.tables,
    Array.from(pw).length >= MIN_PW && pw === pw2,
    !siteUrl || /^https:\/\/[^\s]+$/.test(siteUrl),
    true,
    true,
    true,
  ][step];

  const next = () => {
    setError('');
    // The email step only matters when sign-up is on.
    if (step === 3 && !mailNeeded) return setStep(5);
    setStep(step + 1);
  };
  const back = () => {
    setError('');
    if (step === 5 && !mailNeeded) return setStep(3);
    setStep(step - 1);
  };

  const install = async () => {
    setBusy(true);
    setError('');
    const useMail = mailNeeded && mailOk;
    try {
      const res = await fetch('/api/setup/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: pw,
          siteUrl,
          contactEmail,
          // Without working email, sign-up would lock everyone out: stay open until it is connected.
          requireAccount: requireAccount && useMail,
          freeGames,
          mailProvider: useMail ? 'resend' : 'none',
          mailApiKey: useMail ? mailKey.trim() : '',
          mailFrom: useMail ? mailFrom : '',
        }),
      }).then((r) => r.json());
      if (!res.ok) return setError(res.error ?? 'تعذّر التثبيت');
      try { sessionStorage.setItem(TOKEN_KEY, res.token); } catch { /* ignore */ }
      setDone(true);
    } catch {
      setError('تعذّر الاتصال بالخادم، حاول مرة أخرى');
    } finally {
      setBusy(false);
    }
  };

  if (loadError) return <Shell><p className="error-text" role="alert">{loadError}</p></Shell>;
  if (!status) return <Shell><p className="muted">جارٍ فحص الخادم…</p></Shell>;
  if (status.installed && !done) {
    return (
      <Shell>
        <h2>✅ اللعبة مثبّتة مسبقاً</h2>
        <p>كل الإعدادات تُدار من لوحة التحكم.</p>
        <a className="btn primary" href="/admin">افتح لوحة التحكم</a>
      </Shell>
    );
  }

  if (done) {
    const skippedMail = requireAccount && !mailOk;
    return (
      <Shell>
        <h2 data-testid="setup-done">🎉 تم التثبيت</h2>
        <p>اللعبة تعمل الآن{requireAccount && !skippedMail ? ' بالتسجيل' : ' مفتوحة مجاناً للجميع'}.</p>
        {skippedMail && <p className="hint warn-text">لم تُدخل بيانات البريد، فبقيت اللعبة مفتوحة للجميع. فعّل التسجيل لاحقاً من لوحة التحكم بعد ربط البريد.</p>}
        <div className="setup-links">
          <a className="btn primary" href="/admin">⚙️ لوحة التحكم</a>
          <a className="btn" href="/">🎮 العب الآن</a>
          <a className="btn ghost" href="/tv">📺 اعرض على التلفزيون</a>
        </div>
        <h3>الخطوات التالية (اختيارية)</h3>
        <ul className="setup-next">
          {!status.origin.includes('albox.fun') && <li>اربط النطاق albox.fun: في Cloudflare افتح Workers ← thebox ← Settings ← Domains &amp; Routes ← Add ← Custom domain.</li>}
          <li>بوابة الدفع والأسعار: من لوحة التحكم ← بوابة الدفع.</li>
          <li>عدّل الأسئلة والأشياء المخفية والمؤقتات من لوحة التحكم، بدون أي نشر.</li>
        </ul>
      </Shell>
    );
  }

  return (
    <Shell>
      <ol className="setup-steps" aria-label="خطوات التثبيت">
        {STEPS.map((label, i) => (
          <li key={label} className={i === step ? 'on' : i < step ? 'done' : ''}>{label}</li>
        ))}
      </ol>

      {step === 0 && (
        <section className="stack">
          <h2>أهلاً 👋 لنثبّت اللعبة</h2>
          <p>الخادم جهّز كل شيء تلقائياً، وستختار فقط بعض الخيارات. يستغرق التثبيت دقيقتين.</p>
          <ul className="setup-checks">
            <Check ok={status.checks.database} label="الاتصال بقاعدة البيانات" />
            <Check ok={status.checks.tables} label="إنشاء جداول قاعدة البيانات" />
            <Check ok={status.checks.rooms} label="خدمة الغرف المباشرة (Durable Objects)" />
            <Check ok={status.checks.assets} label={`ملفات اللعبة (النسخة ${status.version})`} soft />
          </ul>
          {!(status.checks.database && status.checks.tables) && <p className="error-text">قاعدة البيانات غير جاهزة. حدّث الصفحة بعد دقيقة، وإن استمر الخطأ أعد النشر.</p>}
        </section>
      )}

      {step === 1 && (
        <section className="stack">
          <h2>كلمة مرور لوحة التحكم</h2>
          <p className="hint">بها تدخل إلى /admin لإدارة اللعبة. احفظها في مكان آمن.</p>
          <label className="setting"><span className="setting-text"><strong>كلمة المرور</strong><small>{countLabel(MIN_PW, 'حرف')} على الأقل</small></span>
            <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="كلمة المرور" autoFocus />
          </label>
          <label className="setting"><span className="setting-text"><strong>تأكيدها</strong><small>اكتبها مرة أخرى</small></span>
            <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label="تأكيد كلمة المرور" />
          </label>
          {pwError && <p className="error-text">{pwError}</p>}
        </section>
      )}

      {step === 2 && (
        <section className="stack">
          <h2>معلومات الموقع</h2>
          <label className="setting"><span className="setting-text"><strong>رابط اللعبة</strong><small>يُستخدم في روابط الدعوة والدفع. يمكنك تغييره لاحقاً إلى https://albox.fun بعد ربط النطاق.</small></span>
            <input dir="ltr" type="url" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value.trim())} placeholder="https://albox.fun" aria-label="رابط اللعبة" />
          </label>
          <label className="setting"><span className="setting-text"><strong>بريد التواصل (اختياري)</strong><small>لا يظهر في الموقع: تصل إليه رسائل صفحة «راسلنا»</small></span>
            <input dir="ltr" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value.trim())} placeholder="support@albox.fun" aria-label="بريد التواصل" />
          </label>
        </section>
      )}

      {step === 3 && (
        <section className="stack">
          <h2>كيف يبدأ اللاعبون؟</h2>
          <button type="button" className={`choice ${!requireAccount ? 'on' : ''}`} onClick={() => setRequireAccount(false)} aria-pressed={!requireAccount}>
            <strong>🟢 مفتوحة مجاناً للجميع <span className="badge">موصى به للإطلاق</span></strong>
            <small>أي شخص ينشئ غرفة بدون تسجيل. أسرع طريقة لانتشار اللعبة، وتستطيع تفعيل التسجيل لاحقاً بضغطة من لوحة التحكم.</small>
          </button>
          <button type="button" className={`choice ${requireAccount ? 'on' : ''}`} onClick={() => setRequireAccount(true)} aria-pressed={requireAccount}>
            <strong>🔒 بالتسجيل بالبريد</strong>
            <small>منشئ الغرفة يسجّل ببريده، وله ألعاب مجانية ثم اشتراك. المدعوون يلعبون بدون حساب. يحتاج ربط بريد.</small>
          </button>
          {requireAccount && (
            <label className="setting"><span className="setting-text"><strong>عدد الألعاب المجانية</strong><small>قبل طلب الاشتراك</small></span>
              <input type="number" inputMode="numeric" min={0} max={1000} value={freeGames} onChange={(e) => setFreeGames(Math.max(0, Number(e.target.value) || 0))} aria-label="عدد الألعاب المجانية" />
            </label>
          )}
        </section>
      )}

      {step === 4 && (
        <section className="stack">
          <h2>بريد رموز الدخول</h2>
          <p className="hint">
            ننصح بخدمة Resend (فيها خطة مجانية): أنشئ حساباً، وثّق نطاقك من Domains، ثم انسخ مفتاحاً من API Keys. يمكنك التخطي الآن، وستبقى اللعبة مفتوحة للجميع حتى تربط البريد.
          </p>
          <label className="setting"><span className="setting-text"><strong>مفتاح Resend</strong><small>يبدأ بـ re_ ويُحفظ على الخادم فقط</small></span>
            <input dir="ltr" type="password" autoComplete="off" value={mailKey} onChange={(e) => setMailKey(e.target.value)} placeholder="re_…" aria-label="مفتاح Resend" />
          </label>
          <label className="setting"><span className="setting-text"><strong>عنوان المرسل</strong><small>من نطاق موثّق في Resend</small></span>
            <input dir="ltr" value={mailFrom} onChange={(e) => setMailFrom(e.target.value)} aria-label="عنوان المرسل" />
          </label>
        </section>
      )}

      {step === 5 && (
        <section className="stack">
          <h2>جاهز للتثبيت</h2>
          <ul className="setup-summary">
            <li>🔑 كلمة مرور لوحة التحكم: محددة</li>
            <li>🌐 رابط اللعبة: <span dir="ltr">{siteUrl || '—'}</span></li>
            <li>✉️ بريد التواصل: <span dir="ltr">{contactEmail || '—'}</span></li>
            <li>🎮 طريقة اللعب: {requireAccount && mailOk ? `بالتسجيل (${countLabel(freeGames, 'لعبة')} مجانية)` : 'مفتوحة مجاناً للجميع'}</li>
            {requireAccount && !mailOk && <li className="warn-text">⚠️ لا يوجد بريد، فستبقى اللعبة مفتوحة حتى تربطه.</li>}
          </ul>
          <button className="btn primary big" onClick={install} disabled={busy} data-testid="install">{busy ? 'جارٍ التثبيت…' : '🚀 ثبّت اللعبة'}</button>
        </section>
      )}

      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="setup-nav">
        {step > 0 && <button className="btn ghost" onClick={back} disabled={busy}>رجوع</button>}
        {step < 5 && <button className="btn primary" onClick={next} disabled={!canNext}>{step === 4 && !mailOk ? 'تخطَّ' : 'التالي'}</button>}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="setup" dir="rtl">
      <header className="setup-head">
        <BrandBox className="setup-logo" size={56} priority />
        <h1>تثبيت الصندوق</h1>
      </header>
      <div className="panel">{children}</div>
    </main>
  );
}

function Check({ ok, label, soft }: { ok: boolean; label: string; soft?: boolean }) {
  return <li className={ok ? 'ok' : soft ? 'soft' : 'bad'}>{ok ? '✅' : soft ? '⚪' : '❌'} {label}</li>;
}
