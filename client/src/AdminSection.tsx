// Admin panel: a facts section other than football (the artists for now). On or off, free or for
// subscribers, the Arab / international split, and every artist's facts (from which the game works
// out the answers to all its questions; the age is worked out for today).
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { COUNTRIES, ROLES, artistGroup, cleanArtistFacts, deriveArtistAnswers, type ArtistFacts, type Role } from '../../src/shared/artists';
import { SECTION_LABELS } from '../../src/shared/sectionLabels';
import type { Attribute, Item as AnyItem } from '../../src/shared/types';
import { api, Toggle, type Settings } from './Admin';
import { Sheet } from './AdminContent';
import { countLabel } from '../../src/shared/countLabel';

type Item = Omit<AnyItem, 'facts'> & { facts?: ArtistFacts };
type Filter = 'all' | 'arab' | 'world' | 'dead' | 'archived';
const FILTERS: [Filter, string][] = [['all', 'الكل'], ['arab', 'عرب'], ['world', 'عالميون'], ['dead', 'متوفون'], ['archived', 'مؤرشفون']];
const GROUP_LABEL = { arab: '🌙 عرب', world: '🌍 عالميون' } as const;
const ROLE_IDS = Object.keys(ROLES) as Role[];
const sortedCountries = Object.entries(COUNTRIES).sort((a, b) => Number(!a[1].region) - Number(!b[1].region) || a[1].name.localeCompare(b[1].name, 'ar'));

/** A facts section's switch and «free / subscribers only» choice (saved in settings.sections). */
export function SectionSettings({ section, settings, onSaved, onMsg }: {
  section: 'artists' | 'cities' | 'cars' | 'brands'; settings: Settings; onSaved: () => void; onMsg: (msg: string) => void;
}) {
  const labels = SECTION_LABELS[section];
  const setting = { enabled: true, paidOnly: false, ...(settings.sections?.[section] ?? {}) };
  const saveSetting = async (patch: Partial<typeof setting>) => {
    const res = await api('/settings', { method: 'PUT', body: JSON.stringify({ sections: { [section]: patch } }) });
    onMsg(res.ok ? '✅ تم الحفظ: يُطبَّق على الغرف خلال ثوانٍ' : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };
  return (
    <>
      <Toggle label={`قسم ${labels.many} في اللعبة`} help="يظهر للمضيف في اللوبي بين الأقسام" checked={setting.enabled} onChange={(v) => saveSetting({ enabled: v })} />
      {setting.enabled && (
        <>
          <h2>لمن القسم؟</h2>
          <div className="choice-cards" role="radiogroup" aria-label={`لمن قسم ${labels.many}`}>
            <button role="radio" aria-checked={!setting.paidOnly} className={`choice-card ${!setting.paidOnly ? 'on' : ''}`} onClick={() => saveSetting({ paidOnly: false })}>
              <strong>🎁 مجاني للجميع</strong>
              <small>كل الغرف تستطيع اختياره</small>
            </button>
            <button role="radio" aria-checked={setting.paidOnly} className={`choice-card ${setting.paidOnly ? 'on' : ''}`} onClick={() => saveSetting({ paidOnly: true })}>
              <strong>⭐ للمشتركين فقط</strong>
              <small>يظهر 🔒 في غرف الحسابات المجانية</small>
            </button>
          </div>
          {setting.paidOnly && !settings.requireAccount && (
            <p className="hint warn-text">⚠️ «للمشتركين فقط» لا يعمل إلا عند تفعيل «إنشاء الغرفة يحتاج حساباً». حالياً اللعبة مفتوحة، فالقسم متاح للجميع.</p>
          )}
        </>
      )}
    </>
  );
}

export function SectionTab({ section, settings, onSaved }: { section: 'artists'; settings: Settings; onSaved: () => void }) {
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
    const c = { arab: 0, world: 0 };
    for (const i of active) c[artistGroup(i.facts!)]++;
    return c;
  }, [items]);
  const n = normalizeArabic(q);
  const shown = (items ?? [])
    .filter((i) => {
      if (filter === 'archived') return i.disabled;
      if (i.disabled) return false;
      if (filter === 'dead') return !!i.facts!.died;
      if (filter !== 'all') return artistGroup(i.facts!) === filter;
      return true;
    })
    .filter((i) => !n || [i.name, ...i.aliases].some((x) => normalizeArabic(x).includes(n)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  return (
    <section className="admin-section">
      <p className="hint">
        في قسم {labels.many} يخبّئ كل لاعب مطرباً أو ممثلاً، عربياً أو عالمياً، ويسأل الباقون عن بلده وجنسه وعمره ومهنته.
        لكل {labels.one} معلومات قليلة، واللعبة تحسب منها إجابات كل الأسئلة، والعمر يُحسب لليوم تلقائياً.
      </p>
      <SectionSettings section={section} settings={settings} onSaved={onSaved} onMsg={setMsg} />
      {msg && <p role="status">{msg}</p>}

      <h2>{labels.many} ({active.length})</h2>
      {!items ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          <div className="fb-split" aria-label="التوزيع">
            {(Object.keys(GROUP_LABEL) as (keyof typeof GROUP_LABEL)[]).map((g) => {
              const pct = active.length ? Math.round((counts[g] / active.length) * 100) : 0;
              return (
                <div key={g} className="fb-split-row">
                  <span>{GROUP_LABEL[g]}</span>
                  <span className="fb-bar"><span style={{ width: `${pct}%` }} /></span>
                  <span className="fb-split-num">{counts[g]} · {pct}٪</span>
                </div>
              );
            })}
          </div>
          <div className="fb-tools">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`ابحث عن ${labels.one}`} aria-label={`ابحث عن ${labels.one}`} />
            <button className="btn primary" onClick={() => setEditing('new')}>➕ أضف فناناً</button>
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
                      <small>{f.roles.map((r) => ROLES[r].name).join(' · ')} · {COUNTRIES[f.country]?.name} · مواليد {f.born}{f.died ? ` · توفي ${f.died}` : ''}</small>
                    </span>
                    {i.hard && <span className="tag">🔥 صعب</span>}
                    {i.disabled && <span className="tag warn">مؤرشف</span>}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted center">لا توجد نتائج</li>}
          </ul>
        </>
      )}
      {editing && (
        <ArtistSheet
          section={section}
          artist={editing === 'new' ? null : editing}
          attributes={attributes}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setMsg(text); load(); }}
        />
      )}
    </section>
  );
}

