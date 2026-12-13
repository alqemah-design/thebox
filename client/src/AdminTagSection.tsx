// Admin panel: a «tags» facts section (cars, brands). On or off, free or for subscribers, how the
// items spread over the section's groups, and each item's facts in one form built from the section's
// field list (FieldSpec): one choice, several choices, a year, and yes / partly / no for each property.
// The game works out the answers to every question from them.
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { BRAND_FIELDS_FORM, BRAND_GROUP_LABELS, FIELDS, brandGroup, type BrandFacts } from '../../src/shared/brands';
import { BODIES, CAR_FIELDS, CAR_GROUP_LABELS, CLASSES, MAKES, carGroup, type CarFacts } from '../../src/shared/cars';
import { CITY_COUNTRIES } from '../../src/shared/cities';
import { SECTION_LABELS } from '../../src/shared/sectionLabels';
import { factSection } from '../../src/shared/sections';
import type { FieldSpec } from '../../src/shared/tagFacts';
import type { Attribute, Item as AnyItem } from '../../src/shared/types';
import { api, Toggle, type Settings } from './Admin';
import { Sheet } from './AdminContent';
import { SectionSettings } from './AdminSection';
import { countLabel } from '../../src/shared/countLabel';

type Facts = Record<string, unknown> & { tags?: string[]; some?: string[] };
type Item = Omit<AnyItem, 'facts'> & { facts?: Facts };
type TagSectionId = 'cars' | 'brands';

interface TagSectionConfig {
  fields: FieldSpec[];
  groups: Record<string, string>;
  group: (f: Facts) => string;
  intro: string;
  search: string;
  add: string;
  namePlaceholder: string;
  aliasPlaceholder: string;
  /** One line under the name in the list. */
  line: (f: Facts) => string;
  /** A sensible start for a new item. */
  empty: Facts;
  /** Searched besides the names. */
  extra: (f: Facts) => string[];
}

const CONFIG: Record<TagSectionId, TagSectionConfig> = {
  cars: {
    fields: CAR_FIELDS,
    groups: CAR_GROUP_LABELS,
    group: (f) => carGroup(f as unknown as CarFacts),
    intro: 'في قسم السيارات يخبّئ كل لاعب موديل سيارة، ويسأل الباقون عن شركتها وبلدها وشكلها وفئتها ومحركها. لكل موديل معلومات قليلة، واللعبة تحسب منها إجابات كل الأسئلة. بلد الصنع يأتي من الشركة.',
    search: 'ابحث عن موديل أو شركة',
    add: 'أضف سيارة',
    namePlaceholder: 'مثلاً: لاندكروزر',
    aliasPlaceholder: 'تويوتا لاندكروزر، لاندكروز',
    line: (f) => {
      const c = f as unknown as CarFacts;
      return [MAKES[c.make]?.name.replace(/ \(.*\)$/, ''), BODIES[c.body]?.name, CLASSES[c.cls], c.to ? `${c.from}–${c.to}` : `منذ ${c.from}`].filter(Boolean).join(' · ');
    },
    empty: { make: 'toyota', body: 'sedan', cls: 'mid', size: 'mid', fuel: 'gas', from: 2000, tags: [] },
    extra: (f) => [MAKES[String(f.make)]?.name ?? '', ...(MAKES[String(f.make)]?.also ?? [])],
  },
  brands: {
    fields: BRAND_FIELDS_FORM,
    groups: BRAND_GROUP_LABELS,
    group: (f) => brandGroup(f as unknown as BrandFacts),
    intro: 'في قسم البراندات يخبّئ كل لاعب ماركة أو شركة، ويسأل الباقون عن مجالها وبلدها وسعرها وعمرها وشعارها. لكل ماركة معلومات قليلة، واللعبة تحسب منها إجابات كل الأسئلة (العمر محسوب لليوم).',
    search: 'ابحث عن ماركة',
    add: 'أضف ماركة',
    namePlaceholder: 'مثلاً: المراعي',
    aliasPlaceholder: 'almarai، مراعي',
    line: (f) => {
      const b = f as unknown as BrandFacts;
      return [CITY_COUNTRIES[b.country]?.name, (b.fields ?? []).map((x) => FIELDS[x]?.label).join('، '), `تأسست ${b.founded}`].filter(Boolean).join(' · ');
    },
    empty: { country: 'sa', fields: [], founded: 2000, tier: 'mid', tags: [] },
    extra: (f) => [CITY_COUNTRIES[String(f.country)]?.name ?? ''],
  },
};

