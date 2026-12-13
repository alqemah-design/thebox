// Admin panel: the cities section (the capitals of the world for now). On or off, free or for
// subscribers, how the cities spread over the continents, and each city's facts: the country (its
// continent, languages… come from the country table), population, latitude, height, sea and river.
// The game works out the answers to every question from them.
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { CITY_CONTINENTS, CITY_COUNTRIES, cityGroup, cleanCityFacts, deriveCityAnswers, flagOf, type CityFacts, type CityGroup } from '../../src/shared/cities';
import { SECTION_LABELS } from '../../src/shared/sectionLabels';
import type { Attribute, Item as AnyItem } from '../../src/shared/types';
import { api, Toggle, type Settings } from './Admin';
import { Sheet } from './AdminContent';
import { SectionSettings } from './AdminSection';
import { countLabel } from '../../src/shared/countLabel';

type Item = Omit<AnyItem, 'facts'> & { facts?: CityFacts };
type Filter = 'all' | CityGroup | 'archived';
const GROUPS: [CityGroup, string][] = [
  ['arab', '🌙 عربية'],
  ...(Object.entries(CITY_CONTINENTS) as [CityGroup, { name: string }][]).map(([id, c]): [CityGroup, string] => [id, c.name]),
];
const FILTERS: [Filter, string][] = [['all', 'الكل'], ...GROUPS, ['archived', 'مؤرشفة']];
const sortedCountries = Object.entries(CITY_COUNTRIES).sort((a, b) => Number(!a[1].region) - Number(!b[1].region) || a[1].name.localeCompare(b[1].name, 'ar'));
const people = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')} مليون` : n >= 1000 ? `${Math.round(n / 1000)} ألف` : `${n}`);

