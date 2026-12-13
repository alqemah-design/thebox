// «🤖 الاقتراحات»: what players typed and the game did not know, sorted by Claude into new things / questions
// and other names / wordings of existing ones, plus ideas Claude suggests. The owner approves or rejects each one.
import { useEffect, useRef, useState } from 'react';
import type { Answer, EditData, MergeData, NewItemData, NewQuestionData, Suggestion, SuggestionStatus } from '../../src/shared/contentReview';
import { SECTION_LABELS } from '../../src/shared/sectionLabels';
import { api, type Settings } from './Admin';
import { Sheet } from './AdminContent';
import { AiCheckSettings } from './AdminFootball';
import { countLabel } from '../../src/shared/countLabel';

interface ReviewData {
  suggestions: Suggestion[];
  counts: Record<SuggestionStatus, number>;
  terms: { item: number; question: number };
  targets: Record<string, string>;
  /** The answers a correction would replace (by thing id). */
  current: Record<string, { yes: string[]; sometimes: string[]; aliases: string[] }>;
  /** What a new thing / question could not answer (added after it was written), by suggestion id. */
  missing: Record<number, string[]>;
  /** The question asking about each property. */
  asks: Record<string, string>;
  attrs: Record<string, string>;
  items: Record<string, string>;
  aiReady: boolean;
}
interface StepReply {
  done: boolean;
  did: 'sort' | 'fill' | 'generate' | 'nothing';
  kind?: 'item' | 'question';
  count: number;
  added: number;
  left: { terms: { item: number; question: number }; answers: number };
}

const FILTERS: [SuggestionStatus, string][] = [['pending', 'للمراجعة'], ['approved', 'أُضيفت'], ['rejected', 'مرفوضة']];
/** A safety stop for one run (each step is one call to Claude). */
const MAX_STEPS = 80;

