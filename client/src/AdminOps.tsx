// Admin panel: timers, live rooms, what players typed, and app updates.
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { topicName } from '../../src/shared/contact';
import { api, Field, fmtDate, Toggle, type Settings } from './Admin';
import { countLabel } from '../../src/shared/countLabel';

/* ---------------- Timers ---------------- */

const TIMER_FIELDS = [
  { k: 'hideSeconds', label: 'وقت الإخفاء', help: 'ثوانٍ لاختيار الشيء وإخفائه. بعدها يُعطى من لم يختر شيئاً عشوائياً', min: 20, max: 300 },
  { k: 'askSeconds', label: 'وقت كتابة السؤال', help: 'ثوانٍ لكل لاعب في دوره ليكتب سؤاله', min: 15, max: 300 },
  { k: 'revealSeconds', label: 'وقت ما بعد السؤال', help: 'ثوانٍ بعد ظهور الإجابات يقرؤها فيها الجميع، قبل أن تظهر لصاحب الدور أزرار التخمين وتمرير الدور', min: 5, max: 45 },
  { k: 'guessSeconds', label: 'وقت التخمين', help: 'ثوانٍ بعد ظهور الإجابات ليقرر اللاعب هل يخمّن', min: 10, max: 180 },
  { k: 'offlineSeconds', label: 'مهلة اللاعب المنقطع', help: 'ثوانٍ قبل تخطي دور لاعب انقطع اتصاله', min: 5, max: 60 },
  { k: 'turnsPerPlayer', label: 'عدد الأدوار لكل لاعب', help: 'تنتهي الجولة بالتعادل بعد هذا العدد من الأدوار لكل لاعب', min: 2, max: 20 },
  { k: 'minTurns', label: 'أقل عدد أدوار في الجولة', help: 'حتى مع لاعبين قليلين', min: 5, max: 100 },
] as const;

type TimerKey = (typeof TIMER_FIELDS)[number]['k'];
const DEFAULT_TIMERS: Record<TimerKey, number> = { hideSeconds: 60, askSeconds: 45, revealSeconds: 5, guessSeconds: 25, offlineSeconds: 8, turnsPerPlayer: 6, minTurns: 20 };

export function TimersTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  // A value saved before a range changed shows (and saves) inside the range, as the game uses it.
  const pick = (s: Settings) => Object.fromEntries(TIMER_FIELDS.map((f) => [f.k, Math.min(f.max, Math.max(f.min, s[f.k] ?? f.min))])) as Record<TimerKey, number>;
  const [f, setF] = useState(pick(settings));
  const [msg, setMsg] = useState('');
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(settings));
  const [toggleMsg, setToggleMsg] = useState('');
  const saveToggle = async (patch: Partial<Settings>) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setToggleMsg(res.ok ? '✅ تم الحفظ: يُطبَّق على الغرف خلال ثوانٍ' : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };
  const save = async (values = f) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(values) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setF(pick(res.settings));
    setMsg('✅ تم الحفظ: يُطبَّق على الأدوار الجديدة خلال ثوانٍ');
    onSaved();
  };
  return (
    <section className="admin-section">
      <p className="hint">المؤقتات تُطبَّق على كل الغرف، من الدور أو المرحلة التالية.</p>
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

      <h2>اقتراحات الأشياء</h2>
      <p className="hint">
        عند الكتابة تظهر «هل تقصد أحد هذه؟» وقائمة «تصفح كل الأصناف». مع محتوى قليل تكشف هذه الاقتراحات الأشياء الممكنة وتسهّل التخمين:
        أطفئها الآن، وشغّلها لاحقاً إذا كبر المحتوى (مثلاً أكثر من 1000 شيء). عند الإطفاء يُقبل الاسم الصحيح فقط.
      </p>
      <Toggle label="الاقتراحات عند الإخفاء" help="هل تقصد، وتصفح الأصناف، و🔥 الأفكار الصعبة" checked={settings.hideSuggestions} onChange={(v) => saveToggle({ hideSuggestions: v })} />
      <Toggle label="الاقتراحات عند التخمين" help="هل تقصد، وتصفح الأصناف عند تخمين صندوق" checked={settings.guessSuggestions} onChange={(v) => saveToggle({ guessSuggestions: v })} />
      <Toggle label="الاقتراحات في تحدي الصندوق الواحد" help="هل تقصد، وتصفح الأصناف عند تخمين صندوق اللعبة في «تحدي الصندوق الواحد»" checked={settings.challengeSuggestions !== false} onChange={(v) => saveToggle({ challengeSuggestions: v })} />

      <h2>اللعب الحر ✍️</h2>
      <p className="hint">
        قسم يختاره المضيف في اللوبي: كل لاعب يكتب ما يخبّئه بحرية، ويسأل أي سؤال بكلماته، وأصحاب الصناديق يجاوبون بأنفسهم
        (نعم / لا / أحياناً). لا يعتمد على أشياء اللعبة ولا أسئلتها.
      </p>
      <Toggle label="قسم اللعب الحر في اللعبة" help="يظهر للمضيف في اللوبي مع «عام»" checked={settings.freeEnabled !== false} onChange={(v) => saveToggle({ freeEnabled: v })} />
      {toggleMsg && <p role="status">{toggleMsg}</p>}
    </section>
  );
}

