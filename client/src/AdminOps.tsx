// Admin panel: timers, live rooms, what players typed, and app updates.
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { api, Field, fmtDate, type Settings } from './Admin';

/* ---------------- Timers ---------------- */

const TIMER_FIELDS = [
  { k: 'hideSeconds', label: 'وقت الإخفاء', help: 'ثوانٍ لاختيار الشيء وإخفائه. بعدها يُعطى من لم يختر شيئاً عشوائياً', min: 20, max: 300 },
  { k: 'askSeconds', label: 'وقت كتابة السؤال', help: 'ثوانٍ لكل لاعب في دوره ليكتب سؤاله', min: 15, max: 300 },
  { k: 'guessSeconds', label: 'وقت التخمين', help: 'ثوانٍ بعد ظهور الإجابات ليقرر اللاعب هل يخمّن', min: 10, max: 180 },
  { k: 'offlineSeconds', label: 'مهلة اللاعب المنقطع', help: 'ثوانٍ قبل تخطي دور لاعب انقطع اتصاله', min: 5, max: 60 },
  { k: 'turnsPerPlayer', label: 'عدد الأدوار لكل لاعب', help: 'تنتهي الجولة بالتعادل بعد هذا العدد من الأدوار لكل لاعب', min: 2, max: 20 },
  { k: 'minTurns', label: 'أقل عدد أدوار في الجولة', help: 'حتى مع لاعبين قليلين', min: 5, max: 100 },
] as const;

type TimerKey = (typeof TIMER_FIELDS)[number]['k'];
const DEFAULT_TIMERS: Record<TimerKey, number> = { hideSeconds: 60, askSeconds: 45, guessSeconds: 25, offlineSeconds: 8, turnsPerPlayer: 6, minTurns: 20 };

export function TimersTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const pick = (s: Settings) => Object.fromEntries(TIMER_FIELDS.map((f) => [f.k, s[f.k]])) as Record<TimerKey, number>;
  const [f, setF] = useState(pick(settings));
  const [msg, setMsg] = useState('');
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(settings));
  const save = async (values = f) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(values) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setF(pick(res.settings));
    setMsg('✅ تم الحفظ: يُطبَّق على الأدوار الجديدة خلال ثوانٍ');
    onSaved();
  };
  return (
    <section className="admin-section">
      <p className="hint">المؤقتات تُطبَّق على كل الرومات، من الدور أو المرحلة التالية.</p>
      {TIMER_FIELDS.map((t) => (
        <Field key={t.k} label={t.label} help={`${t.help} (${t.min}–${t.max})`}>
          <input type="number" inputMode="numeric" min={t.min} max={t.max} value={f[t.k]} onChange={(e) => setF({ ...f, [t.k]: Number(e.target.value) })} aria-label={t.label} />
        </Field>
      ))}
      <div className="save-bar">
        <button className="btn primary" disabled={!dirty} onClick={() => save()}>حفظ المؤقتات</button>
        <button className="btn ghost" onClick={() => confirm('إرجاع المؤقتات للقيم الافتراضية؟') && save(DEFAULT_TIMERS)}>القيم الافتراضية</button>
        {msg && <span role="status">{msg}</span>}
      </div>
    </section>
  );
}

/* ---------------- Live rooms ---------------- */

const PHASES: Record<string, string> = { lobby: 'انتظار', hiding: 'إخفاء', asking: 'يلعبون', guessing: 'يلعبون', finished: 'النتائج' };

