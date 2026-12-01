// Admin panel: the football section. On or off, free or for subscribers, the 60 / 30 / 10 split
// (world / Saudi / Arab), and every player's facts (from which the game works out the answers).
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import {
  AWARDS, CLUBS, LEAGUES, NATIONS, POSITIONS, deriveAnswers, playerGroup, type AwardId, type LeagueId, type PlayerFacts, type Pos,
} from '../../src/shared/football';
import type { Draft, Suggestion } from '../../src/shared/footballAi';
import type { Attribute, Item } from '../../src/shared/types';
import { api, Field, Toggle, type Settings } from './Admin';
import { Sheet } from './AdminContent';

const TARGET = { world: 60, saudi: 30, arab: 10 } as const;
const GROUP_LABEL = { world: '🌍 عالميون', saudi: '🇸🇦 سعوديون', arab: '🌙 عرب' } as const;
type Group = keyof typeof TARGET;
type Filter = 'all' | Group | 'retired' | 'check' | 'archived';
const FILTERS: [Filter, string][] = [
  ['all', 'الكل'], ['world', 'عالميون'], ['saudi', 'سعوديون'], ['arab', 'عرب'], ['retired', 'معتزلون'], ['check', 'يحتاج تحقق'], ['archived', 'مؤرشفون'],
];

/** An active player whose facts were never checked, or not in the last six months (transfers). */
export function needsCheck(f: PlayerFacts, now = new Date()): boolean {
  if (f.retired) return false;
  if (!f.checked) return true;
  const [y, m] = f.checked.split('-').map(Number);
  return (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m) >= 6;
}

const clubName = (id?: string) => (id ? CLUBS[id]?.name ?? id : '');