/* ---------------- Live rooms ---------------- */

const PHASES: Record<string, string> = { lobby: 'انتظار', hiding: 'إخفاء', asking: 'يلعبون', answering: 'يلعبون', guessing: 'يلعبون', judging: 'يلعبون', writing: 'يكتبون 🤝', revealing: 'يفتحون 🤝', finished: 'النتائج' };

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
    if (!confirm(`إغلاق الغرفة ${code}؟ يخرج كل اللاعبين وتنتهي الجولة.`)) return;
    const res = await api(`/rooms/close`, { method: 'POST', body: JSON.stringify({ code }) });
    setMsg(res.ok ? `✅ أُغلقت الغرفة ${code}` : `❌ ${res.error}`);
    load();
  };
  return (
    <section className="admin-section">
      <p className="hint">الغرف النشطة في آخر 3 ساعات (تتحدث كل 10 ثوانٍ). إغلاق غرفة مفيد عند الإساءة أو المشاكل.</p>
      {msg && <p role="status">{msg}</p>}
      {!rooms ? <p className="muted">جارٍ التحميل…</p> : rooms.length === 0 ? <p className="muted">لا توجد غرف نشطة الآن</p> : (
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

/* ---------------- Messages from the «راسلنا» page ---------------- */

type MessageStatus = 'new' | 'done';
interface MessageRow { id: number; createdAt: number; topic: string; name: string; email: string; message: string; status: MessageStatus; mailed: boolean }
const MESSAGE_FILTERS: [MessageStatus | 'all', string][] = [['new', 'جديدة'], ['done', 'تمّت'], ['all', 'الكل']];

export function MessagesTab() {
  const [status, setStatus] = useState<MessageStatus | 'all'>('new');
  const [data, setData] = useState<{ messages: MessageRow[]; counts: Record<MessageStatus, number>; forwarding: { contactEmail: boolean; mailer: boolean } } | null>(null);
  const [msg, setMsg] = useState('');
  const load = async (s = status) => {
    const res = await api<NonNullable<typeof data>>(`/messages?status=${s}`);
    if (res.ok) setData({ messages: res.messages, counts: res.counts, forwarding: res.forwarding });
    else setMsg(`❌ ${res.error}`);
  };
  useEffect(() => { load(status); }, [status]);
  const mark = async (id: number, next: MessageStatus) => {
    const res = await api('/messages/status', { method: 'POST', body: JSON.stringify({ id, status: next }) });
    setMsg(res.ok ? '' : `❌ ${res.error}`);
    load();
  };
  const remove = async (id: number) => {
    if (!confirm('حذف هذه الرسالة نهائياً؟')) return;
    const res = await api('/messages', { method: 'DELETE', body: JSON.stringify({ id }) });
    setMsg(res.ok ? '🗑️ حُذفت الرسالة' : `❌ ${res.error}`);
    load();
  };
  const f = data?.forwarding;
  return (
    <section className="admin-section">
      <p className="hint">
        رسائل صفحة «راسلنا» (/contact). بريدك لا يظهر في الموقع: الرسائل تُحفظ هنا، وتصل إلى «بريد التواصل» أيضاً إن كان البريد مربوطاً، وزر «رد» في بريدك يرد على المرسل مباشرة.
      </p>
      {f && (!f.contactEmail || !f.mailer) && (
        <p className="hint warn-text">
          ⚠️ الرسائل لا تصل لبريدك الآن ({!f.contactEmail ? 'اكتب «بريد التواصل» في «الربح والاشتراك»' : 'اربط البريد من «البريد والأمان»'})، لكنها محفوظة هنا.
        </p>
      )}
      <div className="row" role="tablist" aria-label="حالة الرسائل" style={{ justifyContent: 'flex-start' }}>
        {MESSAGE_FILTERS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={status === k} className={`btn small ${status === k ? 'primary' : ''}`} onClick={() => setStatus(k)}>
            {label}{k !== 'all' && data ? ` (${data.counts[k]})` : ''}
          </button>
        ))}
      </div>
      {msg && <p role="status">{msg}</p>}
      {!data ? <p className="muted">جارٍ التحميل…</p> : data.messages.length === 0 ? <p className="muted">لا توجد رسائل هنا.</p> : (
        <ul className="message-list">
          {data.messages.map((m) => (
            <li key={m.id} className={`message-card ${m.status}`}>
              <div className="message-head">
                <strong>{topicName(m.topic)}</strong>
                <span className="muted small">#{m.id} · {fmtDate(m.createdAt)}{m.mailed ? ' · ✉️ أُرسلت لبريدك' : ''}</span>
              </div>
              <p className="message-from">
                {m.name || 'بلا اسم'}
                {m.email ? <> · <a href={`mailto:${m.email}`} dir="ltr">{m.email}</a></> : <span className="muted"> · بلا بريد (لا يمكن الرد)</span>}
              </p>
              <p className="message-text">{m.message}</p>
              <div className="row" style={{ justifyContent: 'flex-start' }}>
                {m.status === 'new'
                  ? <button className="btn small" onClick={() => mark(m.id, 'done')}>✓ تمّت</button>
                  : <button className="btn small" onClick={() => mark(m.id, 'new')}>أعدها جديدة</button>}
                <button className="btn small danger" onClick={() => remove(m.id)}>حذف</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- What players typed ---------------- */

interface QuestionLite { id: string; text: string; variants: string[]; disabled?: boolean }

export function LogTab() {
  const [log, setLog] = useState<{ at: string; typed: string; questionId: string }[] | null>(null);
  const [questions, setQuestions] = useState<Map<string, QuestionLite>>(new Map());
  const [msg, setMsg] = useState('');
  const load = async () => {
    const [l, c] = await Promise.all([
      api<{ log: { at: string; typed: string; questionId: string }[] }>('/question-log?limit=300'),
      api<{ content: { questions: QuestionLite[] } }>('/content'),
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
      <UnmatchedList questions={questions} onAdded={load} />
      <h2>ما كتبه اللاعبون واختاروا بعده سؤالاً</h2>
      <p className="hint">صياغات جديدة كتبها اللاعبون، والسؤال الذي اختاروه بعدها. الصياغات التي تعرفها اللعبة لا تُحفظ. أضف المتكررة منها كصياغات بديلة ليفهمها التطبيق مباشرة في المرات القادمة.</p>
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

/* ---------------- Questions the game did not understand ---------------- */

type UnmatchedStatus = 'new' | 'added' | 'dismissed';
interface UnmatchedRow { norm: string; typed: string; count: number; firstAt: number; lastAt: number; guessId: string | null; pickedId: string | null; status: UnmatchedStatus }

const UNMATCHED_FILTERS: [UnmatchedStatus, string][] = [['new', 'للمراجعة'], ['added', 'أُضيفت'], ['dismissed', 'متجاهلة']];

function UnmatchedList({ questions, onAdded }: { questions: Map<string, QuestionLite>; onAdded: () => void }) {
  const [status, setStatus] = useState<UnmatchedStatus>('new');
  const [rows, setRows] = useState<UnmatchedRow[] | null>(null);
  const [counts, setCounts] = useState<Record<UnmatchedStatus, number>>({ new: 0, added: 0, dismissed: 0 });
  const [msg, setMsg] = useState('');
  const load = async (s = status) => {
    const res = await api<{ rows: UnmatchedRow[]; counts: Record<UnmatchedStatus, number> }>(`/unmatched?status=${s}`);
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setRows(res.rows);
    setCounts(res.counts);
  };
  useEffect(() => { load(status); }, [status]);

  // Every question the owner can pick, alphabetically (disabled ones are not asked in games).
  const all = useMemo(
    () => [...questions.values()].filter((q) => !q.disabled).sort((a, b) => a.text.localeCompare(b.text, 'ar')),
    [questions],
  );

  const add = async (row: UnmatchedRow, questionId: string) => {
    const res = await api<{ version: number; already?: boolean }>('/content/variant', { method: 'POST', body: JSON.stringify({ questionId, text: row.typed }) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setMsg(`✅ أُضيفت «${row.typed}» كصياغة لـ«${questions.get(questionId)?.text ?? questionId}». ستفهمها اللعبة من الجولة القادمة.`);
    load();
    onAdded();
  };
  const setRowStatus = async (row: UnmatchedRow, next: UnmatchedStatus) => {
    const res = await api('/unmatched/status', { method: 'POST', body: JSON.stringify({ norm: row.norm, status: next }) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    load();
  };
  const copyAll = async () => {
    const text = (rows ?? []).map((r) => `${r.typed}${r.count > 1 ? ` (×${r.count})` : ''}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('📋 نُسخت القائمة');
    } catch {
      setMsg('تعذّر النسخ، انسخها يدوياً من القائمة');
    }
  };

  return (
    <div className="unmatched" data-testid="unmatched">
      <h2>❓ أسئلة لم تفهمها اللعبة</h2>
      <p className="hint">
        أسئلة كتبها اللاعبون وظهرت لهم «لم أفهم السؤال». إن كان معناها موجوداً في اللعبة، اختر السؤال المطابق واضغط «أضف كصياغة»، فتفهمها اللعبة في المرات القادمة.
        وإن كانت عن صفة غير موجودة، فهي أفكار لأسئلة جديدة: انسخ القائمة واحتفظ بها لإضافتها لاحقاً مع إجاباتها.
      </p>
      <nav className="tabs sub-tabs" role="tablist" aria-label="حالة الأسئلة">
        {UNMATCHED_FILTERS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => { setRows(null); setStatus(k); }}>
            {label} ({counts[k]})
          </button>
        ))}
      </nav>
      {msg && <p role="status">{msg}</p>}
      {!rows ? <p className="muted">جارٍ التحميل…</p> : rows.length === 0 ? (
        <p className="muted">{status === 'new' ? 'لا توجد أسئلة للمراجعة 👍 تمتلئ القائمة مع اللعب.' : 'القائمة فارغة.'}</p>
      ) : (
        <>
          {status === 'new' && <button className="btn small" onClick={copyAll}>📋 نسخ القائمة</button>}
          <ul className="unmatched-list">
            {rows.map((r) => (
              <UnmatchedItem key={r.norm} row={r} questions={questions} all={all} onAdd={add} onStatus={setRowStatus} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function UnmatchedItem({ row, questions, all, onAdd, onStatus }: {
  row: UnmatchedRow;
  questions: Map<string, QuestionLite>;
  all: QuestionLite[];
  onAdd: (row: UnmatchedRow, questionId: string) => void;
  onStatus: (row: UnmatchedRow, status: UnmatchedStatus) => void;
}) {
  const suggested = [row.pickedId, row.guessId].filter((id, i, a): id is string => !!id && questions.has(id) && a.indexOf(id) === i);
  // The suggestion is preselected (questions may arrive after the list, hence not in useState).
  const [chosen, setPick] = useState<string | null>(null);
  const pick = chosen ?? suggested[0] ?? '';
  const picked = row.pickedId ? questions.get(row.pickedId)?.text : undefined;
  const guess = row.guessId && row.guessId !== row.pickedId ? questions.get(row.guessId)?.text : undefined;
  return (
    <li className="unmatched-item">
      <div className="unmatched-head">
        <strong>«{row.typed}»</strong>
        <span className="muted small">
          {row.count > 1 ? `${countLabel(row.count, 'مرة')} · ` : ''}{new Date(row.lastAt).toLocaleDateString('ar-SA-u-nu-latn', { day: 'numeric', month: 'short' })}
        </span>
      </div>
      {(picked || guess) && (
        <small className="muted block">
          {picked && <>اختار اللاعب بعدها: «{picked}»</>}
          {picked && guess && ' · '}
          {guess && <>أقرب سؤال: «{guess}»</>}
        </small>
      )}
      {row.status === 'new' && (
        <div className="unmatched-actions">
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={`السؤال المطابق لـ ${row.typed}`}>
            <option value="">اختر السؤال المطابق…</option>
            {suggested.length > 0 && (
              <optgroup label="مقترحة">
                {suggested.map((id) => <option key={id} value={id}>{questions.get(id)!.text}</option>)}
              </optgroup>
            )}
            <optgroup label="كل الأسئلة">
              {all.map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}
            </optgroup>
          </select>
          <button className="btn small primary" disabled={!pick} onClick={() => onAdd(row, pick)}>أضف كصياغة</button>
          <button className="btn small ghost" onClick={() => onStatus(row, 'dismissed')}>تجاهل</button>
        </div>
      )}
      {row.status === 'dismissed' && (
        <div className="unmatched-actions"><button className="btn small ghost" onClick={() => onStatus(row, 'new')}>إرجاع للمراجعة</button></div>
      )}
    </li>
  );
}

/* ---------------- Email and security ---------------- */

const RESEND_HELP = 'https://resend.com/api-keys';

export function MailSecurityTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [provider, setProvider] = useState(settings.mailProvider);
  const [key, setKey] = useState('');
  const [from, setFrom] = useState(settings.mailFrom || 'الصندوق <no-reply@albox.fun>');
  const [msg, setMsg] = useState('');
  const [testTo, setTestTo] = useState('');
  const [testMsg, setTestMsg] = useState('');
  const [authMode, setAuthMode] = useState('');
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [pwMsg, setPwMsg] = useState('');

  useEffect(() => {
    api<{ authMode: string }>('/system').then((r) => r.ok && setAuthMode(r.authMode));
  }, []);

  const saveMail = async () => {
    // An empty key field keeps the saved key.
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify({ mailProvider: provider, mailApiKey: key, mailFrom: from }) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setKey('');
    setMsg('✅ تم الحفظ. جرّب الإرسال للتأكد.');
    onSaved();
  };
  const sendTest = async () => {
    setTestMsg('⏳ جارٍ الإرسال…');
    const res = await api('/mail/test', { method: 'POST', body: JSON.stringify({ to: testTo }) });
    setTestMsg(res.ok ? '✅ أُرسلت. افحص بريدك (وصندوق الرسائل غير المرغوبة).' : `❌ ${res.error}`);
  };
  const changePw = async () => {
    if (pw.next !== pw.again) return setPwMsg('❌ كلمتا المرور الجديدتان غير متطابقتين');
    const res = await api<{ token: string }>('/password', { method: 'POST', body: JSON.stringify({ current: pw.current, next: pw.next }) });
    if (!res.ok) return setPwMsg(`❌ ${res.error}`);
    try { sessionStorage.setItem('alsundooq:admin', res.token); } catch { /* ignore */ }
    setPw({ current: '', next: '', again: '' });
    setPwMsg('✅ تم تغيير كلمة المرور، وخرجت كل الأجهزة الأخرى من اللوحة.');
  };

  return (
    <section className="admin-section">
      <h2>بريد رموز الدخول</h2>
      <p className="hint">يلزم فقط عند تفعيل التسجيل: يصل منه رمز الدخول لمن ينشئ غرفة.</p>
      <Field label="مزوّد البريد" help="Resend خدمة إرسال بريد فيها خطة مجانية">
        <select value={provider} onChange={(e) => setProvider(e.target.value as Settings['mailProvider'])} aria-label="مزوّد البريد">
          <option value="none">غير مربوط</option>
          <option value="resend">Resend</option>
        </select>
      </Field>
      {provider === 'resend' && (
        <>
          <Field label="مفتاح Resend" help={settings.hasMailKey ? `محفوظ (${settings.mailApiKey}). اتركه فارغاً للإبقاء عليه.` : `من ${RESEND_HELP}`}>
            <input dir="ltr" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="re_…" aria-label="مفتاح Resend" />
          </Field>
          <Field label="عنوان المرسل" help="نطاقه يجب أن يكون موثّقاً في Resend (Domains)">
            <input dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="عنوان المرسل" />
          </Field>
        </>
      )}
      <div className="save-bar plain">
        <button className="btn primary" onClick={saveMail}>حفظ البريد</button>
        {msg && <span role="status">{msg}</span>}
      </div>
      {settings.mailProvider === 'resend' && (
        <div className="inline-form">
          <input dir="ltr" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="بريدك للتجربة" aria-label="بريد التجربة" />
          <button className="btn" disabled={!testTo} onClick={sendTest}>✉️ أرسل رسالة تجريبية</button>
          {testMsg && <p className="hint" role="status">{testMsg}</p>}
        </div>
      )}

      <h2>كلمة مرور لوحة التحكم</h2>
      {authMode === 'secret' ? (
        <p className="hint">كلمة المرور مضبوطة كسرّ في Cloudflare (ADMIN_PASSWORD)، وتُغيَّر من هناك.</p>
      ) : (
        <>
          <Field label="الحالية" help="">
            <input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} aria-label="كلمة المرور الحالية" />
          </Field>
          <Field label="الجديدة" help="10 أحرف على الأقل">
            <input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} aria-label="كلمة المرور الجديدة" />
          </Field>
          <Field label="تأكيد الجديدة" help="">
            <input type="password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} aria-label="تأكيد كلمة المرور الجديدة" />
          </Field>
          <div className="save-bar plain">
            <button className="btn primary" disabled={!pw.current || !pw.next} onClick={changePw}>تغيير كلمة المرور</button>
            {pwMsg && <span role="status">{pwMsg}</span>}
          </div>
          <p className="hint">نسيت كلمة المرور؟ أضف في Cloudflare سرّاً باسم ADMIN_PASSWORD (Workers ← thebox ← Settings ← Variables and Secrets)، فيصبح هو كلمة المرور.</p>
        </>
      )}
    </section>
  );
}