export function ReviewTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [status, setStatus] = useState<SuggestionStatus>('pending');
  const [data, setData] = useState<ReviewData | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const stop = useRef(false);

  const load = async (s = status) => {
    const r = await api<ReviewData>(`/review?status=${s}`);
    if (r.ok) setData(r);
    else setErr(r.error ?? 'تعذّر التحميل');
  };
  useEffect(() => { void load(status); }, [status]);

  /** Steps until nothing is left (or the owner stops), then shows what was added. */
  const run = async (generate: boolean) => {
    setErr('');
    setMsg('');
    stop.current = false;
    let added = 0;
    let sorted = 0;
    for (let i = 0; i < MAX_STEPS && !stop.current; i++) {
      setBusy(progress(i === 0 && generate ? 'generate' : 'next', sorted, added));
      const r = await api<StepReply>('/review/step', { method: 'POST', body: JSON.stringify({ generate: generate && i === 0 }) });
      if (!r.ok) {
        setErr(r.error ?? 'تعذّر الاتصال بـ Claude');
        break;
      }
      added += r.added;
      if (r.did === 'sort') sorted += r.count;
      setBusy(progress(r.did, sorted, added, r.left));
      if (r.done) break;
    }
    // The list first, then the message (so the message never shows over the old list).
    if (status !== 'pending') setStatus('pending');
    else await load('pending');
    setBusy('');
    setMsg(added ? `تمت إضافة ${countLabel(added, 'اقتراح')} للمراجعة${sorted ? ` من ${sorted} نصاً` : ''}.` : sorted ? `فُرز ${sorted} نصاً، ولا جديد فيها.` : 'لا جديد.');
  };

  const decide = async (s: Suggestion, decision: 'approve' | 'reject', answers?: Record<string, Answer>) => {
    setErr('');
    const r = await api<{ warnings?: string[] }>('/review/decide', { method: 'POST', body: JSON.stringify({ id: s.id, decision, answers }) });
    if (!r.ok) return setErr(r.error ?? 'تعذّر الحفظ');
    // A new question can leave other new things without its answer: reload then. Otherwise just take
    // the card off the list (reloading after every approval doubled the server's work).
    if (decision === 'approve' && s.kind === 'question' && s.action === 'new') await load();
    else setData((d) => d && {
      ...d,
      suggestions: d.suggestions.filter((x) => x.id !== s.id),
      counts: { ...d.counts, pending: Math.max(0, d.counts.pending - 1), [decision === 'approve' ? 'approved' : 'rejected']: d.counts[decision === 'approve' ? 'approved' : 'rejected'] + 1 },
    });
    setMsg(decision === 'approve' ? `أُضيف «${title(s)}» للعبة ✅` : `رُفض «${title(s)}»`);
  };
  const edit = async (s: Suggestion, text: string) => {
    setErr('');
    const r = await api('/review/edit', { method: 'POST', body: JSON.stringify({ id: s.id, text }) });
    if (!r.ok) return setErr(r.error ?? 'تعذّر الحفظ');
    await load();
  };

  const list = data?.suggestions ?? [];
  const fresh = list.filter((s) => s.action === 'new');
  const merges = list.filter((s) => s.action === 'merge');
  const edits = list.filter((s) => s.action === 'edit');
  const waiting = (data?.terms.item ?? 0) + (data?.terms.question ?? 0);
  return (
    <div className="review" data-testid="review">
      <h2>🤖 اقتراحات المحتوى</h2>
      <p className="hint">
        تجمع اللعبة ما يكتبه اللاعبون ولا تعرفه: الأشياء في الإخفاء والتخمين، والأشياء والأسئلة في اللعب الحر (بدون أسماء أو أكواد غرف).
        يفرزها Claude: الجديد يذهب لقائمة «جديد» مع إجاباته، وما هو اسم آخر أو صياغة أخرى لشيء أو سؤال موجود يذهب لقائمة «دمج»، والكلام الشخصي أو العشوائي يُستبعد.
        لا يُضاف شيء للعبة إلا بموافقتك.
      </p>
      <div className="review-tools">
        <AiCheckSettings settings={settings} onSaved={() => { onSaved(); void load(); }} label="إعدادات Claude"
          hint="يستخدمه هذا القسم لفرز ما كتبه اللاعبون واقتراح أشياء وأسئلة جديدة مع إجاباتها، ويستخدمه قسم كرة القدم للتحقق من اللاعبين. يحتاج مفتاح API مدفوعاً حسب الاستخدام." />
      </div>
      {data && !data.aiReady && <p className="warn" role="note">فعّل Claude وأضف مفتاحه من «⚙️ إعدادات Claude» ليعمل الفرز والاقتراح. الاستيراد بالأسفل يعمل بدونه.</p>}
      <div className="review-actions">
        <button className="btn primary" disabled={!!busy || !data?.aiReady || waiting === 0} onClick={() => run(false)} data-testid="review-run">
          🔎 حلّل ما كتبه اللاعبون ({waiting})
        </button>
        <button className="btn" disabled={!!busy || !data?.aiReady} onClick={() => run(true)} data-testid="review-generate">
          ✨ افحص المحتوى واقترح إضافات
        </button>
        {busy && <button className="btn ghost small" onClick={() => (stop.current = true)}>إيقاف</button>}
      </div>
      <OutsideAi onImported={(m) => { setMsg(m); setErr(''); if (status !== 'pending') setStatus('pending'); else void load('pending'); }} />
      {data && waiting > 0 && <p className="muted small">بانتظار الفرز: {countLabel(data.terms.item, 'شيء')} و{countLabel(data.terms.question, 'سؤال')}.</p>}
      {busy && <p role="status" className="review-busy">⏳ {busy}</p>}
      {msg && !busy && <p role="status">{msg}</p>}
      {err && <p className="error-text" role="alert">{err}</p>}

      <nav className="tabs sub-tabs" role="tablist" aria-label="حالة الاقتراحات">
        {FILTERS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => { setData(null); setStatus(k); }}>
            {label} ({data?.counts[k] ?? '…'})
          </button>
        ))}
      </nav>
      {!data ? <p className="muted">جارٍ التحميل…</p> : list.length === 0 ? (
        <p className="muted">{status === 'pending' ? 'لا توجد اقتراحات للمراجعة. اضغط أحد الزرين بالأعلى.' : 'القائمة فارغة.'}</p>
      ) : (
        <>
          <Section title="🆕 جديد" hint="أشياء وأسئلة غير موجودة في اللعبة. راجع الإجابات قبل الموافقة: عند الموافقة تُضاف للأشياء العامة بإجاباتها، ويمكنك تعديلها لاحقاً من «المحتوى»." list={fresh} data={data} onDecide={decide} onEdit={edit} testid="review-new" />
          <Section title="✏️ تعديل" hint="تصحيح إجابات أو أسماء لأشياء موجودة (من ملف مستورد). يظهر ما سيتغير فقط؛ عند الموافقة تُستبدل إجابات الشيء بالجديدة." list={edits} data={data} onDecide={decide} onEdit={edit} testid="review-edit" />
          <Section title="🔗 دمج" hint="أسماء أخرى لأشياء موجودة، أو صيغ أخرى لأسئلة موجودة. عند الموافقة تُضاف كاسم بديل أو صياغة، فتفهمها اللعبة في المرات القادمة." list={merges} data={data} onDecide={decide} onEdit={edit} testid="review-merge" />
        </>
      )}
    </div>
  );
}