export function FootballTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [attributes, setAttributes] = useState<Attribute[]>([]);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<Item | 'new' | null>(null);

  const load = async () => {
    const res = await api<{ content: { items: Item[]; attributes: Attribute[] } }>('/content');
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setItems(res.content.items.filter((i) => i.section === 'football' && i.facts));
    setAttributes(res.content.attributes);
  };
  useEffect(() => { load(); }, []);

  const saveSetting = async (patch: Partial<Settings>) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setMsg(res.ok ? '✅ تم الحفظ: يُطبَّق على الرومات خلال ثوانٍ' : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };

  const active = (items ?? []).filter((i) => !i.disabled);
  const counts = useMemo(() => {
    const c = { world: 0, saudi: 0, arab: 0 };
    for (const i of active) c[playerGroup(i.facts!)]++;
    return c;
  }, [items]);
  const n = normalizeArabic(q);
  const shown = (items ?? [])
    .filter((i) => {
      const f = i.facts!;
      if (filter === 'archived') return i.disabled;
      if (i.disabled) return false;
      if (filter === 'retired') return !!f.retired;
      if (filter === 'check') return needsCheck(f);
      if (filter !== 'all') return playerGroup(f) === filter;
      return true;
    })
    .filter((i) => !n || [i.name, ...i.aliases].some((x) => normalizeArabic(x).includes(n)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const toCheck = active.filter((i) => needsCheck(i.facts!)).length;

  return (
    <section className="admin-section">
      <p className="hint">
        في قسم كرة القدم يخبّئ كل لاعب نجم كرة قدم حالياً أو معتزلاً، ويسأل الباقون عن جنسيته وناديه ومركزه وعمره وبطولاته.
        لكل لاعب معلومات قليلة، واللعبة تحسب منها إجابات كل الأسئلة، والعمر يُحسب لليوم تلقائياً.
      </p>
      <Toggle label="قسم كرة القدم في اللعبة" help="يظهر للمضيف في اللوبي ليختار بين «أشياء عامة» و«كرة القدم»" checked={settings.footballEnabled} onChange={(v) => saveSetting({ footballEnabled: v })} />
      {settings.footballEnabled && (
        <>
          <h2>لمن القسم؟</h2>
          <div className="choice-cards" role="radiogroup" aria-label="لمن قسم كرة القدم">
            <button role="radio" aria-checked={!settings.footballPaidOnly} className={`choice-card ${!settings.footballPaidOnly ? 'on' : ''}`} onClick={() => saveSetting({ footballPaidOnly: false })}>
              <strong>🎁 مجاني للجميع</strong>
              <small>كل الرومات تستطيع اختياره</small>
            </button>
            <button role="radio" aria-checked={settings.footballPaidOnly} className={`choice-card ${settings.footballPaidOnly ? 'on' : ''}`} onClick={() => saveSetting({ footballPaidOnly: true })}>
              <strong>⭐ للمشتركين فقط</strong>
              <small>يظهر 🔒 في رومات الحسابات المجانية</small>
            </button>
          </div>
          {settings.footballPaidOnly && !settings.requireAccount && (
            <p className="hint warn-text">⚠️ «للمشتركين فقط» لا يعمل إلا عند تفعيل «إنشاء الروم يحتاج حساباً». حالياً اللعبة مفتوحة، فالقسم متاح للجميع.</p>
          )}
        </>
      )}
      {msg && <p role="status">{msg}</p>}

      <h2>اللاعبون ({active.length})</h2>
      {!items ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          <div className="fb-split" aria-label="توزيع اللاعبين">
            {(Object.keys(TARGET) as Group[]).map((g) => {
              const pct = active.length ? Math.round((counts[g] / active.length) * 100) : 0;
              return (
                <div key={g} className="fb-split-row">
                  <span>{GROUP_LABEL[g]}</span>
                  <span className="fb-bar"><span style={{ width: `${pct}%` }} /><i style={{ insetInlineStart: `${TARGET[g]}%` }} title="الهدف" /></span>
                  <span className="fb-split-num">{counts[g]} · {pct}٪ <small className="muted">(الهدف {TARGET[g]}٪)</small></span>
                </div>
              );
            })}
          </div>
          <AiHelper
            settings={settings}
            neediest={(Object.keys(TARGET) as Group[]).sort((a, b) => counts[a] / Math.max(1, active.length) - TARGET[a] / 100 - (counts[b] / Math.max(1, active.length) - TARGET[b] / 100))[0]}
            items={items}
            attributes={attributes}
            onSettings={onSaved}
            onAdded={(text) => { setMsg(text); load(); }}
          />
          {toCheck > 0 && (
            <p className="hint">🔎 {toCheck} لاعباً يلعبون حالياً لم تُراجع معلوماتهم منذ ٦ أشهر أو أكثر: تأكد من ناديهم الحالي بعد فترات الانتقالات (فلتر «يحتاج تحقق»).</p>
          )}
          <div className="fb-tools">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث عن لاعب" aria-label="ابحث عن لاعب" />
            <button className="btn primary" onClick={() => setEditing('new')}>➕ أضف لاعباً</button>
          </div>
          <nav className="tabs sub-tabs" role="tablist" aria-label="تصفية اللاعبين">
            {FILTERS.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </nav>
          <ul className="content-list" aria-label="اللاعبون">
            {shown.map((i) => {
              const f = i.facts!;
              return (
                <li key={i.id}>
                  <button onClick={() => setEditing(i)} aria-label={`تعديل ${i.name}`}>
                    <span className="c-icon">{i.icon}</span>
                    <span className="c-name">
                      {i.name}
                      <small>{POSITIONS[f.pos[0]].name} · {f.retired ? `معتزل ${f.retired}` : clubName(f.club) || 'بدون نادٍ'} · مواليد {f.born}</small>
                    </span>
                    {needsCheck(f) && !i.disabled && <span className="tag">🔎 تحقق</span>}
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
        <PlayerSheet
          player={editing === 'new' ? null : editing}
          attributes={attributes}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setMsg(text); load(); }}
        />
      )}
    </section>
  );
}

const EMPTY: PlayerFacts = { born: 1995, nation: 'sa', pos: ['fw'], clubs: [] };
const lines = (text: string) => text.split(/[\n،,]+/).map((x) => x.trim()).filter(Boolean);
const sortedClubs = Object.entries(CLUBS).sort((a, b) => a[1].name.localeCompare(b[1].name, 'ar'));
const sortedNations = Object.entries(NATIONS).sort((a, b) => a[1].name.localeCompare(b[1].name, 'ar'));

/** Add or edit one player's facts. */
export function PlayerSheet({ player, attributes, onClose, onSaved, initial, notes }: {
  player: Item | null;
  attributes: Attribute[];
  onClose: () => void;
  onSaved: (msg: string) => void;
  /** For the AI tool: facts to start from. */
  initial?: Draft;
  /** What the AI asked the owner to check (shown above the form). */
  notes?: string[];
}) {
  // With both, the AI's facts update an existing player (who keeps their name and adds aliases).
  const start = player
    ? { name: player.name, aliases: [...new Set([...player.aliases, ...(initial ? [initial.name, ...initial.aliases] : [])])].filter((a) => a !== player.name), facts: initial?.facts ?? player.facts! }
    : initial ?? { name: '', aliases: [], facts: EMPTY };
  const [name, setName] = useState(start.name);
  const [aliases, setAliases] = useState(start.aliases.join('، '));
  const [f, setF] = useState<PlayerFacts>({ ...start.facts });
  const [hard, setHard] = useState<boolean>(!!player?.hard);
  const [otherClub, setOtherClub] = useState('');
  // The current club is not in the list (typed by hand, with its league).
  const [customClub, setCustomClub] = useState<boolean>(!!start.facts.club && !CLUBS[start.facts.club]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiNotes, setAiNotes] = useState<string[]>(notes ?? []);
  const [aiBusy, setAiBusy] = useState(false);
  const set = (patch: Partial<PlayerFacts>) => setF((x) => ({ ...x, ...patch }));

  // Fill (or refresh) the form from the AI, then the owner checks it and saves.
  const fillFromAi = async () => {
    setAiBusy(true);
    setErr('');
    const res = await api<AiFacts>('/football/ai/facts', { method: 'POST', body: JSON.stringify({ name, nation: player ? f.nation : '', id: player?.id }) });
    setAiBusy(false);
    if (!res.ok) return setErr(res.error ?? 'تعذّر الجلب');
    if (res.exists && !player) return setErr(`«${res.exists.name}» موجود في اللعبة: افتحه من القائمة لتحديثه`);
    const d = res.draft!;
    if (!player) setName(d.name);
    setAliases([...new Set([...lines(aliases), ...(player ? [d.name] : []), ...d.aliases])].filter((a) => a !== (player?.name ?? d.name)).join('، '));
    setF({ ...d.facts });
    setCustomClub(!!d.facts.club && !CLUBS[d.facts.club]);
    setAiNotes([...res.warnings, ...(res.notes ? [`ملاحظة: ${res.notes}`] : [])]);
  };
  const retired = !!f.retired;
  const year = new Date().getUTCFullYear();

  const mainPos = (p: Pos) => set({ pos: [p, ...f.pos.filter((x) => x !== p)] });
  const toggleOtherPos = (p: Pos) => set({ pos: f.pos.includes(p) ? f.pos.filter((x) => x !== p) : [...f.pos, p] });
  const toggleAward = (a: AwardId) => set({ awards: f.awards?.includes(a) ? f.awards.filter((x) => x !== a) : [...(f.awards ?? []), a] });
  const toggleClub = (c: string) => set({ clubs: f.clubs.includes(c) ? f.clubs.filter((x) => x !== c) : [...f.clubs, c] });
  const addOther = () => {
    const c = otherClub.trim();
    if (c && !f.clubs.includes(c)) set({ clubs: [...f.clubs, c] });
    setOtherClub('');
  };

  // What the game will answer «نعم» to, as a preview.
  const label = (id: string) => attributes.find((a) => a.id === id)?.label ?? id;
  const preview = useMemo(() => {
    try {
      const { yes } = deriveAnswers(f);
      return yes.map(label);
    } catch {
      return [];
    }
  }, [f, attributes]);

  const save = async (patch: { disabled?: boolean } = {}) => {
    setBusy(true);
    setErr('');
    const res = await api<{ version: number }>('/football/player', {
      method: 'PUT',
      body: JSON.stringify({ player: { id: player?.id, name, aliases: lines(aliases), facts: f, hard, disabled: patch.disabled ?? !!player?.disabled } }),
    });
    setBusy(false);
    if (!res.ok) return setErr(res.error ?? 'تعذّر الحفظ');
    onSaved(`✅ ${patch.disabled ? 'أُرشف' : player ? 'حُفظ' : 'أُضيف'} «${name}»: يصل للرومات خلال ثوانٍ`);
  };

  return (
    <Sheet label={player ? `تعديل ${player.name}` : 'إضافة لاعب'}>
      <h3>{player ? `تعديل ${player.name}` : initial ? `مراجعة ${initial.name}` : 'إضافة لاعب'}</h3>
      <div className="fb-form">
        <div className="fb-ai-fill">
          <button type="button" className="btn small" disabled={aiBusy || !name.trim()} onClick={fillFromAi}>
            {aiBusy ? '⏳ جارٍ الجلب…' : player ? '🤖 حدّث المعلومات بالذكاء الاصطناعي' : '🤖 املأ المعلومات بالذكاء الاصطناعي'}
          </button>
          {!player && !name.trim() && <small className="muted">اكتب الاسم أولاً</small>}
        </div>
        {aiNotes.length > 0 && (
          <ul className="fb-warns" aria-label="ملاحظات الذكاء الاصطناعي">
            {aiNotes.map((n) => <li key={n}>⚠️ {n}</li>)}
            <li className="muted">راجع المعلومات قبل الحفظ: الذكاء الاصطناعي قد يخطئ.</li>
          </ul>
        )}
        <label className="field"><span>الاسم</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: سالم الدوسري" aria-label="اسم اللاعب" /></label>
        <label className="field"><span>أسماء بديلة (يكتبها اللاعبون)</span><input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="سالم، التورنيدو" aria-label="أسماء بديلة" /></label>
        <div className="fb-row">
          <label className="field"><span>الجنسية</span>
            <select value={f.nation} onChange={(e) => set({ nation: e.target.value })} aria-label="الجنسية">
              {sortedNations.map(([id, x]) => <option key={id} value={id}>{x.flag} {x.name}</option>)}
            </select>
          </label>
          <label className="field"><span>سنة الميلاد</span>
            <input type="number" inputMode="numeric" min={1900} max={year - 14} value={f.born} onChange={(e) => set({ born: Number(e.target.value) })} aria-label="سنة الميلاد" />
          </label>
        </div>

        <label className="field"><span>المركز الأساسي</span>
          <select value={f.pos[0]} onChange={(e) => mainPos(e.target.value as Pos)} aria-label="المركز الأساسي">
            {(Object.keys(POSITIONS) as Pos[]).map((p) => <option key={p} value={p}>{POSITIONS[p].name}</option>)}
          </select>
        </label>
        <span className="fb-label">يلعب أحياناً أيضاً في (الإجابة «أحياناً»)</span>
        <div className="fb-chips">
          {(Object.keys(POSITIONS) as Pos[]).filter((p) => p !== f.pos[0]).map((p) => (
            <button key={p} type="button" className={`fb-chip ${f.pos.includes(p) ? 'on' : ''}`} onClick={() => toggleOtherPos(p)} aria-pressed={f.pos.includes(p)}>{POSITIONS[p].name}</button>
          ))}
        </div>
        <label className="field"><span>القدم الأقوى</span>
          <select value={f.foot ?? ''} onChange={(e) => set({ foot: (e.target.value || undefined) as PlayerFacts['foot'] })} aria-label="القدم الأقوى">
            <option value="">غير معروف</option><option value="R">اليمنى</option><option value="L">اليسرى (أعسر)</option>
          </select>
        </label>

        <Toggle label="معتزل" help="اللاعب المعتزل ليس له نادٍ حالي" checked={retired} onChange={(v) => set({ retired: v ? Math.min(year, f.born + 35) : undefined, ...(v ? { club: undefined, league: undefined } : { died: undefined }) })} />
        {retired ? (
          <label className="field"><span>سنة الاعتزال</span>
            <input type="number" inputMode="numeric" min={f.born + 15} max={year} value={f.retired} onChange={(e) => set({ retired: Number(e.target.value) })} aria-label="سنة الاعتزال" />
          </label>
        ) : (
          <div className="fb-row">
            <label className="field"><span>النادي الحالي</span>
              <select value={customClub ? '__other' : f.club ?? ''} onChange={(e) => {
                const v = e.target.value;
                setCustomClub(v === '__other');
                if (v === '__other') set({ club: undefined });
                else set({ club: v || undefined, league: undefined, clubs: v && !f.clubs.includes(v) ? [...f.clubs, v] : f.clubs });
              }} aria-label="النادي الحالي">
                <option value="">بدون نادٍ</option>
                {sortedClubs.map(([id, c]) => <option key={id} value={id}>{c.name}</option>)}
                <option value="__other">نادٍ آخر…</option>
              </select>
            </label>
            {customClub && (
              <>
                <label className="field"><span>اسم النادي</span><input value={f.club ?? ''} onChange={(e) => set({ club: e.target.value || undefined })} aria-label="اسم النادي الحالي" /></label>
                <label className="field"><span>دوريه</span>
                  <select value={f.league ?? ''} onChange={(e) => set({ league: (e.target.value || undefined) as LeagueId })} aria-label="دوري النادي الحالي">
                    <option value="">غير ذلك</option>
                    {Object.entries(LEAGUES).map(([id, l]) => <option key={id} value={id}>{l.name}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>
        )}

        <span className="fb-label">كل الأندية التي لعب لها</span>
        <div className="fb-chips">
          {f.clubs.map((c) => <button key={c} type="button" className="fb-chip on" onClick={() => toggleClub(c)} aria-label={`إزالة ${clubName(c)}`}>{clubName(c)} ✕</button>)}
        </div>
        <div className="fb-row">
          <select value="" onChange={(e) => e.target.value && toggleClub(e.target.value)} aria-label="أضف نادياً من القائمة">
            <option value="">+ أضف نادياً من القائمة</option>
            {sortedClubs.filter(([id]) => !f.clubs.includes(id)).map(([id, c]) => <option key={id} value={id}>{c.name}</option>)}
          </select>
          <input value={otherClub} onChange={(e) => setOtherClub(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addOther())} placeholder="أو اكتب نادياً آخر" aria-label="نادٍ آخر" />
          <button type="button" className="btn small" onClick={addOther} disabled={!otherClub.trim()}>أضف</button>
        </div>
        <span className="fb-label">دوريات لعب فيها مع أندية ليست في القائمة</span>
        <div className="fb-chips">
          {(Object.keys(LEAGUES) as LeagueId[]).map((l) => (
            <button key={l} type="button" className={`fb-chip ${f.leagues?.includes(l) ? 'on' : ''}`} onClick={() => set({ leagues: f.leagues?.includes(l) ? f.leagues.filter((x) => x !== l) : [...(f.leagues ?? []), l] })} aria-pressed={!!f.leagues?.includes(l)}>
              {LEAGUES[l].name.replace('الدوري ', '')}
            </button>
          ))}
        </div>

        <span className="fb-label">البطولات</span>
        <div className="fb-chips">
          {(Object.keys(AWARDS) as AwardId[]).map((a) => (
            <button key={a} type="button" className={`fb-chip ${f.awards?.includes(a) ? 'on' : ''}`} onClick={() => toggleAward(a)} aria-pressed={!!f.awards?.includes(a)}>{AWARDS[a].label}</button>
          ))}
        </div>
        <Toggle label="لعب في كأس العالم" help="شارك مع منتخبه في نهائيات كأس العالم" checked={!!f.wc} onChange={(v) => set({ wc: v || undefined })} />
        <Toggle label="أصبح مدرباً" help="" checked={!!f.coach} onChange={(v) => set({ coach: v || undefined })} />
        {retired && (
          <>
            <Toggle label="توفي (رحمه الله)" help="يجيب «نعم» على «هل توفي؟»، وعمره في الأسئلة هو عمره عند وفاته" checked={!!f.died} onChange={(v) => set({ died: v ? Math.max(f.retired ?? year, year - 1) : undefined })} />
            {f.died && (
              <label className="field"><span>سنة الوفاة</span>
                <input type="number" inputMode="numeric" min={f.born + 15} max={year} value={f.died} onChange={(e) => set({ died: Number(e.target.value) })} aria-label="سنة الوفاة" />
              </label>
            )}
          </>
        )}
        <Toggle label="🔥 لاعب صعب" help="أقل شهرة: يظهر في اقتراحات «تبي تصعّبها؟» وبين الأشياء الصعبة" checked={hard} onChange={setHard} />

        {preview.length > 0 && (
          <details className="fb-preview">
            <summary>اللعبة ستجيب «نعم» على {preview.length} سؤالاً</summary>
            <p className="small">{preview.join(' · ')}</p>
          </details>
        )}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      <div className="sheet-actions">
        <button className="btn primary" disabled={busy || !name.trim()} onClick={() => save()} data-testid="player-save">{player ? 'حفظ' : 'إضافة اللاعب'}</button>
        {player && !player.disabled && <button className="btn ghost" disabled={busy} onClick={() => confirm(`أرشفة «${player.name}»؟ لن يظهر في الجولات الجديدة.`) && save({ disabled: true })}>أرشفة</button>}
        {player?.disabled && <button className="btn ghost" disabled={busy} onClick={() => save({ disabled: false })}>إرجاع اللاعب</button>}
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}

/* ---------------- The AI helper ---------------- */

interface AiFacts {
  draft: Draft | null;
  warnings: string[];
  confidence: 'high' | 'medium' | 'low';
  notes: string;
  exists: { id: string; name: string } | null;
}

type Fetched =
  | { state: 'waiting' }
  | { state: 'loading' }
  | { state: 'error'; error: string }
  | ({ state: 'ready' } & AiFacts)
  | { state: 'added' };

const COUNTS = [5, 8, 10, 15];

/** Suggest names the game lacks, then fetch the facts of the picked ones for review. */
function AiHelper({ settings, neediest, items, attributes, onSettings, onAdded }: {
  settings: Settings;
  neediest: Group;
  items: Item[];
  attributes: Attribute[];
  onSettings: () => void;
  onAdded: (msg: string) => void;
}) {
  const [group, setGroup] = useState<Group>(neediest);
  const [count, setCount] = useState(8);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [list, setList] = useState<Suggestion[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [fetched, setFetched] = useState<Record<string, Fetched>>({});
  const [review, setReview] = useState<{ name: string; draft: Draft; notes: string[]; player: Item | null } | null>(null);
  const [engineOpen, setEngineOpen] = useState(false);
  const fetching = Object.values(fetched).some((x) => x.state === 'loading' || x.state === 'waiting');
  // Not fetched yet, or failed (worth another try).
  const toFetch = (name: string) => !fetched[name] || fetched[name].state === 'error';

  const suggest = async () => {
    setBusy(true);
    setErr('');
    const res = await api<{ players: Suggestion[] }>('/football/ai/suggest', { method: 'POST', body: JSON.stringify({ group, count, hint }) });
    setBusy(false);
    if (!res.ok) return setErr(res.error ?? 'تعذّر الاقتراح');
    setList(res.players);
    setPicked(new Set(res.players.filter((p) => !p.maybe).map((p) => p.name)));
    setFetched({});
  };

  const fetchPicked = async () => {
    const names = list.filter((p) => picked.has(p.name) && toFetch(p.name)).map((p) => p.name);
    setFetched((x) => ({ ...x, ...Object.fromEntries(names.map((n) => [n, { state: 'waiting' as const }])) }));
    // One at a time: the engine's limits, and the owner can start reviewing the first ones.
    for (const n of names) {
      setFetched((x) => ({ ...x, [n]: { state: 'loading' } }));
      const nation = list.find((p) => p.name === n)?.nation ?? '';
      const res = await api<AiFacts>('/football/ai/facts', { method: 'POST', body: JSON.stringify({ name: n, nation }) });
      setFetched((x) => ({ ...x, [n]: res.ok ? { state: 'ready', draft: res.draft, warnings: res.warnings, confidence: res.confidence, notes: res.notes, exists: res.exists } : { state: 'error', error: res.error ?? 'تعذّر الجلب' } }));
    }
  };

  const approve = async (n: string, d: Draft) => {
    const res = await api('/football/player', { method: 'PUT', body: JSON.stringify({ player: { name: d.name, aliases: d.aliases, facts: d.facts } }) });
    if (!res.ok) return setFetched((x) => ({ ...x, [n]: { state: 'error', error: res.error ?? 'تعذّر الحفظ' } }));
    setFetched((x) => ({ ...x, [n]: { state: 'added' } }));
    onAdded(`✅ أُضيف «${d.name}»: يصل للرومات خلال ثوانٍ`);
  };

  const engineName = settings.footballAiEngine === 'claude' ? 'Claude' : 'Cloudflare (مجاني)';
  const pickedCount = list.filter((p) => picked.has(p.name) && toFetch(p.name)).length;

  return (
    <div className="fb-ai" aria-label="الإضافة بالذكاء الاصطناعي">
      <div className="fb-ai-head">
        <strong>🤖 أضف لاعبين بالذكاء الاصطناعي</strong>
        <button type="button" className="btn small ghost" onClick={() => setEngineOpen(true)} aria-label="إعدادات المحرك">⚙️ {engineName}</button>
      </div>
      <p className="hint">يقترح أسماء ليست في اللعبة، ثم يجلب معلومات من تختارهم، وتراجعها أنت قبل إضافتها.</p>
      <div className="fb-chips" role="radiogroup" aria-label="المجموعة">
        {(Object.keys(TARGET) as Group[]).map((g) => (
          <button key={g} type="button" role="radio" aria-checked={group === g} className={`fb-chip ${group === g ? 'on' : ''}`} onClick={() => setGroup(g)}>
            {GROUP_LABEL[g]}{g === neediest ? ' · الأقل' : ''}
          </button>
        ))}
      </div>
      <div className="fb-row">
        <input value={hint} onChange={(e) => setHint(e.target.value)} maxLength={120} placeholder="ملاحظة (اختياري): لاعبو دوري روشن الحاليون، أساطير التسعينات…" aria-label="ملاحظة للذكاء الاصطناعي" />
        <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="عدد الأسماء">
          {COUNTS.map((c) => <option key={c} value={c}>{c} أسماء</option>)}
        </select>
        <button type="button" className="btn primary" disabled={busy || fetching} onClick={suggest}>{busy ? '⏳ يفكّر…' : '✨ اقترح أسماء'}</button>
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}

      {list.length > 0 && (
        <>
          <ul className="fb-ai-list" aria-label="الأسماء المقترحة">
            {list.map((p) => {
              const x = fetched[p.name];
              return (
                <li key={p.name}>
                  <label className="fb-ai-pick">
                    <input type="checkbox" checked={picked.has(p.name)} disabled={!!x && x.state !== 'error'} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(p.name); else n.delete(p.name); return n; })} aria-label={`اختيار ${p.name}`} />
                    <span>
                      {NATIONS[p.nation]?.flag} <b>{p.name}</b> <small className="muted">· {POSITIONS[p.pos].name} · {p.active ? 'يلعب حالياً' : 'معتزل'}{p.why ? ` · ${p.why}` : ''}</small>
                      {p.maybe && <small className="warn-text"> · قد يكون موجوداً باسم «{p.maybe}»</small>}
                    </span>
                  </label>
                  {x && <FetchedRow name={p.name} x={x} onReview={(d, notes) => setReview({ name: p.name, draft: d, notes, player: null })}
                    onUpdate={(d, notes, id) => setReview({ name: p.name, draft: d, notes, player: items.find((i) => i.id === id) ?? null })}
                    onApprove={(d) => approve(p.name, d)} />}
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn" disabled={fetching || pickedCount === 0} onClick={fetchPicked}>
            {fetching ? '⏳ جارٍ جلب المعلومات…' : `📥 اجلب معلومات المختارين (${pickedCount})`}
          </button>
        </>
      )}
      {review && (
        <PlayerSheet
          player={review.player}
          initial={review.draft}
          notes={review.notes}
          attributes={attributes}
          onClose={() => setReview(null)}
          onSaved={(text) => { setFetched((x) => ({ ...x, [review.name]: { state: 'added' } })); setReview(null); onAdded(text); }}
        />
      )}
      {engineOpen && <EngineSheet settings={settings} onClose={() => setEngineOpen(false)} onSaved={() => { setEngineOpen(false); onSettings(); }} />}
    </div>
  );
}

function FetchedRow({ name, x, onReview, onUpdate, onApprove }: {
  name: string;
  x: Fetched;
  onReview: (d: Draft, notes: string[]) => void;
  onUpdate: (d: Draft, notes: string[], id: string) => void;
  onApprove: (d: Draft) => void;
}) {
  if (x.state === 'waiting') return <p className="fb-ai-state muted">بالانتظار…</p>;
  if (x.state === 'loading') return <p className="fb-ai-state">⏳ جارٍ جلب المعلومات…</p>;
  if (x.state === 'error') return <p className="fb-ai-state error-text">⚠️ {x.error}</p>;
  if (x.state === 'added') return <p className="fb-ai-state ok-text">✔ أُضيف إلى اللعبة</p>;
  const d = x.draft!;
  const f = d.facts;
  const notes = [...x.warnings, ...(x.notes ? [`ملاحظة: ${x.notes}`] : [])];
  return (
    <div className="fb-ai-state" data-testid={`draft-${name}`}>
      <small>
        {POSITIONS[f.pos[0]].name} · مواليد {f.born} · {f.retired ? `معتزل ${f.retired}` : clubName(f.club) || 'بدون نادٍ'} · {f.clubs.length} أندية{f.awards?.length ? ` · ${f.awards.length} بطولات` : ''}
      </small>
      {notes.length > 0 && <ul className="fb-warns">{notes.map((n) => <li key={n}>⚠️ {n}</li>)}</ul>}
      {x.exists ? (
        <div className="fb-ai-actions">
          <span className="warn-text">موجود في اللعبة باسم «{x.exists.name}»</span>
          <button type="button" className="btn small" onClick={() => onUpdate(d, notes, x.exists!.id)}>حدّثه بهذه المعلومات</button>
        </div>
      ) : (
        <div className="fb-ai-actions">
          <button type="button" className="btn small" onClick={() => onReview(d, notes)}>👀 راجِع</button>
          <button type="button" className="btn small primary" onClick={() => onApprove(d)}>✔ اعتمد</button>
        </div>
      )}
    </div>
  );
}

const WORKERS_MODELS: [string, string][] = [
  ['@cf/openai/gpt-oss-120b', 'GPT-OSS 120B (الافتراضي)'],
  ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Llama 3.3 70B (سريع، معلوماته أقدم)'],
  ['@cf/moonshotai/kimi-k2.6', 'Kimi K2.6 (أكبر، يستهلك الحصة أسرع)'],
  ['@cf/deepseek-ai/deepseek-v4-pro-0813', 'DeepSeek V4 Pro (أكبر، يستهلك الحصة أسرع)'],
  ['@cf/zai-org/glm-5.3', 'GLM 5.3'],
];

const CLAUDE_MODELS: [string, string][] = [
  ['claude-opus-5-5', 'Claude Opus 5.5 (الأدق، الافتراضي)'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (أرخص)'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5 (الأرخص والأسرع)'],
];

/** Which AI answers: Cloudflare's free models, or Claude with the owner's key. */
function EngineSheet({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: () => void }) {
  const [engine, setEngine] = useState(settings.footballAiEngine);
  const known = WORKERS_MODELS.some(([id]) => id === settings.footballAiModel);
  const [model, setModel] = useState(known ? settings.footballAiModel : '__other');
  const [otherModel, setOtherModel] = useState(known ? '' : settings.footballAiModel);
  const knownClaude = CLAUDE_MODELS.some(([id]) => id === settings.claudeModel);
  const [claudeModel, setClaudeModel] = useState(knownClaude ? settings.claudeModel : '__other');
  const [otherClaude, setOtherClaude] = useState(knownClaude ? '' : settings.claudeModel);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');

  const save = async (patch: Record<string, unknown> = {}) => {
    setErr('');
    const res = await api('/settings', {
      method: 'PUT',
      body: JSON.stringify({ footballAiEngine: engine, footballAiModel: model === '__other' ? otherModel : model, claudeModel: claudeModel === '__other' ? otherClaude : claudeModel, claudeApiKey: key, ...patch }),
    });
    if (!res.ok) return setErr(res.error ?? 'تعذّر الحفظ');
    onSaved();
  };

  return (
    <Sheet label="محرك الذكاء الاصطناعي">
      <h3>محرك الذكاء الاصطناعي</h3>
      <div className="choice-cards" role="radiogroup" aria-label="المحرك">
        <button type="button" role="radio" aria-checked={engine === 'workers'} className={`choice-card ${engine === 'workers' ? 'on' : ''}`} onClick={() => setEngine('workers')}>
          <strong>☁️ Cloudflare · مجاني</strong>
          <small>حصة يومية مجانية من Workers AI بدون مفتاح. معلوماته قد تكون قديمة: راجع النادي الحالي.</small>
        </button>
        <button type="button" role="radio" aria-checked={engine === 'claude'} className={`choice-card ${engine === 'claude' ? 'on' : ''}`} onClick={() => setEngine('claude')}>
          <strong>🧠 Claude · أدق</strong>
          <small>يبحث في الإنترنت عن النادي الحالي والبطولات. يحتاج مفتاح API (مدفوع حسب الاستخدام).</small>
        </button>
      </div>
      {engine === 'workers' ? (
        <Field label="النموذج" help="النماذج الأكبر أدق عادةً وتستهلك الحصة المجانية أسرع">
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="نموذج Cloudflare">
            {WORKERS_MODELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            <option value="__other">نموذج آخر…</option>
          </select>
          {model === '__other' && <input dir="ltr" value={otherModel} onChange={(e) => setOtherModel(e.target.value)} placeholder="@cf/…" aria-label="اسم النموذج" />}
        </Field>
      ) : (
        <>
          <Field label="مفتاح Claude API" help={settings.hasClaudeKey ? `محفوظ (${settings.claudeApiKey}). اتركه فارغاً للإبقاء عليه.` : 'من console.anthropic.com ← API Keys. يُحفظ في الخادم فقط ولا يصل للاعبين.'}>
            <input dir="ltr" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" aria-label="مفتاح Claude" />
          </Field>
          <Field label="نموذج Claude" help="الأدق أغلى. الرسوم على حسابك في Anthropic حسب الاستخدام">
            <select value={claudeModel} onChange={(e) => setClaudeModel(e.target.value)} aria-label="نموذج Claude">
              {CLAUDE_MODELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              <option value="__other">نموذج آخر…</option>
            </select>
            {claudeModel === '__other' && <input dir="ltr" value={otherClaude} onChange={(e) => setOtherClaude(e.target.value)} placeholder="claude-…" aria-label="اسم نموذج Claude" />}
          </Field>
        </>
      )}
      {err && <p className="error-text" role="alert">{err}</p>}
      <div className="sheet-actions">
        <button className="btn primary" onClick={() => save()} data-testid="engine-save">حفظ</button>
        {engine === 'claude' && settings.hasClaudeKey && <button className="btn ghost" onClick={() => confirm('حذف مفتاح Claude من الخادم؟') && save({ claudeApiKey: null })}>حذف المفتاح</button>}
        <button className="btn ghost" onClick={onClose}>إلغاء</button>
      </div>
    </Sheet>
  );
}
