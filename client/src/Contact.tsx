// «راسلنا» page (/contact): a form that reaches the owner without showing their address. The Worker
// keeps each message for the admin panel («✉️ الرسائل») and forwards it by email when mail is set up.
import { useEffect, useState, type FormEvent } from 'react';
import { CONTACT_LIMITS, CONTACT_TOPICS, type ContactTopic } from '../../src/shared/contact';
import { SiteFooter } from './Landing';
import { call } from './socket';

/** The topic a link asked for (e.g. /contact?topic=delete from the privacy page). */
function topicFromLink(): ContactTopic {
  try {
    const want = new URLSearchParams(location.search).get('topic');
    return CONTACT_TOPICS.find(([id]) => id === want)?.[0] ?? 'idea';
  } catch {
    return 'idea';
  }
}

export function ContactPage() {
  const [topic, setTopic] = useState<ContactTopic>('idea');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // left empty by people; robots fill it in
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    document.title = 'راسلنا · الصندوق';
    setTopic(topicFromLink());
  }, []);

  const length = [...message.trim()].length;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (length < CONTACT_LIMITS.messageMin) return setError('اكتب رسالتك (10 أحرف على الأقل)');
    setBusy(true);
    const res = await call('contact:send', { topic, name, email, message, website });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSent(true);
  };

  return (
    <main className="privacy-page contact-page" dir="rtl">
      <a className="link" href="/">→ العودة للعبة</a>
      <h1>راسلنا</h1>
      <p>
        عندك اقتراح لسؤال أو قسم جديد، أو واجهتك مشكلة، أو سؤال عن الاشتراك؟ اكتب لنا هنا وتصلنا رسالتك مباشرة.
        نقرأ كل الرسائل، ونرد على من يكتب بريده.
      </p>

      {sent ? (
        <div className="contact-sent" role="status">
          <p><strong>✅ وصلتنا رسالتك، شكراً لك.</strong></p>
          <p>{email ? 'سنرد على بريدك في أقرب وقت.' : 'لم تكتب بريداً، فلن نستطيع الرد عليك، لكننا سنقرأ رسالتك.'}</p>
          <button type="button" className="btn" onClick={() => { setSent(false); setMessage(''); }}>رسالة أخرى</button>
        </div>
      ) : (
        <form className="contact-form" onSubmit={send} noValidate>
          <label className="field">
            <span>الموضوع</span>
            <select value={topic} onChange={(e) => setTopic(e.target.value as ContactTopic)} name="topic">
              {CONTACT_TOPICS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>اسمك <small className="muted">(اختياري)</small></span>
            <input name="name" value={name} maxLength={CONTACT_LIMITS.name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </label>
          <label className="field">
            <span>بريدك للرد <small className="muted">(اختياري)</small></span>
            <input name="email" type="email" dir="ltr" value={email} maxLength={CONTACT_LIMITS.email} onChange={(e) => setEmail(e.target.value.trim())} autoComplete="email" placeholder="name@example.com" />
          </label>
          <label className="field">
            <span>رسالتك</span>
            <textarea name="message" rows={6} value={message} maxLength={CONTACT_LIMITS.messageMax} onChange={(e) => setMessage(e.target.value)} required />
            <small className="muted"><span dir="ltr" data-testid="contact-count">{length} / {CONTACT_LIMITS.messageMax}</span></small>
          </label>
          {/* Hidden from people (and screen readers); a robot filling every field gives itself away. */}
          <div className="contact-trap" aria-hidden="true">
            <label>اترك هذا الحقل فارغاً <input name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'جارٍ الإرسال…' : 'أرسل الرسالة'}</button>
          <p className="muted small">
            لا نستخدم بريدك إلا للرد على رسالتك، ولا ننشره ولا نشاركه مع أحد. لطلب حذف حسابك وبياناتك اختر «حذف حسابي وبياناتي» واكتب بريد الحساب.
          </p>
        </form>
      )}
      <SiteFooter />
    </main>
  );
}