function progress(did: StepReply['did'] | 'next', sorted: number, added: number, left?: StepReply['left']) {
  const now =
    did === 'generate' ? 'يفحص Claude المحتوى ويقترح إضافات…'
    : did === 'fill' ? 'يجهّز Claude إجابات الجديد…'
    : 'يفرز Claude ما كتبه اللاعبون…';
  const parts = [now];
  if (sorted) parts.push(`فُرز ${sorted}`);
  if (added) parts.push(`أُضيف ${added}`);
  if (left) {
    const terms = left.terms.item + left.terms.question;
    if (terms) parts.push(`بقي للفرز ${terms}`);
    if (left.answers) parts.push(`بقيت إجابات ${left.answers}`);
  }
  return parts.join(' · ');
}

function title(s: Suggestion) {
  if (s.action === 'merge') return (s.data as MergeData).text;
  if (s.action === 'edit') return (s.data as EditData).name;
  return s.kind === 'item' ? (s.data as NewItemData).name : (s.data as NewQuestionData).text;
}

function Section({ title: heading, hint, list, data, onDecide, onEdit, testid }: {
  title: string;
  hint: string;
  list: Suggestion[];
  data: ReviewData;
  onDecide: (s: Suggestion, d: 'approve' | 'reject', answers?: Record<string, Answer>) => void;
  onEdit: (s: Suggestion, text: string) => void;
  testid: string;
}) {
  if (!list.length) return null;
  return (
    <section className="review-section" data-testid={testid}>
      <h3>{heading} ({list.length})</h3>
      <p className="hint small">{hint}</p>
      <ul className="unmatched-list">
        {list.map((s) => <Card key={s.id} s={s} data={data} onDecide={onDecide} onEdit={onEdit} />)}
      </ul>
    </section>
  );
}