export function CitiesTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const section = 'cities';
  const labels = SECTION_LABELS[section];
  const [items, setItems] = useState<Item[] | null>(null);
  const [attributes, setAttributes] = useState<Attribute[]>([]);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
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
    for (const i of active) c[cityGroup(i.facts!)] = (c[cityGroup(i.facts!)] ?? 0) + 1;
    return c;
  }, [items]);
  const n = normalizeArabic(q);
  const shown = (items ?? [])
    .filter((i) => {
      if (filter === 'archived') return i.disabled;
      if (i.disabled) return false;
      return filter === 'all' || cityGroup(i.facts!) === filter;
    })
    .filter((i) => !n || [i.name, ...i.aliases, CITY_COUNTRIES[i.facts!.country]?.name ?? ''].some((x) => normalizeArabic(x).includes(n)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  return (
    <section className="admin-section">
      <p className="hint">
        في قسم {labels.many} يخبّئ كل لاعب عاصمة دولة، ويسأل الباقون عن قارتها ودولتها ولغتها وبحرها وعدد سكانها.
        لكل {labels.one} معلومات قليلة، واللعبة تحسب منها إجابات كل الأسئلة. القارة واللغة وغيرها تأتي من جدول الدول.
      </p>
      <SectionSettings section={section} settings={settings} onSaved={onSaved} onMsg={setMsg} />
      {msg && <p role="status">{msg}</p>}

      <h2>{labels.many} ({active.length})</h2>
      {!items ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          <div className="fb-split" aria-label="التوزيع">
            {GROUPS.map(([g, label]) => {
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
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن عاصمة أو دولة" aria-label="ابحث عن عاصمة" />
            <button className="btn primary" onClick={() => setEditing('new')}>➕ أضف عاصمة</button>
          </div>
          <nav className="tabs sub-tabs" role="tablist" aria-label="تصفية">
            {FILTERS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </nav>
          <ul className="content-list" aria-label={labels.many}>
            {shown.map((i) => {
              const f = i.facts!;
              return (
                <li key={i.id}>
                  <button onClick={() => setEditing(i)} aria-label={`تعديل ${i.name}`}>
                    <span className="c-icon">{i.icon}</span>
                    <span className="c-name">
                      {i.name}
                      <small>{CITY_COUNTRIES[f.country]?.name} · {people(f.pop)} نسمة{f.coast ? ' · على البحر' : ''}{f.river ? ' · نهر' : ''}</small>
                    </span>
                    {i.hard && <span className="tag">🔥 صعب</span>}
                    {i.disabled && <span className="tag warn">مؤرشفة</span>}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted center">لا توجد نتائج</li>}
          </ul>
        </>
      )}
      {editing && (
        <CitySheet
          city={editing === 'new' ? null : editing}
          attributes={attributes}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setMsg(text); load(); }}
        />
      )}
    </section>
  );
}

const lines = (text: string) => text.split(/[\n،,]+/).map((x) => x.trim()).filter(Boolean);
const EMPTY: CityFacts = { country: 'sa', capital: true, pop: 1_000_000, lat: 24 };

function CitySheet({ city, attributes, onClose, onSaved }: {
  city: Item | null; attributes: Attribute[]; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(city?.name ?? '');
  const [aliases, setAliases] = useState((city?.aliases ?? []).join('، '));
  const [f, setF] = useState<CityFacts>(city?.facts ?? EMPTY);
  const [hard, setHard] = useState(!!city?.hard);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<CityFacts>) => setF((x) => ({ ...x, ...patch }));
  const country = CITY_COUNTRIES[f.country];
  const preview = useMemo(() => {
    const clean = cleanCityFacts(f);
    if (!clean) return [];
    const label = (id: string) => attributes.find((a) => a.id === id)?.label ?? id;
    return deriveCityAnswers(clean).yes.map(label);
  }, [f, attributes]);

  const save = async (patch: { disabled?: boolean } = {}) => {
    setBusy(true);
    setErr('');
    const disabled = patch.disabled ?? !!city?.disabled;
    const res = await api<{ item: Item }>('/section/item', {
      method: 'PUT',
      body: JSON.stringify({ section: 'cities', item: { id: city?.id, name, aliases: lines(aliases), facts: f, hard, disabled } }),
    });
    setBusy(false);
    if (!res.ok) return setErr(`❌ ${res.error ?? 'تعذّر الحفظ'}`);
    onSaved(patch.disabled ? `✅ أُرشفت «${name}»` : patch.disabled === false ? `✅ أُعيدت «${name}»` : city ? `✅ حُفظت «${name}»` : `✅ أُضيفت «${name}»`);
  };

  return (
    <Sheet label={city ? `تعديل ${city.name}` : 'إضافة عاصمة'}>
      <h3>{city ? `تعديل ${city.name}` : 'إضافة عاصمة'}</h3>
      <div className="fb-form">
        <label className="field"><span>الاسم</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="مثلاً: الرياض" aria-label="اسم العاصمة" /></label>
        <label className="field"><span>أسماء بديلة (يكتبها اللاعبون)</span><input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="أبوظبي، بوظبي" aria-label="أسماء بديلة" /></label>
        <label className="field"><span>الدولة</span>
          <select value={f.country} onChange={(e) => set({ country: e.target.value })} aria-label="الدولة">
            {sortedCountries.map(([id, c]) => <option key={id} value={id}>{flagOf(id)} {c.name}</option>)}
          </select>
        </label>
        {country && (
          <p className="hint small">
            من جدول الدول: {CITY_CONTINENTS[country.cont].name}
            {country.region ? ' · عربية' : ''}{country.langs.length ? ` · اللغة الرسمية: ${country.langs.map((l) => ({ ar: 'العربية', en: 'الإنجليزية', fr: 'الفرنسية', es: 'الإسبانية', pt: 'البرتغالية' })[l]).join('، ')}` : ''}
            {country.island ? ' · دولة جزيرة' : ''}{country.landlocked ? ' · دولة بلا بحر' : ''}{country.eu ? ' · في الاتحاد الأوروبي' : ''}
          </p>
        )}
        <Toggle label="عاصمة الدولة" help="يجيب «نعم» على «هل هي عاصمة دولة؟»" checked={!!f.capital} onChange={(v) => set({ capital: v || undefined })} />
        <div className="fb-row">
          <label className="field"><span>عدد السكان</span>
            <input type="number" inputMode="numeric" min={100} value={f.pop || ''} onChange={(e) => set({ pop: Number(e.target.value) })} aria-label="عدد السكان" />
          </label>
          <label className="field"><span>خط العرض (جنوباً بالسالب)</span>
            <input type="number" inputMode="decimal" step="0.1" min={-90} max={90} value={f.lat} onChange={(e) => set({ lat: Number(e.target.value) })} aria-label="خط العرض" />
          </label>
        </div>
        <label className="field"><span>الارتفاع عن سطح البحر بالمتر (إن عُرف)</span>
          <input type="number" inputMode="numeric" value={f.elev ?? ''} onChange={(e) => set({ elev: e.target.value.trim() ? Number(e.target.value) : undefined })} aria-label="الارتفاع" />
        </label>
        <Toggle label="على البحر" help="تطل على بحر أو محيط أو خليج منه" checked={!!f.coast} onChange={(v) => set({ coast: v || undefined })} />
        <Toggle label="يمر بها نهر" help="نهر يمر بالمدينة أو بجانبها" checked={!!f.river} onChange={(v) => set({ river: v || undefined })} />
        <Toggle label="اسمها نفس اسم دولتها" help="مثل الكويت وجيبوتي وسنغافورة" checked={!!f.samename} onChange={(v) => set({ samename: v || undefined })} />
        <Toggle label="🔥 عاصمة صعبة" help="أقل شهرة: تظهر في اقتراحات «تبي تصعّبها؟» وبين الأشياء الصعبة" checked={hard} onChange={setHard} />
        {preview.length > 0 && (
          <details className="fb-preview">
            <summary>اللعبة ستجيب «نعم» على {countLabel(preview.length, 'سؤال', { oblique: true })}</summary>
            <p className="small">{preview.join(' · ')}</p>
          </details>
        )}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      <div className="sheet-actions">
        <button className="btn primary" disabled={busy || !name.trim()} onClick={() => save()} data-testid="city-save">{city ? 'حفظ' : 'إضافة العاصمة'}</button>
        {city && !city.disabled && <button className="btn ghost" disabled={busy} onClick={() => confirm(`أرشفة «${city.name}»؟ لن تظهر في الجولات الجديدة.`) && save({ disabled: true })}>أرشفة</button>}
        {city?.disabled && <button className="btn ghost" disabled={busy} onClick={() => save({ disabled: false })}>إرجاع العاصمة</button>}
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}
