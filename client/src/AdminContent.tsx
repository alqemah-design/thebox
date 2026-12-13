// Admin panel: edit the game content (hidden items, questions, player avatars) and back it up.
// Changes are made on a draft; "save" checks them on the server and sends them to every game.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IMAGE_AVATARS, avatarLabel } from '../../src/shared/avatars';
import { Avatar } from './Avatar';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { answerFor, type ContentPack } from '../../src/shared/content';
import { CONTENT_REVISION, mergeBuiltInFixes } from '../../src/shared/builtinContent';
import { checkContent } from '../../src/shared/contentCheck';
import type { Answer, Item, Question } from '../../src/shared/types';
import { api, Field, Toggle } from './Admin';
import { countLabel } from '../../src/shared/countLabel';

/** This tab edits the everyday section; footballers have their own tab. */
const isGeneral = (x: { section?: string }) => !x.section || x.section === 'general';

/**
 * Bottom sheet for editing. Rendered at the end of <body> (outside the page layout) and locks the page
 * behind it, so nothing on the page can push, clip or scroll it on phones.
 */
export function Sheet({ label, children }: { label: string; children: ReactNode }) {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('sheet-open');
    return () => root.classList.remove('sheet-open');
  }, []);
  return createPortal(
    <div className="sheet" role="dialog" aria-modal="true" aria-label={label}>
      <div className="sheet-card">{children}</div>
    </div>,
    document.body,
  );
}

const EMOJIS = [
  '🎁', '📦', '🥄', '🍴', '🔪', '🍳', '🫖', '☕', '🍵', '🥤', '🍎', '🍌', '🍉', '🍇', '🍓', '🥭', '🍋', '🍅', '🥒', '🥕',
  '🧅', '🌽', '🍞', '🧀', '🥚', '🍯', '🍫', '🍦', '🍕', '🍔', '🐱', '🐶', '🐪', '🐟', '🐦', '🐴', '🐄', '🐑', '🐔', '🦁',
  '🐘', '🦒', '🐒', '🐰', '🐢', '🐍', '🐝', '🦋', '🦅', '🐋', '🌴', '🌹', '🌵', '🌳', '🌿', '📱', '💻', '📺', '📷', '🎧',
  '⌚', '👓', '👕', '👟', '🧣', '🧢', '💍', '👜', '👛', '🧦', '🖊️', '📖', '✂️', '📏', '📒', '🎒', '⚽', '🎈', '🪁', '🧸',
  '🚗', '🚲', '✈️', '🚢', '🚆', '🚌', '🔑', '🔨', '🕯️', '☂️', '🔦', '🔋', '🪜', '📿', '🏮', '🧴', '🧼', '🪥', '🛏️', '🪑',
  '🚪', '🪟', '💡', '🪞', '💊', '🩹', '🎾', '🔌', '🧲', '💳', '🪡', '✉️', '🧂', '🧊', '🎀', '🍼', '🌰', '⭐', '🌙', '☀️',
];

const ANSWERS: { v: Answer; label: string }[] = [
  { v: 'yes', label: 'نعم' },
  { v: 'sometimes', label: 'أحياناً' },
  { v: 'no', label: 'لا' },
];

const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
const lines = (text: string) => text.split(/[\n،,]+/).map((x) => x.trim()).filter(Boolean);

/** Set one item's answer to one property. */
function withAnswer(item: Item, attr: string, a: Answer): Item {
  const yes = item.yes.filter((x) => x !== attr);
  const sometimes = item.sometimes.filter((x) => x !== attr);
  if (a === 'yes') yes.push(attr);
  if (a === 'sometimes') sometimes.push(attr);
  return { ...item, yes, sometimes };
}

