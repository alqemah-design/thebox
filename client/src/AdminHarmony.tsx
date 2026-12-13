// Admin panel: «🤝 صناديق التناغم» (on or off, free or for subscribers, seconds per box, the categories).
import { useState } from 'react';
import { HARMONY_CATEGORIES, HARMONY_CATEGORY_MAX, HARMONY_POOL_MAX, HARMONY_POOL_MIN } from '../../src/shared/harmony';
import { api, Toggle, type Settings } from './Admin';
import { countLabel } from '../../src/shared/countLabel';

const SECONDS_MIN = 15;
const SECONDS_MAX = 45;

export function HarmonyTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [msg, setMsg] = useState('');
  const [seconds, setSeconds] = useState(String(settings.harmonySeconds ?? 30));
  const own = settings.harmonyCategories ?? null;
  const [text, setText] = useState((own ?? HARMONY_CATEGORIES).join('\n'));
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const unique = new Set(lines).size;
  const tooLong = lines.filter((l) => Array.from(l).length > HARMONY_CATEGORY_MAX);
  const save = async (patch: Partial<Settings>, done: string) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setMsg(res.ok ? `✅ ${done}` : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };
  const secs = Number(seconds);
  const secsOk = Number.isInteger(secs) && secs >= SECONDS_MIN && secs <= SECONDS_MAX;
  const listOk = unique >= HARMONY_POOL_MIN && unique <= HARMONY_POOL_MAX && !tooLong.length;

  return (
    <section className="admin-section harmony-tab">
      <h2>🤝 صناديق التناغم</h2>
      <p className="hint">
        نوع لعب جديد: في كل صندوق فئة (وجبة، لاعب كرة، مدينة…)، والكل يكتب أول ما يجي في باله. الصندوق يُغلق أول ما يرسل الجميع،
        أو بعد الوقت المحدد. بعدها تُفتح الصناديق واحداً واحداً، ومن كتب نفس الكلام ياخذ نقطة لكل واحد طابقه. المضيف يختار عدد
        الصناديق (5 أو 7 أو 10) ويغيّر الفئات أو يسحب غيرها عشوائياً، ويستطيع دمج إجابتين بنفس المعنى وقت الفتح. لا يلعب فيه الروبوت.
      </p>
      <Toggle
        label="صناديق التناغم في اللعبة"
        help="عند الإطفاء تختفي بطاقته من غرف الانتظار (الجولات الجارية تكمل كما هي)"
        checked={settings.harmonyEnabled !== false}
        onChange={(v) => save({ harmonyEnabled: v }, v ? 'صناديق التناغم متاحة' : 'أُطفئت صناديق التناغم')}
      />
      <Toggle
        label="للمشتركين فقط"
        help="يظهر مقفلاً 🔒 لغير المشتركين. لبيعه وحده بشراء واحد للأبد فعّل «🤝 صناديق التناغم» في تبويب «الخطط والأسعار» ← الحزم"
        checked={settings.harmonyPaidOnly === true}
        onChange={(v) => save({ harmonyPaidOnly: v }, v ? 'صارت صناديق التناغم للمشتركين' : 'صارت صناديق التناغم مجانية للجميع')}
      />

      <h3>⏱ وقت الصندوق</h3>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (secsOk) save({ harmonySeconds: secs }, `الصندوق يبقى مفتوحاً ${countLabel(secs, 'ثانية')} كحد أقصى`); }}>
        <label className="setting">
          <span className="setting-text"><strong>أقصى وقت للكتابة (ثانية)</strong><small>من {SECONDS_MIN} إلى {SECONDS_MAX}. ينتقل للصندوق التالي قبلها إذا أرسل الجميع</small></span>
          <input type="number" inputMode="numeric" min={SECONDS_MIN} max={SECONDS_MAX} value={seconds} onChange={(e) => setSeconds(e.target.value)} data-testid="harmony-seconds" />
        </label>
        <button className="btn small" disabled={!secsOk || secs === (settings.harmonySeconds ?? 30)}>حفظ</button>
      </form>

      <h3>📝 الفئات</h3>
      <p className="hint">
        فئة في كل سطر ({HARMONY_POOL_MIN} إلى {HARMONY_POOL_MAX}، وكل فئة {countLabel(HARMONY_CATEGORY_MAX, 'حرف')} كحد أقصى). اللعبة تسحب منها
        عشوائياً في كل جولة، والمضيف يقدر يكتب فئة من عنده. {own ? `تستخدم الآن قائمتك (${countLabel(own.length, 'فئة')}).` : `تستخدم الآن قائمة اللعبة (${countLabel(HARMONY_CATEGORIES.length, 'فئة')}).`}
      </p>
      <textarea className="harmony-list" rows={12} value={text} onChange={(e) => setText(e.target.value)} aria-label="الفئات، فئة في كل سطر" data-testid="harmony-categories" />
      <p className={`small ${listOk ? 'muted' : 'error-text'}`}>
        {countLabel(unique, 'فئة')}{lines.length !== unique && ` (حُذف المكرر: ${lines.length - unique})`}
        {tooLong.length > 0 && ` · طويلة: ${tooLong.slice(0, 3).join('، ')}`}
        {unique < HARMONY_POOL_MIN && ` · تحتاج ${HARMONY_POOL_MIN} على الأقل`}
      </p>
      <div className="row">
        <button className="btn small primary" disabled={!listOk} onClick={() => save({ harmonyCategories: [...new Set(lines)] }, `حُفظت ${countLabel(unique, 'فئة')}`)} data-testid="harmony-save-categories">حفظ الفئات</button>
        {own && (
          <button className="btn small ghost" onClick={() => { setText(HARMONY_CATEGORIES.join('\n')); save({ harmonyCategories: null }, 'رجعت قائمة اللعبة'); }}>
            رجوع لقائمة اللعبة
          </button>
        )}
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