function Card({ s, data, onDecide, onEdit }: {
  s: Suggestion;
  data: ReviewData;
  onDecide: (s: Suggestion, d: 'approve' | 'reject', answers?: Record<string, Answer>) => void;
  onEdit: (s: Suggestion, text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(title(s));
  const [working, setWorking] = useState(false);
  const missing = data.missing[s.id] ?? [];
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const unanswered = missing.filter((id) => !answers[id]).length;
  const d = s.data as Partial<NewItemData & NewQuestionData & MergeData>;
  const pending = s.status === 'pending';
  const waiting = s.action === 'new' && d.pending;
  const act = async (fn: () => Promise<void> | void) => {
    setWorking(true);
    try { await fn(); } finally { setWorking(false); }
  };
  const kindLabel = s.kind === 'question' ? 'سؤال' : d.section ? SECTION_LABELS[d.section].one : 'شيء';
  return (
    <li className="unmatched-item review-card" data-testid="review-card">
      <div className="unmatched-head">
        {editing ? (
          <span className="review-edit">
            <input value={text} onChange={(e) => setText(e.target.value)} aria-label={`تعديل «${title(s)}»`} maxLength={s.kind === 'item' && s.action === 'new' ? 40 : 120} />
            <button className="btn small primary" disabled={working || !text.trim()} onClick={() => act(async () => { await onEdit(s, text); setEditing(false); })}>حفظ</button>
            <button className="btn small ghost" onClick={() => { setText(title(s)); setEditing(false); }}>إلغاء</button>
          </span>
        ) : (
          <strong>{s.kind === 'item' && s.action === 'new' && d.icon ? `${d.icon} ` : ''}«{title(s)}»</strong>
        )}
        <span className="muted small">
          {kindLabel} · {s.origin === 'players' ? `كتبه اللاعبون${s.count > 1 ? ` ${countLabel(s.count, 'مرة')}` : ''}` : s.origin === 'imported' ? <span className="pill imported">📥 مستورد</span> : 'اقتراح Claude'}
        </span>
      </div>
      {s.action === 'merge' && (
        <small className="block">
          {s.kind === 'item' ? 'اسم آخر لـ' : 'صياغة أخرى لـ'} <b>{data.targets[`${s.kind}:${d.targetId}`] ?? '(حُذف)'}</b>
        </small>
      )}
      {d.reason && <small className="muted block">💡 {d.reason}</small>}
      {d.typed && d.typed.length > 0 && <small className="muted block">كتبوا: {d.typed.map((t) => `«${t}»`).join('، ')}</small>}
      {waiting ? (
        <small className="muted block">⏳ الإجابات لم تُجهّز بعد: اضغط «حلّل» لإكمالها.</small>
      ) : s.action === 'new' && s.kind === 'item' ? (
        <ItemDetails d={d as NewItemData} attrs={data.attrs} />
      ) : s.action === 'new' ? (
        <QuestionDetails d={d as NewQuestionData} items={data.items} />
      ) : s.action === 'edit' ? (
        <EditDetails d={d as EditData} before={data.current[(d as EditData).targetId]} attrs={data.attrs} />
      ) : null}
      {pending && missing.length > 0 && (
        <MissingAnswers
          ids={missing}
          names={s.kind === 'item' ? Object.fromEntries(missing.map((id) => [id, data.asks[id] ?? data.attrs[id] ?? id])) : data.items}
          kind={s.kind}
          answers={answers}
          onAnswer={(id, a) => setAnswers((x) => ({ ...x, [id]: a }))}
        />
      )}
      {pending && (
        <div className="unmatched-actions">
          <button className="btn small primary" disabled={working || !!waiting || unanswered > 0} title={unanswered ? 'أجب عن الناقص أولاً' : undefined} onClick={() => act(() => onDecide(s, 'approve', missing.length ? answers : undefined))}>✅ موافقة</button>
          <button className="btn small ghost" disabled={working} onClick={() => act(() => onDecide(s, 'reject'))}>❌ رفض</button>
          {!editing && s.action !== 'edit' && <button className="btn small ghost" disabled={working} onClick={() => setEditing(true)}>✏️ تعديل</button>}
        </div>
      )}
    </li>
  );
}

function Pills({ ids, names, cls, empty }: { ids: string[]; names: Record<string, string>; cls: string; empty?: string }) {
  if (!ids.length) return empty ? <span className="muted small">{empty}</span> : null;
  return <span className="review-pills">{ids.map((id) => <span key={id} className={`pill ${cls}`}>{names[id] ?? id}</span>)}</span>;
}

function ItemDetails({ d, attrs }: { d: NewItemData; attrs: Record<string, string> }) {
  return (
    <details className="review-details">
      <summary>{d.category} · نعم في {d.yes.length} · أحياناً في {d.sometimes.length}{d.aliases.length ? ` · أسماء أخرى: ${d.aliases.join('، ')}` : ''}</summary>
      <div><b>نعم:</b> <Pills ids={d.yes} names={attrs} cls="yes" empty="لا شيء" /></div>
      {d.sometimes.length > 0 && <div><b>أحياناً:</b> <Pills ids={d.sometimes} names={attrs} cls="sometimes" /></div>}
      <small className="muted block">الباقي «لا».</small>
    </details>
  );
}

function QuestionDetails({ d, items }: { d: NewQuestionData; items: Record<string, string> }) {
  return (
    <details className="review-details">
      <summary>{d.label ? `الصفة: ${d.label} · ` : ''}نعم لـ {countLabel(d.yes.length, 'شيء', { oblique: true })} · أحياناً لـ {countLabel(d.sometimes.length, 'شيء', { oblique: true })}{d.variants.length ? ` · صيغ: ${d.variants.join('، ')}` : ''}</summary>
      <div><b>نعم:</b> <Pills ids={d.yes} names={items} cls="yes" empty="لا شيء" /></div>
      {d.sometimes.length > 0 && <div><b>أحياناً:</b> <Pills ids={d.sometimes} names={items} cls="sometimes" /></div>}
      <small className="muted block">الباقي «لا».</small>
    </details>
  );
}

const ANSWER = { yes: 'نعم', sometimes: 'أحياناً', no: 'لا' } as const;
const answerOf = (a: { yes: string[]; sometimes: string[] }, id: string): keyof typeof ANSWER => (a.yes.includes(id) ? 'yes' : a.sometimes.includes(id) ? 'sometimes' : 'no');

/** What a correction changes: «يؤكل: لا ← نعم» for each property that changes, and the names it adds. */
function EditDetails({ d, before, attrs }: { d: EditData; before?: { yes: string[]; sometimes: string[] }; attrs: Record<string, string> }) {
  if (!before) return <small className="muted block">الشيء لم يعد موجوداً: ارفض هذا التعديل.</small>;
  const ids = [...new Set([...before.yes, ...before.sometimes, ...d.yes, ...d.sometimes])];
  const changes = ids.map((id) => ({ id, from: answerOf(before, id), to: answerOf(d, id) })).filter((c) => c.from !== c.to);
  return (
    <div className="review-diff" data-testid="review-diff">
      {changes.map((c) => (
        <span key={c.id} className={`pill ${c.to}`}>{attrs[c.id] ?? c.id}: {ANSWER[c.from]} ← {ANSWER[c.to]}</span>
      ))}
      {d.aliases?.length ? <small className="block">أسماء أخرى تُضاف: {d.aliases.join('، ')}</small> : null}
      {!changes.length && !d.aliases?.length && <small className="muted block">لا فرق عن الموجود الآن.</small>}
    </div>
  );
}

type PromptKind = 'items' | 'questions' | 'review';
type ImportSection = 'general' | 'football' | 'artists' | 'cities' | 'cars' | 'brands';
const IMPORT_SECTIONS: ImportSection[] = ['general', 'football', 'artists', 'cities', 'cars', 'brands'];
const PROMPT_KINDS: [PromptKind, string][] = [['items', 'أشياء جديدة'], ['questions', 'أسئلة جديدة'], ['review', 'راجع إجابات أشياء موجودة']];
interface ImportReply {
  added: { new: number; merge: number; edit: number };
  waiting: number;
  decided: number;
  skipped: { what: string; reason: string }[];
  warnings: string[];
}

/**
 * Content made with any AI chat outside the panel (no Claude key needed): copy the instructions,
 * paste them in the chat, then import the file it gives back. Everything goes to the lists below.
 */
function OutsideAi({ onImported }: { onImported: (msg: string) => void }) {
  const [section, setSection] = useState<ImportSection>('general');
  const [kind, setKind] = useState<PromptKind>('items');
  const general = section === 'general';
  const [note, setNote] = useState('');
  const [copyText, setCopyText] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const copy = async () => {
    setNote('');
    const r = await api<{ text: string }>(general ? `/review/prompt?kind=${kind}` : `/review/prompt?section=${section}`);
    if (!r.ok) return setNote(r.error ?? 'تعذّر التحميل');
    try {
      await navigator.clipboard.writeText(r.text);
      setNote(general && kind === 'review' ? 'نُسخت التعليمات ✅ الصقها في المحادثة وأرفق معها ملف «📤 صدّر».' : 'نُسخت التعليمات ✅ الصقها في أي محادثة ذكاء اصطناعي، ثم استورد الملف الذي يعطيك.');
    } catch {
      setCopyText(r.text); // no clipboard (http, old browser): show it to copy by hand
    }
  };
  const download = async () => {
    setNote('');
    setBusy(true);
    const r = await api<{ file: unknown }>('/review/export');
    setBusy(false);
    if (!r.ok) return setNote(r.error ?? 'تعذّر التصدير');
    const url = URL.createObjectURL(new Blob([JSON.stringify(r.file, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `albox-content-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <details className="review-outside" data-testid="review-outside">
      <summary>📥 من ذكاء اصطناعي خارجي (ملف)</summary>
      <p className="hint small">
        استخدم أي نموذج (مثل Claude أو ChatGPT في المتصفح) بلا مفتاح ولا تكلفة هنا: انسخ التعليمات، الصقها في المحادثة،
        ثم استورد الملف الذي يعطيك. كل ما في الملف يذهب للقوائم بالأسفل بشارة «مستورد»، ولا يُضاف شيء إلا بموافقتك.
      </p>
      <div className="fb-chips review-sections" role="radiogroup" aria-label="القسم">
        {IMPORT_SECTIONS.map((id) => (
          <button key={id} role="radio" aria-checked={section === id} className={`fb-chip${section === id ? ' on' : ''}`} onClick={() => { setSection(id); setNote(''); }}>
            {SECTION_LABELS[id].icon} {SECTION_LABELS[id].title}
          </button>
        ))}
      </div>
      {!general && (
        <p className="hint small">
          يقترح النموذج أسماء {SECTION_LABELS[section].many} مع معلوماتها (البلد، سنة الميلاد، عدد السكان…)، واللعبة تحسب الإجابات منها.
          راجع المعلومات قبل الموافقة: عند الموافقة يُضاف لتبويب «{SECTION_LABELS[section].icon} {SECTION_LABELS[section].title}».
        </p>
      )}
      <div className="review-actions">
        {general && (
          <label className="review-kind">
            <span>المطلوب:</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as PromptKind)} aria-label="نوع التعليمات">
              {PROMPT_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        )}
        <button className="btn" onClick={copy} data-testid="review-copy">📋 انسخ التعليمات</button>
        <button className="btn" onClick={() => setOpen(true)} data-testid="review-import">📥 استورد</button>
        {general && <button className="btn ghost" disabled={busy} onClick={download} data-testid="review-export">📤 صدّر</button>}
      </div>
      {note && <p role="status" className="small">{note}</p>}
      {copyText && (
        <Sheet label="نسخ التعليمات">
          <h3>انسخ التعليمات</h3>
          <p className="hint small">حدّد النص كله وانسخه.</p>
          <textarea className="review-text" readOnly value={copyText} rows={12} onFocus={(e) => e.target.select()} aria-label="نص التعليمات" />
          <div className="sheet-actions"><button className="btn primary" onClick={() => setCopyText('')}>تم</button></div>
        </Sheet>
      )}
      {open && <ImportSheet section={section} onClose={(m) => { setOpen(false); if (m) onImported(m); }} />}
    </details>
  );
}

function ImportSheet({ section, onClose }: { section: ImportSection; onClose: (msg?: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [report, setReport] = useState<ImportReply | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1_000_000) return setErr('الملف أكبر من المسموح (1 ميجابايت)');
    setText(await file.text());
  };
  const send = async () => {
    setErr('');
    setBusy(true);
    const r = await api<ImportReply>('/review/import', { method: 'POST', body: JSON.stringify({ text, section }) });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? 'تعذّر الاستيراد');
    setReport(r);
  };
  const total = report ? report.added.new + report.added.merge + report.added.edit : 0;
  const summary = report
    ? [
      `أُضيف ${total} للمراجعة`,
      report.added.new ? `${report.added.new} جديد` : '',
      report.added.merge ? `${report.added.merge} دمج` : '',
      report.added.edit ? `${report.added.edit} تعديل` : '',
      report.waiting ? `${report.waiting} موجود في القائمة من قبل` : '',
      report.decided ? `${report.decided} قررت فيه من قبل` : '',
      report.skipped.length ? `واستُبعد ${report.skipped.length}` : '',
    ].filter(Boolean).join('، ')
    : '';

  return (
    <Sheet label="استيراد ملف">
      <h3>📥 استيراد ملف · {SECTION_LABELS[section].icon} {SECTION_LABELS[section].title}</h3>
      {!report ? (
        <>
          <p className="hint small">اختر ملف JSON، أو الصق رد النموذج كما هو (حتى لو كان داخل ```json).</p>
          <input type="file" accept=".json,application/json,text/plain" onChange={(e) => pick(e.target.files?.[0])} aria-label="ملف الاستيراد" />
          <textarea className="review-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder='{"items": [...]}' aria-label="نص الملف" />
          {err && <p className="error-text" role="alert">{err}</p>}
          <div className="sheet-actions">
            <button className="btn primary" disabled={busy || !text.trim()} onClick={send} data-testid="import-send">{busy ? '⏳ جارٍ الاستيراد…' : 'استورد'}</button>
            <button className="btn ghost" onClick={() => onClose()}>إلغاء</button>
          </div>
        </>
      ) : (
        <div data-testid="import-report">
          <p role="status"><b>{summary}.</b></p>
          {report.skipped.length > 0 && (
            <details open={report.skipped.length <= 10}>
              <summary>ما استُبعد ولماذا ({report.skipped.length})</summary>
              <ul className="small">{report.skipped.slice(0, 200).map((x, i) => <li key={i}>«{x.what}»: {x.reason}</li>)}</ul>
            </details>
          )}
          {report.warnings.length > 0 && (
            <details>
              <summary>ملاحظات ({report.warnings.length})</summary>
              <ul className="small">{report.warnings.slice(0, 200).map((x, i) => <li key={i}>{x}</li>)}</ul>
            </details>
          )}
          <div className="sheet-actions"><button className="btn primary" onClick={() => onClose(`${summary}.`)}>تم</button></div>
        </div>
      )}
    </Sheet>
  );
}

/**
 * Questions added after a new thing was written (or things added after a new question): it could not
 * answer them, so the owner does before approving, instead of a silent «لا».
 */
function MissingAnswers({ ids, names, kind, answers, onAnswer }: {
  ids: string[];
  names: Record<string, string>;
  kind: 'item' | 'question';
  answers: Record<string, Answer>;
  onAnswer: (id: string, a: Answer) => void;
}) {
  const left = ids.filter((id) => !answers[id]).length;
  return (
    <div className="review-missing" data-testid="review-missing">
      <p className="small">
        ⚠️ {kind === 'item' ? `أُضيف ${countLabel(ids.length, 'سؤال')} بعد كتابة هذا الشيء، فلا يعرف إجابته:` : `أُضيف ${countLabel(ids.length, 'شيء')} بعد كتابة هذا السؤال، فلا يعرف إجابته لها:`}
        {left > 0 && <b> بقي {left}</b>}
      </p>
      <ul>
        {ids.map((id) => (
          <li key={id}>
            <span>{names[id] ?? id}</span>
            <span className="review-answer" role="group" aria-label={names[id] ?? id}>
              {(['yes', 'sometimes', 'no'] as const).map((a) => (
                <button key={a} className={`pill ${a}${answers[id] === a ? ' on' : ''}`} aria-pressed={answers[id] === a} onClick={() => onAnswer(id, a)}>{ANSWER[a]}</button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