function TriState({ value, onChange, label }: { value: Answer; onChange: (a: Answer) => void; label: string }) {
  return (
    <div className="tri" role="radiogroup" aria-label={label}>
      {ANSWERS.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} className={`tri-${o.v} ${value === o.v ? 'on' : ''}`} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function EmojiPicker({ value, onChange }: { value: string; onChange: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="emoji-field">
      <div className="emoji-row">
        <span className="emoji-preview" aria-hidden>{value || '❔'}</span>
        <input value={value} maxLength={8} onChange={(e) => onChange(e.target.value.trim())} aria-label="الأيقونة" placeholder="الصق إيموجي" />
        <button type="button" className="btn small" onClick={() => setOpen((o) => !o)}>{open ? 'إغلاق' : 'اختر'}</button>
      </div>
      {open && (
        <div className="emoji-grid">
          {EMOJIS.map((e) => (
            <button type="button" key={e} onClick={() => { onChange(e); setOpen(false); }} aria-label={e}>{e}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Main content tab ---------------- */

export function ContentTab() {
  const [saved, setSaved] = useState<ContentPack | null>(null);
  const [draft, setDraft] = useState<ContentPack | null>(null);
  const [sub, setSub] = useState<'items' | 'questions' | 'avatars' | 'backup'>('items');
  const [msg, setMsg] = useState('');
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await api<{ content: ContentPack }>('/content');
    if (res.ok) {
      setSaved(res.content);
      setDraft(res.content);
    } else setMsg(`❌ ${res.error}`);
  };
  useEffect(() => { load(); }, []);

  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);
  const report = useMemo(() => (draft ? checkContent(draft) : { errors: [], warnings: [] }), [draft]);

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [dirty]);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setServerErrors([]);
    const res = await api<{ version: number; warnings: string[]; errors?: string[] }>('/content', { method: 'PUT', body: JSON.stringify({ content: draft }) });
    setBusy(false);
    if (!res.ok) {
      setServerErrors((res as { errors?: string[] }).errors ?? []);
      return setMsg(`❌ ${res.error}`);
    }
    setMsg(`✅ حُفظ المحتوى (النسخة ${res.version}) ويصل لكل الأجهزة خلال ثوانٍ`);
    await load();
  };

  if (!draft) return <p className="muted">جارٍ تحميل المحتوى…</p>;
  const set = (p: Partial<ContentPack>) => setDraft({ ...draft, ...p });
  // Content saved before the latest corrections of the built-in answers: offer to merge them.
  const fixesWaiting = (draft.baseRevision ?? 1) < CONTENT_REVISION;
  const mergeFixes = () => {
    const { pack, changed, addedQuestions, addedItems, skippedItems, ownItems } = mergeBuiltInFixes(draft);
    setDraft(pack);
    const parts = [
      addedQuestions ? `أُضيف ${countLabel(addedQuestions, 'سؤال')}` : '',
      addedItems ? `و${countLabel(addedItems, 'شيء')}` : '',
      changed.length ? `وحُدّثت إجابات ${countLabel(changed.length, 'شيء', { oblique: true })}` : '',
    ].filter(Boolean).join(' ').replace(/^و/, '');
    const skipped = skippedItems.length ? ` لم تُضف (اسمها مستخدم في أشياء عندك): ${skippedItems.join('، ')}.` : '';
    setMsg(`🛠️ ${parts || 'لا يوجد ما يحتاج تحديثاً'}. راجعها ثم اضغط «حفظ ونشر للاعبين».${skipped}${
      ownItems ? ` الأشياء التي أضفتها بنفسك (${ownItems}) إجابتها «لا» على الأسئلة الجديدة: عدّلها من «الأشياء المخفية» إن لزم.` : ''}`);
  };

  return (
    <section className="admin-section">
      {fixesWaiting && (
        <div className="fixes-banner" data-testid="content-fixes">
          <strong>🛠️ أشياء وأسئلة جديدة وتصحيحات للمحتوى الأصلي</strong>
          <small>
            أُضيف 100 شيء جديد للإخفاء (حيوانات، فواكه وخضار، أكلات مثل الكبسة واللقيمات، ملابس مثل البشت والعقال، أجهزة،
            ألعاب…) و100 سؤال جديد (الألوان، الملمس، الطعم، المادة والشكل والحجم، الاستخدام، الأماكن، ومن يستخدمه) مع
            إجاباتها، وصُحّحت إجابات قديمة.
            محتواك المحفوظ أقدم منها. الدمج يضيفها ويحدّث الإجابات، ويبقي أسماءك وأيقوناتك والأشياء والأسئلة التي أضفتها.
          </small>
          <button className="btn small primary" onClick={mergeFixes}>دمج التحديثات</button>
        </div>
      )}
      <nav className="tabs sub-tabs" role="tablist" aria-label="أقسام المحتوى">
        {([['items', `الأشياء المخفية (${draft.items.filter((i) => !i.disabled && isGeneral(i)).length})`], ['questions', `الأسئلة (${draft.questions.filter((q) => !q.disabled && isGeneral(q)).length})`], ['avatars', 'أيقونات اللاعبين'], ['backup', 'نسخ احتياطي']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={sub === k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{label}</button>
        ))}
      </nav>

      {sub === 'items' && <ItemsEditor pack={draft} onChange={set} />}
      {sub === 'questions' && <QuestionsEditor pack={draft} onChange={set} />}
      {sub === 'avatars' && <AvatarsEditor pack={draft} onChange={set} />}
      {sub === 'backup' && <BackupPanel pack={draft} onImport={(p) => { setDraft({ ...p, version: draft.version }); setMsg('تم الاستيراد كمسودة. راجعها ثم اضغط «حفظ ونشر».'); }} onReset={load} />}

      <div className="save-bar content-save">
        {(report.errors.length > 0 || serverErrors.length > 0) && (
          <details className="report errors" open>
            <summary>❌ {new Set([...report.errors, ...serverErrors]).size} خطأ يمنع الحفظ</summary>
            <ul>{[...new Set([...report.errors, ...serverErrors])].slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul>
          </details>
        )}
        {report.warnings.length > 0 && (
          <details className="report warnings">
            <summary>⚠️ {report.warnings.length} ملاحظة (لا تمنع الحفظ)</summary>
            <ul>{report.warnings.slice(0, 20).map((w) => <li key={w}>{w}</li>)}</ul>
          </details>
        )}
        <div className="row-start">
          <button className="btn primary" disabled={!dirty || busy || report.errors.length > 0} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ ونشر للاعبين'}</button>
          {dirty && <button className="btn ghost" onClick={() => { setDraft(saved); setMsg(''); setServerErrors([]); }}>تراجع عن التعديلات</button>}
          {!dirty && !msg && <span className="muted small">لا توجد تعديلات غير محفوظة</span>}
          {msg && <span role="status">{msg}</span>}
        </div>
      </div>
    </section>
  );
}

/* ---------------- Items ---------------- */

function ItemsEditor({ pack, onChange }: { pack: ContentPack; onChange: (p: Partial<ContentPack>) => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [isNew, setIsNew] = useState(false);
  const categories = useMemo(() => [...new Set(pack.items.filter(isGeneral).map((i) => i.category))], [pack.items]);
  const n = normalizeArabic(q);
  const shown = pack.items.filter((i) =>
    isGeneral(i) &&
    (archived ? i.disabled : !i.disabled) &&
    (!cat || i.category === cat) &&
    (!n || [i.name, ...i.aliases].some((x) => normalizeArabic(x).includes(n))),
  );

  const put = (item: Item) => {
    const exists = pack.items.some((i) => i.id === item.id);
    onChange({ items: exists ? pack.items.map((i) => (i.id === item.id ? item : i)) : [...pack.items, item] });
    setEditing(null);
  };

  return (
    <>
      <div className="content-toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم الشيء" aria-label="بحث في الأشياء" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="التصنيف">
          <option value="">كل التصنيفات</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button className="btn primary" onClick={() => {
          setIsNew(true);
          setEditing({ id: newId('item'), name: '', aliases: [], icon: '🎁', category: cat || categories[0] || 'متفرقات', yes: [], sometimes: [] });
        }}>+ إضافة شيء</button>
      </div>
      <label className="inline-toggle"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> عرض المحذوفة</label>
      <ul className="content-list" aria-label="الأشياء">
        {shown.map((i) => (
          <li key={i.id}>
            <button onClick={() => { setIsNew(false); setEditing(i); }} aria-label={`تعديل ${i.name}`}>
              <span className="c-icon">{i.icon}</span>
              <span className="c-name">{i.name}<small>{i.category}{i.aliases.length ? ` · ${i.aliases.slice(0, 3).join('، ')}` : ''}</small></span>
              {i.hard && <span className="tag">🔥 صعب</span>}
              {i.disabled && <span className="tag warn">محذوف</span>}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="muted center">لا توجد نتائج</li>}
      </ul>
      {editing && (
        <ItemSheet
          key={editing.id}
          item={editing}
          isNew={isNew}
          pack={pack}
          categories={categories}
          onSave={put}
          onCancel={() => setEditing(null)}
        />
      )}
    </>
  );
}

function ItemSheet({ item, isNew, pack, categories, onSave, onCancel }: {
  item: Item; isNew: boolean; pack: ContentPack; categories: string[]; onSave: (i: Item) => void; onCancel: () => void;
}) {
  const [f, setF] = useState(item);
  const [aliases, setAliases] = useState(item.aliases.join('، '));
  const [filter, setFilter] = useState('');
  const questionFor = (attr: string) => pack.questions.find((q) => q.attr === attr && !q.disabled)?.text;
  const attrs = pack.attributes.filter((a) => isGeneral(a) && (!filter || a.label.includes(filter) || (questionFor(a.id) ?? '').includes(filter)));
  const done = (patch: Partial<Item> = {}) => onSave({ ...f, aliases: lines(aliases), ...patch });

  return (
    <Sheet label={isNew ? 'إضافة شيء' : `تعديل ${item.name}`}>
        <h3>{isNew ? 'إضافة شيء جديد' : `تعديل «${item.name}»`}</h3>
        <Field label="الأيقونة" help="إيموجي يظهر للاعبين مع اسم الشيء">
          <EmojiPicker value={f.icon} onChange={(icon) => setF({ ...f, icon })} />
        </Field>
        <Field label="الاسم" help="كما يظهر للاعبين">
          <input value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="الاسم" />
        </Field>
        <Field label="أسماء أخرى يكتبها اللاعبون" help="مفصولة بفاصلة: إملاء مختلف، لهجات، أسماء محلية">
          <textarea rows={2} value={aliases} onChange={(e) => setAliases(e.target.value)} aria-label="أسماء أخرى" />
        </Field>
        <Field label="التصنيف" help="اختر تصنيفاً موجوداً أو اكتب تصنيفاً جديداً">
          <input list="categories" value={f.category} maxLength={30} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="التصنيف" />
          <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Toggle label="شيء صعب 🔥" help="يظهر ضمن «تبي تصعّبها؟» (ويمكن جعله للمشتركين فقط)" checked={!!f.hard} onChange={(v) => setF({ ...f, hard: v || undefined })} />

        <h4>إجابات هذا الشيء على الأسئلة</h4>
        <p className="muted small">هذه الإجابات تظهر فوق صندوقه عند كل سؤال. الافتراضي «لا».</p>
        <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="ابحث في الأسئلة" aria-label="بحث في الأسئلة" />
        <ul className="answer-grid">
          {attrs.map((a) => (
            <li key={a.id}>
              <span>{questionFor(a.id) ?? a.label}{!questionFor(a.id) && <small> (بدون سؤال مفعّل)</small>}</span>
              <TriState label={a.label} value={answerFor(f, a.id)} onChange={(v) => setF(withAnswer(f, a.id, v))} />
            </li>
          ))}
        </ul>

        <div className="sheet-actions">
          <button className="btn primary" onClick={() => done()} disabled={!f.name.trim() || !f.icon}>تم</button>
          {!isNew && !f.disabled && (
            <button className="btn danger" onClick={() => confirm(`حذف «${f.name}»؟ سيختفي من اللعبة، ويمكن استرجاعه من «عرض المحذوفة».`) && done({ disabled: true })}>حذف</button>
          )}
          {!isNew && f.disabled && <button className="btn" onClick={() => done({ disabled: undefined })}>استرجاع</button>}
          <button className="btn ghost" onClick={onCancel}>إلغاء</button>
        </div>
    </Sheet>
  );
}

/* ---------------- Questions ---------------- */

function QuestionsEditor({ pack, onChange }: { pack: ContentPack; onChange: (p: Partial<ContentPack>) => void }) {
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<{ question: Question; label: string; isNew: boolean } | null>(null);
  const label = (attr: string) => pack.attributes.find((a) => a.id === attr)?.label ?? attr;
  const n = normalizeArabic(q);
  const shown = pack.questions.filter((x) =>
    isGeneral(x) && (archived ? x.disabled : !x.disabled) && (!n || [x.text, ...x.variants].some((v) => normalizeArabic(v).includes(n))),
  );

  const put = (question: Question, newLabel: string, items: Item[]) => {
    const exists = pack.questions.some((x) => x.id === question.id);
    const attributes = pack.attributes.some((a) => a.id === question.attr)
      ? pack.attributes.map((a) => (a.id === question.attr ? { ...a, label: newLabel } : a))
      : [...pack.attributes, { id: question.attr, label: newLabel }];
    onChange({
      attributes,
      items,
      questions: exists ? pack.questions.map((x) => (x.id === question.id ? question : x)) : [...pack.questions, question],
    });
    setEditing(null);
  };

  return (
    <>
      <div className="content-toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في الأسئلة وصياغاتها" aria-label="بحث في الأسئلة" />
        <button className="btn primary" onClick={() => {
          const id = Date.now().toString(36);
          setEditing({ question: { id: `q_${id}`, text: 'هل ', attr: `a_${id}`, variants: [] }, label: '', isNew: true });
        }}>+ إضافة سؤال</button>
      </div>
      <label className="inline-toggle"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> عرض المحذوفة</label>
      <ul className="content-list" aria-label="الأسئلة">
        {shown.map((x) => {
          const yes = pack.items.filter((i) => !i.disabled && answerFor(i, x.attr) !== 'no').length;
          return (
            <li key={x.id}>
              <button onClick={() => setEditing({ question: x, label: label(x.attr), isNew: false })} aria-label={`تعديل ${x.text}`}>
                <span className="c-icon">❓</span>
                <span className="c-name">{x.text}<small>{label(x.attr)} · {x.variants.length} صياغة · نعم/أحياناً لـ {yes} شيئاً</small></span>
                {x.disabled && <span className="tag warn">محذوف</span>}
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="muted center">لا توجد نتائج</li>}
      </ul>
      {editing && <QuestionSheet key={editing.question.id} {...editing} pack={pack} onSave={put} onCancel={() => setEditing(null)} />}
    </>
  );
}

function QuestionSheet({ question, label, isNew, pack, onSave, onCancel }: {
  question: Question; label: string; isNew: boolean; pack: ContentPack;
  onSave: (q: Question, label: string, items: Item[]) => void; onCancel: () => void;
}) {
  const [f, setF] = useState(question);
  const [lab, setLab] = useState(label);
  const [variants, setVariants] = useState(question.variants.join('\n'));
  const [items, setItems] = useState(pack.items);
  const [filter, setFilter] = useState('');
  const n = normalizeArabic(filter);
  const shown = items.filter((i) => !i.disabled && isGeneral(i) && (!n || normalizeArabic(i.name).includes(n)));
  const done = (patch: Partial<Question> = {}) => onSave({ ...f, variants: variants.split('\n').map((v) => v.trim()).filter(Boolean), ...patch }, lab.trim(), items);
  const setAll = (a: Answer) => setItems(items.map((i) => (i.disabled || !isGeneral(i) ? i : withAnswer(i, f.attr, a))));

  return (
    <Sheet label={isNew ? 'إضافة سؤال' : 'تعديل سؤال'}>
        <h3>{isNew ? 'إضافة سؤال جديد' : 'تعديل السؤال'}</h3>
        <Field label="نص السؤال" help="كما يظهر للاعبين، مثل: هل له رائحة؟">
          <input value={f.text} maxLength={120} onChange={(e) => setF({ ...f, text: e.target.value })} aria-label="نص السؤال" />
        </Field>
        <Field label="اسم مختصر" help="يظهر على شارات الإجابة تحت الصناديق، مثل: له رائحة">
          <input value={lab} maxLength={40} onChange={(e) => setLab(e.target.value)} aria-label="اسم مختصر" />
        </Field>
        <Field label="صياغات بديلة يكتبها اللاعبون" help="سطر لكل صياغة. كلما زادت، فهمت اللعبة الأسئلة المكتوبة بلهجات مختلفة أفضل">
          <textarea rows={4} value={variants} onChange={(e) => setVariants(e.target.value)} aria-label="صياغات بديلة" />
        </Field>

        <h4>إجابة كل شيء على هذا السؤال</h4>
        <div className="row-start">
          <span className="muted small">تعيين الكل:</span>
          <button type="button" className="btn small" onClick={() => setAll('no')}>لا</button>
          <button type="button" className="btn small" onClick={() => setAll('yes')}>نعم</button>
        </div>
        <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="ابحث عن شيء" aria-label="بحث عن شيء" />
        <ul className="answer-grid">
          {shown.map((i) => (
            <li key={i.id}>
              <span>{i.icon} {i.name}</span>
              <TriState label={i.name} value={answerFor(i, f.attr)} onChange={(v) => setItems(items.map((x) => (x.id === i.id ? withAnswer(x, f.attr, v) : x)))} />
            </li>
          ))}
        </ul>

        <div className="sheet-actions">
          <button className="btn primary" onClick={() => done()} disabled={!f.text.trim() || !lab.trim()}>تم</button>
          {!isNew && !f.disabled && <button className="btn danger" onClick={() => confirm('حذف هذا السؤال؟ لن يُعرض على اللاعبين، ويمكن استرجاعه.') && done({ disabled: true })}>حذف</button>}
          {!isNew && f.disabled && <button className="btn" onClick={() => done({ disabled: undefined })}>استرجاع</button>}
          <button className="btn ghost" onClick={onCancel}>إلغاء</button>
        </div>
    </Sheet>
  );
}

/* ---------------- Avatars ---------------- */

function AvatarsEditor({ pack, onChange }: { pack: ContentPack; onChange: (p: Partial<ContentPack>) => void }) {
  const [add, setAdd] = useState('');
  const addOne = (e: string) => {
    const v = e.trim();
    if (v && !pack.avatars.includes(v)) onChange({ avatars: [...pack.avatars, v] });
    setAdd('');
  };
  return (
    <>
      <p className="hint">الأيقونات التي يختار منها اللاعب صورته. اضغط ✕ للحذف (4 أيقونات على الأقل).</p>
      <div className="avatar-edit">
        {pack.avatars.map((a) => (
          <span key={a} className="avatar-chip">
            <Avatar a={a} size={56} />
            <button onClick={() => onChange({ avatars: pack.avatars.filter((x) => x !== a) })} aria-label={`حذف ${avatarLabel(a)}`}>✕</button>
          </span>
        ))}
      </div>
      {Object.keys(IMAGE_AVATARS).some((a) => !pack.avatars.includes(a)) && (
        <>
          <p className="hint">شخصيات محذوفة، اضغط لإرجاعها:</p>
          <div className="avatar-edit">
            {Object.keys(IMAGE_AVATARS).filter((a) => !pack.avatars.includes(a)).map((a) => (
              <button key={a} className="avatar-chip add" onClick={() => onChange({ avatars: [...pack.avatars, a] })} aria-label={`إرجاع ${avatarLabel(a)}`}>
                <Avatar a={a} size={56} /> ＋
              </button>
            ))}
          </div>
        </>
      )}
      <p className="hint">أو أضف إيموجي:</p>
      <div className="row-start">
        <EmojiPicker value={add} onChange={setAdd} />
        <button className="btn primary" onClick={() => addOne(add)} disabled={!add}>إضافة</button>
      </div>
    </>
  );
}

/* ---------------- Backup ---------------- */

function BackupPanel({ pack, onImport, onReset }: { pack: ContentPack; onImport: (p: ContentPack) => void; onReset: () => void }) {
  const [msg, setMsg] = useState('');
  const download = () => {
    const blob = new Blob([JSON.stringify(pack, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `albox-content-v${pack.version}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const upload = async (file: File) => {
    try {
      const p = JSON.parse(await file.text()) as ContentPack;
      if (!Array.isArray(p.items) || !Array.isArray(p.questions) || !Array.isArray(p.attributes)) throw new Error();
      onImport({ ...p, avatars: Array.isArray(p.avatars) ? p.avatars : pack.avatars });
    } catch {
      setMsg('❌ الملف ليس نسخة محتوى صالحة');
    }
  };
  const reset = async () => {
    if (!confirm('استرجاع المحتوى الأصلي للعبة؟ ستُستبدل كل تعديلاتك (صدّر نسخة احتياطية أولاً).')) return;
    const res = await api<{ version: number }>('/content/reset', { method: 'POST' });
    setMsg(res.ok ? `✅ رجع المحتوى الأصلي (النسخة ${res.version})` : `❌ ${res.error}`);
    onReset();
  };
  return (
    <div className="backup">
      <div className="setting">
        <span className="setting-text"><strong>تصدير المحتوى</strong><small>ملف JSON فيه كل الأشياء والأسئلة والأيقونات. احتفظ به قبل أي تعديل كبير.</small></span>
        <button className="btn" onClick={download}>⬇️ تنزيل نسخة احتياطية</button>
      </div>
      <div className="setting">
        <span className="setting-text"><strong>استيراد محتوى</strong><small>يُحمَّل كمسودة؛ لا يصل للاعبين حتى تضغط «حفظ ونشر».</small></span>
        <input type="file" accept="application/json,.json" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} aria-label="ملف المحتوى" />
      </div>
      <div className="setting">
        <span className="setting-text"><strong>المحتوى الأصلي</strong><small>يرجع الأشياء والأسئلة والأيقونات كما جاءت مع اللعبة.</small></span>
        <button className="btn danger" onClick={reset}>استرجاع المحتوى الأصلي</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </div>
  );
}
