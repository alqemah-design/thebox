// «🤖 الاقتراحات»: what players typed and the game did not know, sorted by Claude into new things / questions
// and other names / wordings of existing ones, plus ideas Claude suggests. The owner approves or rejects each one.
import { useEffect, useRef, useState } from 'react';
import type { MergeData, NewItemData, NewQuestionData, Suggestion, SuggestionStatus } from '../../src/shared/contentReview';
import { api, type Settings } from './Admin';
import { AiCheckSettings } from './AdminFootball';

interface ReviewData {
  suggestions: Suggestion[];
  counts: Record<SuggestionStatus, number>;
  terms: { item: number; question: number };
  targets: Record<string, string>;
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
    setBusy('');
    setMsg(added ? `تمت إضافة ${added} اقتراحاً للمراجعة${sorted ? ` من ${sorted} نصاً` : ''}.` : sorted ? `فُرز ${sorted} نصاً، ولا جديد فيها.` : 'لا جديد.');
    if (status !== 'pending') setStatus('pending');
    else await load('pending');
  };

  const decide = async (s: Suggestion, decision: 'approve' | 'reject') => {
    setErr('');
    const r = await api<{ warnings?: string[] }>('/review/decide', { method: 'POST', body: JSON.stringify({ id: s.id, decision }) });
    if (!r.ok) return setErr(r.error ?? 'تعذّر الحفظ');
    setMsg(decision === 'approve' ? `أُضيف «${title(s)}» للعبة ✅` : `رُفض «${title(s)}»`);
    await load();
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
  const waiting = (data?.terms.item ?? 0) + (data?.terms.question ?? 0);
  return (
    <div className="review" data-testid="review">
      <h2>🤖 اقتراحات المحتوى</h2>
      <p className="hint">
        تجمع اللعبة ما يكتبه اللاعبون ولا تعرفه: الأشياء في الإخفاء والتخمين، والأشياء والأسئلة في اللعب الحر (بدون أسماء أو أكواد رومات).
        يفرزها Claude: الجديد يذهب لقائمة «جديد» مع إجاباته، وما هو اسم آخر أو صياغة أخرى لشيء أو سؤال موجود يذهب لقائمة «دمج»، والكلام الشخصي أو العشوائي يُستبعد.
        لا يُضاف شيء للعبة إلا بموافقتك.
      </p>
      <div className="review-tools">
        <AiCheckSettings settings={settings} onSaved={() => { onSaved(); void load(); }} label="إعدادات Claude"
          hint="يستخدمه هذا القسم لفرز ما كتبه اللاعبون واقتراح أشياء وأسئلة جديدة مع إجاباتها، ويستخدمه قسم كرة القدم للتحقق من اللاعبين. يحتاج مفتاح API مدفوعاً حسب الاستخدام." />
      </div>
      {data && !data.aiReady && <p className="warn" role="note">فعّل Claude وأضف مفتاحه من «⚙️ إعدادات Claude» لتعمل الأزرار.</p>}
      <div className="review-actions">
        <button className="btn primary" disabled={!!busy || !data?.aiReady || waiting === 0} onClick={() => run(false)} data-testid="review-run">
          🔎 حلّل ما كتبه اللاعبون ({waiting})
        </button>
        <button className="btn" disabled={!!busy || !data?.aiReady} onClick={() => run(true)} data-testid="review-generate">
          ✨ افحص المحتوى واقترح إضافات
        </button>
        {busy && <button className="btn ghost small" onClick={() => (stop.current = true)}>إيقاف</button>}
      </div>
      {data && waiting > 0 && <p className="muted small">بانتظار الفرز: {data.terms.item} شيء و{data.terms.question} سؤال.</p>}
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
  return s.kind === 'item' ? (s.data as NewItemData).name : (s.data as NewQuestionData).text;
}

function Section({ title: heading, hint, list, data, onDecide, onEdit, testid }: {
  title: string;
  hint: string;
  list: Suggestion[];
  data: ReviewData;
  onDecide: (s: Suggestion, d: 'approve' | 'reject') => void;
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
  onDecide: (s: Suggestion, d: 'approve' | 'reject') => void;
  onEdit: (s: Suggestion, text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(title(s));
  const [working, setWorking] = useState(false);
  const d = s.data as Partial<NewItemData & NewQuestionData & MergeData>;
  const pending = s.status === 'pending';
  const waiting = s.action === 'new' && d.pending;
  const act = async (fn: () => Promise<void> | void) => {
    setWorking(true);
    try { await fn(); } finally { setWorking(false); }
  };
  const kindLabel = s.kind === 'item' ? 'شيء' : 'سؤال';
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
          {kindLabel} · {s.origin === 'players' ? `كتبه اللاعبون${s.count > 1 ? ` ${s.count} مرات` : ''}` : 'اقتراح Claude'}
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
      ) : null}
      {pending && (
        <div className="unmatched-actions">
          <button className="btn small primary" disabled={working || !!waiting} onClick={() => act(() => onDecide(s, 'approve'))}>✅ موافقة</button>
          <button className="btn small ghost" disabled={working} onClick={() => act(() => onDecide(s, 'reject'))}>❌ رفض</button>
          {!editing && <button className="btn small ghost" disabled={working} onClick={() => setEditing(true)}>✏️ تعديل</button>}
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
      <summary>{d.label ? `الصفة: ${d.label} · ` : ''}نعم لـ {d.yes.length} شيء · أحياناً لـ {d.sometimes.length}{d.variants.length ? ` · صيغ: ${d.variants.join('، ')}` : ''}</summary>
      <div><b>نعم:</b> <Pills ids={d.yes} names={items} cls="yes" empty="لا شيء" /></div>
      {d.sometimes.length > 0 && <div><b>أحياناً:</b> <Pills ids={d.sometimes} names={items} cls="sometimes" /></div>}
      <small className="muted block">الباقي «لا».</small>
    </details>
  );
}