export function RoomsTab() {
  const [rooms, setRooms] = useState<{ code: string; phase: string; playersOnline: number; screens: number; updatedAt: number }[] | null>(null);
  const [msg, setMsg] = useState('');
  const load = async () => {
    const res = await api<{ rooms: typeof rooms }>('/rooms');
    if (res.ok) setRooms(res.rooms);
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, []);
  const close = async (code: string) => {
    if (!confirm(`إغلاق الروم ${code}؟ يخرج كل اللاعبين وتنتهي الجولة.`)) return;
    const res = await api(`/rooms/close`, { method: 'POST', body: JSON.stringify({ code }) });
    setMsg(res.ok ? `✅ أُغلق الروم ${code}` : `❌ ${res.error}`);
    load();
  };
  return (
    <section className="admin-section">
      <p className="hint">الرومات النشطة في آخر ٣ ساعات (تتحدث كل ١٠ ثوانٍ). إغلاق روم مفيد عند الإساءة أو المشاكل.</p>
      {msg && <p role="status">{msg}</p>}
      {!rooms ? <p className="muted">جارٍ التحميل…</p> : rooms.length === 0 ? <p className="muted">لا توجد رومات نشطة الآن</p> : (
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>الكود</th><th>المرحلة</th><th>متصلون</th><th>شاشات</th><th>آخر نشاط</th><th /></tr></thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.code}>
                  <td dir="ltr"><strong>{r.code}</strong></td>
                  <td>{PHASES[r.phase] ?? r.phase}</td>
                  <td>{r.playersOnline}</td>
                  <td>{r.screens}</td>
                  <td>{new Date(r.updatedAt).toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}</td>
                  <td><button className="btn small danger" onClick={() => close(r.code)}>إغلاق</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------- What players typed ---------------- */

export function LogTab() {
  const [log, setLog] = useState<{ at: string; typed: string; questionId: string }[] | null>(null);
  const [questions, setQuestions] = useState<Map<string, { text: string; variants: string[] }>>(new Map());
  const [msg, setMsg] = useState('');
  const load = async () => {
    const [l, c] = await Promise.all([
      api<{ log: { at: string; typed: string; questionId: string }[] }>('/question-log?limit=300'),
      api<{ content: { questions: { id: string; text: string; variants: string[] }[] } }>('/content'),
    ]);
    if (l.ok) setLog(l.log);
    if (c.ok) setQuestions(new Map(c.content.questions.map((q) => [q.id, q])));
  };
  useEffect(() => { load(); }, []);

  // Group identical phrasings; show first the ones not yet saved as a wording of their question.
  const rows = useMemo(() => {
    const groups = new Map<string, { typed: string; questionId: string; count: number; last: string }>();
    for (const r of log ?? []) {
      const key = `${r.questionId}|${normalizeArabic(r.typed)}`;
      const g = groups.get(key);
      if (g) g.count++;
      else groups.set(key, { typed: r.typed, questionId: r.questionId, count: 1, last: r.at });
    }
    return [...groups.values()]
      .map((g) => {
        const q = questions.get(g.questionId);
        const known = !!q && [q.text, ...q.variants].some((v) => normalizeArabic(v) === normalizeArabic(g.typed));
        return { ...g, question: q?.text ?? g.questionId, known };
      })
      .sort((a, b) => Number(a.known) - Number(b.known) || b.count - a.count);
  }, [log, questions]);

  const addVariant = async (questionId: string, text: string) => {
    const res = await api<{ version: number; already?: boolean }>('/content/variant', { method: 'POST', body: JSON.stringify({ questionId, text }) });
    setMsg(res.ok ? (res.already ? 'موجودة من قبل' : `✅ أُضيفت «${text}» كصياغة (المحتوى النسخة ${res.version})`) : `❌ ${res.error}`);
    load();
  };

  return (
    <section className="admin-section">
      <p className="hint">ما كتبه اللاعبون، والسؤال الذي اختاروه بعدها. أضف الصياغات المتكررة كصياغات بديلة ليفهمها التطبيق مباشرة في المرات القادمة.</p>
      {msg && <p role="status">{msg}</p>}
      {!log ? <p className="muted">جارٍ التحميل…</p> : rows.length === 0 ? <p className="muted">لا يوجد شيء بعد. يمتلئ السجل مع اللعب.</p> : (
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>ما كتبه اللاعب</th><th>السؤال المختار</th><th>المرات</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.questionId}|${r.typed}`}>
                  <td>{r.typed}</td>
                  <td>{r.question}</td>
                  <td>{r.count}</td>
                  <td>{r.known ? <span className="muted small">✓ معروفة</span> : <button className="btn small" onClick={() => addVariant(r.questionId, r.typed)}>أضف كصياغة</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------- App updates ---------------- */

export function UpdatesTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [info, setInfo] = useState<{ app: { version: string; commit: string; builtAt: string }; contentVersion: number; forceUpdateVersion: string; hasDeployHook: boolean } | null>(null);
  const [hook, setHook] = useState(settings.deployHookUrl ?? '');
  const [msg, setMsg] = useState('');
  const load = async () => {
    const res = await api<NonNullable<typeof info>>('/system');
    if (res.ok) setInfo(res);
  };
  useEffect(() => { load(); }, []);

  const force = async (on: boolean) => {
    const res = await api('/system/force-update', { method: on ? 'POST' : 'DELETE' });
    setMsg(res.ok ? (on ? '✅ كل الأجهزة ستحمّل هذه النسخة (بعد انتهاء جولتها الحالية)' : 'أُلغي الإجبار') : `❌ ${res.error}`);
    load();
  };
  const saveHook = async () => {
    const res = await api('/settings', { method: 'PUT', body: JSON.stringify({ deployHookUrl: hook }) });
    setMsg(res.ok ? '✅ حُفظ رابط النشر' : `❌ ${res.error}`);
    onSaved();
    load();
  };
  const deploy = async () => {
    if (!confirm('بناء ونشر آخر نسخة من الكود الآن؟')) return;
    const res = await api<{ message: string }>('/system/deploy', { method: 'POST' });
    setMsg(res.ok ? `✅ ${res.message}` : `❌ ${res.error}`);
  };

  if (!info) return <p className="muted">جارٍ التحميل…</p>;
  const forced = !!info.forceUpdateVersion && info.forceUpdateVersion === info.app.version;
  return (
    <section className="admin-section">
      <h2>النسخة المنشورة</h2>
      <div className="stat-grid">
        <div className="stat-tile"><span className="stat-value small-value" dir="ltr">{info.app.version}</span><span className="stat-label">نسخة التطبيق</span>{info.app.builtAt && <span className="stat-hint">بُنيت {fmtDate(Date.parse(info.app.builtAt))}</span>}</div>
        <div className="stat-tile"><span className="stat-value">{info.contentVersion}</span><span className="stat-label">نسخة المحتوى</span><span className="stat-hint">{info.contentVersion === 0 ? 'المحتوى الأصلي' : 'معدّل من اللوحة'}</span></div>
      </div>

      <h2>تحديث أجهزة اللاعبين</h2>
      <p className="hint">
        من ثبّت اللعبة على جواله يبقى على النسخة التي حمّلها. عند نشر نسخة جديدة يظهر للجميع شريط «نسخة جديدة متاحة».
        الإجبار يجعل كل الأجهزة تحمّل النسخة المنشورة تلقائياً بعد انتهاء جولتها الحالية.
        (تعديلات المحتوى والمؤقتات تصل فوراً بدون تحديث.)
      </p>
      <div className="row-start">
        {forced
          ? <><span className="tag">✅ الإجبار مفعّل لهذه النسخة</span><button className="btn ghost" onClick={() => force(false)}>إلغاء الإجبار</button></>
          : <button className="btn primary" onClick={() => force(true)}>📲 إجبار كل الأجهزة على التحديث</button>}
      </div>

      <h2>نشر نسخة جديدة من الكود</h2>
      <p className="hint">
        النشر يتم تلقائياً من Cloudflare عند دمج أي تعديل في الفرع <code>main</code> على GitHub.
        إذا أنشأت «رابط نشر» (Deploy Hook) من إعدادات البناء في Cloudflare، الصقه هنا لتعيد النشر بضغطة زر.
      </p>
      <Field label="رابط النشر (اختياري)" help="رابط https يبدأ بناء ونشر آخر نسخة عند استدعائه. يُحفظ على الخادم ويظهر مختصراً">
        <input dir="ltr" type="url" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://" aria-label="رابط النشر" />
      </Field>
      <div className="row-start">
        <button className="btn" onClick={saveHook} disabled={hook === (settings.deployHookUrl ?? '')}>حفظ الرابط</button>
        <button className="btn primary" onClick={deploy} disabled={!info.hasDeployHook}>🚀 انشر الآن</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