const lines = (text: string) => text.split(/[\n،,]+/).map((x) => x.trim()).filter(Boolean);
const EMPTY: ArtistFacts = { born: 1980, gender: 'm', country: 'sa', roles: ['singer'] };

function ArtistSheet({ section, artist, attributes, onClose, onSaved }: {
  section: 'artists'; artist: Item | null; attributes: Attribute[]; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const year = new Date().getFullYear();
  const [name, setName] = useState(artist?.name ?? '');
  const [aliases, setAliases] = useState((artist?.aliases ?? []).join('، '));
  const [f, setF] = useState<ArtistFacts>(artist?.facts ?? EMPTY);
  const [hard, setHard] = useState(!!artist?.hard);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<ArtistFacts>) => setF((x) => ({ ...x, ...patch }));
  const num = (s: string) => (s.trim() ? Number(s) : undefined);
  const toggleRole = (r: Role) => set({ roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] });
  const preview = useMemo(() => {
    const clean = cleanArtistFacts(f);
    if (!clean) return [];
    const label = (id: string) => attributes.find((a) => a.id === id)?.label ?? id;
    return deriveArtistAnswers(clean).yes.map(label);
  }, [f, attributes]);

  const save = async (patch: { disabled?: boolean } = {}) => {
    setBusy(true);
    setErr('');
    const disabled = patch.disabled ?? !!artist?.disabled;
    const res = await api<{ item: Item }>('/section/item', {
      method: 'PUT',
      body: JSON.stringify({ section, item: { id: artist?.id, name, aliases: lines(aliases), facts: f, hard, disabled } }),
    });
    setBusy(false);
    if (!res.ok) return setErr(`❌ ${res.error ?? 'تعذّر الحفظ'}`);
    onSaved(patch.disabled ? `✅ أُرشف «${name}»` : patch.disabled === false ? `✅ أُعيد «${name}»` : artist ? `✅ حُفظ «${name}»` : `✅ أُضيف «${name}»`);
  };

  return (
    <Sheet label={artist ? `تعديل ${artist.name}` : 'إضافة فنان'}>
      <h3>{artist ? `تعديل ${artist.name}` : 'إضافة فنان'}</h3>
      <div className="fb-form">
        <label className="field"><span>الاسم</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="مثلاً: محمد عبده" aria-label="اسم الفنان" /></label>
        <label className="field"><span>أسماء بديلة (يكتبها اللاعبون)</span><input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="فنان العرب، أبو نورة" aria-label="أسماء بديلة" /></label>
        <div className="fb-row">
          <label className="field"><span>الدولة</span>
            <select value={f.country} onChange={(e) => set({ country: e.target.value })} aria-label="الدولة">
              {sortedCountries.map(([id, c]) => <option key={id} value={id}>{c.flag} {c.name}</option>)}
            </select>
          </label>
          <label className="field"><span>الجنس</span>
            <select value={f.gender} onChange={(e) => set({ gender: e.target.value as ArtistFacts['gender'] })} aria-label="الجنس">
              <option value="m">رجل</option><option value="f">امرأة</option>
            </select>
          </label>
        </div>
        <span className="fb-label">المهنة (كل ما يُعرف به: الإجابة «نعم»)</span>
        <div className="fb-chips">
          {ROLE_IDS.map((r) => (
            <button key={r} type="button" className={`fb-chip ${f.roles.includes(r) ? 'on' : ''}`} onClick={() => toggleRole(r)} aria-pressed={f.roles.includes(r)}>{ROLES[r].name}</button>
          ))}
        </div>
        <div className="fb-row">
          <label className="field"><span>سنة الميلاد</span>
            <input type="number" inputMode="numeric" min={1880} max={year - 8} value={f.born || ''} onChange={(e) => set({ born: Number(e.target.value) })} aria-label="سنة الميلاد" />
          </label>
          <label className="field"><span>سنة البداية الفنية (إن عُرفت)</span>
            <input type="number" inputMode="numeric" min={f.born + 3} max={year} value={f.start ?? ''} onChange={(e) => set({ start: num(e.target.value) })} aria-label="سنة البداية" />
          </label>
        </div>
        <Toggle label="توفي (رحمه الله)" help="يجيب «نعم» على «هل توفي؟»، وعمره في الأسئلة هو عمره عند وفاته" checked={!!f.died} onChange={(v) => set({ died: v ? year - 1 : undefined })} />
        {f.died && (
          <label className="field"><span>سنة الوفاة</span>
            <input type="number" inputMode="numeric" min={f.born + 1} max={year} value={f.died} onChange={(e) => set({ died: Number(e.target.value) })} aria-label="سنة الوفاة" />
          </label>
        )}
        <Toggle label="كان عضواً في فرقة" help="فرقة موسيقية أو غنائية" checked={!!f.band} onChange={(v) => set({ band: v || undefined })} />
        <Toggle label="🔥 فنان صعب" help="أقل شهرة: يظهر في اقتراحات «تبي تصعّبها؟» وبين الأشياء الصعبة" checked={hard} onChange={setHard} />
        {preview.length > 0 && (
          <details className="fb-preview">
            <summary>اللعبة ستجيب «نعم» على {countLabel(preview.length, 'سؤال', { oblique: true })}</summary>
            <p className="small">{preview.join(' · ')}</p>
          </details>
        )}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      <div className="sheet-actions">
        <button className="btn primary" disabled={busy || !name.trim() || !f.roles.length} onClick={() => save()} data-testid="artist-save">{artist ? 'حفظ' : 'إضافة الفنان'}</button>
        {artist && !artist.disabled && <button className="btn ghost" disabled={busy} onClick={() => confirm(`أرشفة «${artist.name}»؟ لن يظهر في الجولات الجديدة.`) && save({ disabled: true })}>أرشفة</button>}
        {artist?.disabled && <button className="btn ghost" disabled={busy} onClick={() => save({ disabled: false })}>إرجاع الفنان</button>}
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}