export function TagSectionTab({ section, settings, onSaved }: { section: TagSectionId; settings: Settings; onSaved: () => void }) {
  const labels = SECTION_LABELS[section];
  const cfg = CONFIG[section];
  const [items, setItems] = useState<Item[] | null>(null);
  const [attributes, setAttributes] = useState<Attribute[]>([]);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [editing, setEditing] = useState<Item | 'new' | null>(null);

  const load = async () => {
    const res = await api<{ content: { items: Item[]; attributes: Attribute[] } }>('/content');
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setItems(res.content.items.filter((i) => i.section === section && i.facts));
    setAttributes(res.content.attributes);
  };
  useEffect(() => { load(); }, []);

  const active = (items ?? []).filter((i) => !i.disabled);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of active) { const g = cfg.group(i.facts!); c[g] = (c[g] ?? 0) + 1; }
    return c;
  }, [items]);
  const groups = Object.entries(cfg.groups).filter(([g]) => counts[g]);
  const filters: [string, string][] = [['all', 'الكل'], ...groups, ['archived', 'مؤرشفة']];
  const n = normalizeArabic(q);
  const shown = (items ?? [])
    .filter((i) => (filter === 'archived' ? i.disabled : !i.disabled && (filter === 'all' || cfg.group(i.facts!) === filter)))
    .filter((i) => !n || [i.name, ...i.aliases, ...cfg.extra(i.facts!)].some((x) => normalizeArabic(x).includes(n)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  return (
    <section className="admin-section">
      <p className="hint">{cfg.intro}</p>
      <SectionSettings section={section} settings={settings} onSaved={onSaved} onMsg={setMsg} />
      {msg && <p role="status">{msg}</p>}

      <h2>{labels.many} ({active.length})</h2>
      {!items ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          <div className="fb-split" aria-label="التوزيع">
            {groups.map(([g, label]) => {
              const pct = active.length ? Math.round(((counts[g] ?? 0) / active.length) * 100) : 0;
              return (
                <div key={g} className="fb-split-row">
                  <span>{label}</span>
                  <span className="fb-bar"><span style={{ width: `${pct}%` }} /></span>
                  <span className="fb-split-num">{counts[g] ?? 0} · {pct}٪</span>
                </div>
              );
            })}
          </div>
          <div className="fb-tools">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={cfg.search} aria-label={cfg.search} />
            <button className="btn primary" onClick={() => setEditing('new')}>➕ {cfg.add}</button>
          </div>
          <nav className="tabs sub-tabs" role="tablist" aria-label="تصفية">
            {filters.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </nav>
          <ul className="content-list" aria-label={labels.many}>
            {shown.map((i) => (
              <li key={i.id}>
                <button onClick={() => setEditing(i)} aria-label={`تعديل ${i.name}`}>
                  <span className="c-icon">{i.icon}</span>
                  <span className="c-name">{i.name}<small>{cfg.line(i.facts!)}</small></span>
                  {i.hard && <span className="tag">🔥 صعب</span>}
                  {i.disabled && <span className="tag warn">مؤرشف</span>}
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="muted center">لا توجد نتائج</li>}
          </ul>
        </>
      )}
      {editing && (
        <TagSheet
          section={section}
          item={editing === 'new' ? null : editing}
          attributes={attributes}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setMsg(text); load(); }}
        />
      )}
    </section>
  );
}

const lines = (text: string) => text.split(/[\n،,]+/).map((x) => x.trim()).filter(Boolean);
type TagValue = 'yes' | 'some' | 'no';

function TagSheet({ section, item, attributes, onClose, onSaved }: {
  section: TagSectionId; item: Item | null; attributes: Attribute[]; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const cfg = CONFIG[section];
  const one = SECTION_LABELS[section].one;
  const def = factSection(section)!;
  const [name, setName] = useState(item?.name ?? '');
  const [aliases, setAliases] = useState((item?.aliases ?? []).join('، '));
  const [f, setF] = useState<Facts>(() => ({ ...(item?.facts ?? cfg.empty) }));
  const [hard, setHard] = useState(!!item?.hard);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: string, v: unknown) => setF((x) => {
    const next = { ...x };
    if (v === undefined) delete next[key]; else next[key] = v;
    return next;
  });
  const tagValue = (t: string): TagValue => (f.tags?.includes(t) ? 'yes' : f.some?.includes(t) ? 'some' : 'no');
  const setTag = (t: string, v: TagValue) => setF((x) => ({
    ...x,
    tags: [...(x.tags ?? []).filter((y) => y !== t), ...(v === 'yes' ? [t] : [])],
    some: [...(x.some ?? []).filter((y) => y !== t), ...(v === 'some' ? [t] : [])],
  }));
  const preview = useMemo(() => {
    const clean = def.clean(f);
    if (!clean) return null;
    const label = (id: string) => attributes.find((a) => a.id === id)?.label ?? id;
    const a = def.derive(clean, new Date());
    return { yes: a.yes.map(label), some: a.sometimes.map(label) };
  }, [f, attributes]);

  const save = async (patch: { disabled?: boolean } = {}) => {
    setBusy(true);
    setErr('');
    const disabled = patch.disabled ?? !!item?.disabled;
    const res = await api<{ item: Item }>('/section/item', {
      method: 'PUT',
      body: JSON.stringify({ section, item: { id: item?.id, name, aliases: lines(aliases), facts: f, hard, disabled } }),
    });
    setBusy(false);
    if (!res.ok) return setErr(`❌ ${res.error ?? 'تعذّر الحفظ'}`);
    onSaved(patch.disabled ? `✅ أُرشف «${name}»` : patch.disabled === false ? `✅ أُعيد «${name}»` : item ? `✅ حُفظ «${name}»` : `✅ أُضيف «${name}»`);
  };

  return (
    <Sheet label={item ? `تعديل ${item.name}` : `إضافة ${one}`}>
      <h3>{item ? `تعديل ${item.name}` : `إضافة ${one}`}</h3>
      <div className="fb-form">
        <label className="field"><span>الاسم</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={cfg.namePlaceholder} aria-label={`اسم ال${one}`} /></label>
        <label className="field"><span>أسماء بديلة (يكتبها اللاعبون)</span><input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder={cfg.aliasPlaceholder} aria-label="أسماء بديلة" /></label>
        {cfg.fields.map((field) => {
          const v = f[field.key];
          if (field.kind === 'one') {
            return (
              <label key={field.key} className="field"><span>{field.label}</span>
                <select value={String(v ?? '')} onChange={(e) => set(field.key, e.target.value)} aria-label={field.label}>
                  {Object.entries(field.options ?? {}).sort((a, b) => (field.key === 'country' ? a[1].localeCompare(b[1], 'ar') : 0)).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
              </label>
            );
          }
          if (field.kind === 'year') {
            return (
              <label key={field.key} className="field"><span>{field.label}</span>
                <input type="number" inputMode="numeric" min={1800} max={new Date().getFullYear() + 1} value={v === undefined ? '' : String(v)}
                  onChange={(e) => set(field.key, e.target.value.trim() ? Number(e.target.value) : undefined)} aria-label={field.label} />
                {field.help && <small className="muted">{field.help}</small>}
              </label>
            );
          }
          if (field.kind === 'many') {
            const chosen = Array.isArray(v) ? (v as string[]) : [];
            return (
              <fieldset key={field.key} className="field">
                <legend>{field.label}</legend>
                <div className="pick-chips">
                  {Object.entries(field.options ?? {}).map(([k, label]) => (
                    <button key={k} type="button" className={`pick-chip ${chosen.includes(k) ? 'on' : ''}`} aria-pressed={chosen.includes(k)}
                      onClick={() => set(field.key, chosen.includes(k) ? chosen.filter((x) => x !== k) : [...chosen, k])}>{label}</button>
                  ))}
                </div>
              </fieldset>
            );
          }
          return (
            <fieldset key={field.key} className="field tag-grid">
              <legend>{field.label}</legend>
              {Object.entries(field.options ?? {}).map(([k, label]) => (
                <label key={k} className="tag-row">
                  <span>{label}</span>
                  <select value={tagValue(k)} onChange={(e) => setTag(k, e.target.value as TagValue)} aria-label={label}>
                    <option value="no">لا</option>
                    <option value="yes">نعم</option>
                    <option value="some">أحياناً</option>
                  </select>
                </label>
              ))}
            </fieldset>
          );
        })}
        {section === 'cars' && f.fuel === 'gas' && (
          <Toggle label="لها نسخة هجينة" help="يجيب «أحياناً» على «هل هي هجينة؟»" checked={f.hybridOption === true} onChange={(v) => set('hybridOption', v || undefined)} />
        )}
        <Toggle label={`🔥 ${one} صعب`} help="أقل شهرة: يظهر في اقتراحات «تبي تصعّبها؟» وبين الأشياء الصعبة" checked={hard} onChange={setHard} />
        {preview ? (
          <details className="fb-preview">
            <summary>اللعبة ستجيب «نعم» على {countLabel(preview.yes.length, 'سؤال', { oblique: true })}{preview.some.length ? ` و«أحياناً» على ${countLabel(preview.some.length, 'سؤال', { oblique: true })}` : ''}</summary>
            <p className="small">{preview.yes.join(' · ')}</p>
            {preview.some.length > 0 && <p className="small muted">أحياناً: {preview.some.join(' · ')}</p>}
          </details>
        ) : <p className="hint warn-text">أكمل المعلومات المطلوبة ليعمل الحفظ.</p>}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      <div className="sheet-actions">
        <button className="btn primary" disabled={busy || !name.trim()} onClick={() => save()} data-testid="tag-save">{item ? 'حفظ' : `إضافة ال${one}`}</button>
        {item && !item.disabled && <button className="btn ghost" disabled={busy} onClick={() => confirm(`أرشفة «${item.name}»؟ لن يظهر في الجولات الجديدة.`) && save({ disabled: true })}>أرشفة</button>}
        {item?.disabled && <button className="btn ghost" disabled={busy} onClick={() => save({ disabled: false })}>إرجاع</button>}
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}
