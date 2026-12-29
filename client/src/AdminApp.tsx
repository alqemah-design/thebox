// Admin panel «📱 التطبيق»: what the phone app in the stores needs from the server, set here instead of in
// Cloudflare: the store reviewers' account, Apple's Team ID and the Android fingerprint (invite links).
// A value left empty here falls back to the server variable of the same use, if there is one.
import { useState } from 'react';
import { api, type Settings } from './Admin';

type AppVars = { reviewLogin: boolean; appleTeamId: boolean; androidCert: boolean };

const REVIEW_EMAIL = 'review@albox.fun';
const randomCode = () => String(Math.floor(100000 + Math.random() * 900000));

function Status({ panel, server }: { panel: boolean; server?: boolean }) {
  if (panel) return <p className="app-key-status ok" data-testid="key-status">✅ يعمل (من هذه الصفحة)</p>;
  if (server) return <p className="app-key-status ok" data-testid="key-status">✅ يعمل (من متغير في Cloudflare). ما تحفظه هنا يحل محله</p>;
  return <p className="app-key-status" data-testid="key-status">⚪ غير مضبوط بعد</p>;
}

export function AppTab({ settings, appVars, onSaved }: { settings: Settings; appVars?: AppVars; onSaved: () => void }) {
  const [msg, setMsg] = useState('');
  const [email, setEmail] = useState(settings.reviewEmail || REVIEW_EMAIL);
  const [code, setCode] = useState(settings.reviewCode || '');
  const [team, setTeam] = useState(settings.appleTeamId || '');
  const [prints, setPrints] = useState((settings.androidCertSha256 || '').split(',').filter(Boolean).join('\n'));
  const site = location.origin;
  const reviewerOn = !!(settings.reviewEmail && settings.reviewCode);

  const save = async (patch: Partial<Settings>, done: string) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setMsg(res.ok ? `✅ ${done}` : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };

  return (
    <section className="admin-section app-tab">
      <p className="hint">
        ما يحتاجه تطبيق الجوال في المتاجر من الموقع. كل خانة تعمل فور الحفظ، دون Cloudflare ودون تحديث الموقع.
      </p>

      <h2>🧪 حساب المراجعين (Apple و Google)</h2>
      <p className="hint">
        مراجع المتجر يحتاج حساباً يدخل به ليُنشئ غرفة. هذا البريد وحده يدخل بالرمز الثابت أدناه دون أن تصله رسالة، وكل
        الحسابات الأخرى تبقى برمز يصل لبريدها. انسخ البريد والرمز إلى Play Console (محتوى التطبيق ← الوصول إلى التطبيق) وإلى
        App Store Connect (App Review Information). <b>احذفه بعد قبول التطبيق في المتجرين.</b>
      </p>
      <Status panel={reviewerOn} server={appVars?.reviewLogin} />
      <div className="price-row">
        <label className="price-input"><span>البريد</span>
          <input dir="ltr" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value.trim())} data-testid="review-email" />
        </label>
        <label className="price-input"><span>الرمز (٦ أرقام)</span>
          <input dir="ltr" inputMode="numeric" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="______" data-testid="review-code" />
        </label>
      </div>
      <div className="row-actions">
        <button className="btn" onClick={() => setCode(randomCode())} data-testid="review-random">🎲 رمز عشوائي</button>
        <button className="btn primary" disabled={!email || code.length !== 6} onClick={() => save({ reviewEmail: email, reviewCode: code }, 'حُفظ حساب المراجعين')} data-testid="review-save">حفظ</button>
        {reviewerOn && <button className="btn danger" onClick={() => { setCode(''); save({ reviewEmail: '', reviewCode: '' }, 'حُذف حساب المراجعين'); }} data-testid="review-delete">حذف</button>}
      </div>

      <h2>🍎 رقم فريق Apple (روابط الدعوة في الآيفون)</h2>
      <p className="hint">
        به تفتح روابط الدعوة تطبيقَ الآيفون بدل المتصفح. تجده في <b dir="ltr">developer.apple.com/account</b> ← Membership details ←{' '}
        <b dir="ltr">Team ID</b> (١٠ أحرف وأرقام إنجليزية). بعد الحفظ احذف التطبيق من الآيفون وثبّته من جديد.
      </p>
      <Status panel={!!settings.appleTeamId} server={appVars?.appleTeamId} />
      <div className="price-row">
        <label className="price-input"><span>Team ID</span>
          <input dir="ltr" value={team} maxLength={10} onChange={(e) => setTeam(e.target.value.trim().toUpperCase())} placeholder="AB12CD34EF" data-testid="apple-team" />
        </label>
      </div>
      <div className="row-actions">
        <button className="btn primary" disabled={team.length !== 10} onClick={() => save({ appleTeamId: team }, 'حُفظ رقم فريق Apple')} data-testid="apple-save">حفظ</button>
        {settings.appleTeamId && <button className="btn danger" onClick={() => { setTeam(''); save({ appleTeamId: '' }, 'حُذف رقم فريق Apple'); }}>حذف</button>}
        <a className="btn" href={`${site}/.well-known/apple-app-site-association`} target="_blank" rel="noreferrer">تحقّق ↗</a>
      </div>

      <h2>🤖 بصمة تطبيق الأندرويد (روابط الدعوة في الأندرويد)</h2>
      <p className="hint">
        بها تفتح روابط الدعوة تطبيقَ الأندرويد. تجدها في Play Console ← لعبة الصندوق ← <b>«محمي من خلال Google Play»</b> ←
        «الحماية في متجر Play» (افتح السهم) ← <b>«توقيع التطبيق من Google Play»</b> ← تحت «مفتاح كلاسيكي» انسخ{' '}
        <b dir="ltr">SHA-256</b> بزر النسخ (لا SHA-1، ولا مفتاح التحميل). ويمكن إضافة SHA-256 الذي تحت «مفتاح تشفير ما بعد الحوسبة
        الكمية» في سطر ثانٍ.
      </p>
      <Status panel={!!settings.androidCertSha256} server={appVars?.androidCert} />
      <label className="price-input"><span>SHA-256</span>
        <textarea dir="ltr" rows={3} value={prints} onChange={(e) => setPrints(e.target.value)} placeholder="AB:CD:EF:…" data-testid="android-prints" />
      </label>
      <div className="row-actions">
        <button className="btn primary" disabled={!prints.trim()} onClick={() => save({ androidCertSha256: prints }, 'حُفظت بصمة الأندرويد')} data-testid="android-save">حفظ</button>
        {settings.androidCertSha256 && <button className="btn danger" onClick={() => { setPrints(''); save({ androidCertSha256: '' }, 'حُذفت بصمة الأندرويد'); }}>حذف</button>}
        <a className="btn" href={`${site}/.well-known/assetlinks.json`} target="_blank" rel="noreferrer">تحقّق ↗</a>
      </div>

      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
