// Admin panel: the football section. On or off, free or for subscribers, the 60 / 30 / 10 split
// (world / Saudi / Arab), and every player's facts (from which the game works out the answers).
import { useEffect, useMemo, useState } from 'react';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import {
  AWARDS, CLUBS, LEAGUES, NATIONS, POSITIONS, deriveAnswers, playerGroup, type AwardId, type LeagueId, type PlayerFacts, type Pos,
} from '../../src/shared/football';
import { findPlayer, footballNames, type Draft } from '../../src/shared/footballAi';
import type { ContentPack } from '../../src/shared/content';
import type { WikidataCheck } from '../../src/shared/wikidata';
import type { Attribute, Item as AnyItem } from '../../src/shared/types';
/** A football item: its facts are a player's. */
type Item = Omit<AnyItem, 'facts'> & { facts?: PlayerFacts };
import { api, Field, Toggle, type Settings } from './Admin';
import { Sheet } from './AdminContent';
import { countLabel } from '../../src/shared/countLabel';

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
    setMsg(res.ok ? '✅ تم الحفظ: يُطبَّق على الغرف خلال ثوانٍ' : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };

  const active = (items ?? []).filter((i) => !i.disabled);
  const canAi = settings.footballAiEngine === 'claude' && settings.hasClaudeKey;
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
      <Toggle label="قسم اللاعبين في اللعبة" help="يظهر للمضيف في اللوبي ليختار بين «عام» و«لاعبين» و«فنانين»" checked={settings.footballEnabled} onChange={(v) => saveSetting({ footballEnabled: v })} />
      {settings.footballEnabled && (
        <>
          <h2>لمن القسم؟</h2>
          <div className="choice-cards" role="radiogroup" aria-label="لمن قسم كرة القدم">
            <button role="radio" aria-checked={!settings.footballPaidOnly} className={`choice-card ${!settings.footballPaidOnly ? 'on' : ''}`} onClick={() => saveSetting({ footballPaidOnly: false })}>
              <strong>🎁 مجاني للجميع</strong>
              <small>كل الغرف تستطيع اختياره</small>
            </button>
            <button role="radio" aria-checked={settings.footballPaidOnly} className={`choice-card ${settings.footballPaidOnly ? 'on' : ''}`} onClick={() => saveSetting({ footballPaidOnly: true })}>
              <strong>⭐ للمشتركين فقط</strong>
              <small>يظهر 🔒 في غرف الحسابات المجانية</small>
            </button>
          </div>
          {settings.footballPaidOnly && !settings.requireAccount && (
            <p className="hint warn-text">⚠️ «للمشتركين فقط» لا يعمل إلا عند تفعيل «إنشاء الغرفة يحتاج حساباً». حالياً اللعبة مفتوحة، فالقسم متاح للجميع.</p>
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
          <PoolHelper
            neediest={(Object.keys(TARGET) as Group[]).sort((a, b) => counts[a] / Math.max(1, active.length) - TARGET[a] / 100 - (counts[b] / Math.max(1, active.length) - TARGET[b] / 100))[0]}
            items={items}
            attributes={attributes}
            canAi={canAi}
            onAdded={(text) => { setMsg(text); load(); }}
          />
          <AiCheckSettings settings={settings} onSaved={onSaved} />
          {toCheck > 0 && (
            <p className="hint">🔎 لاعبون حاليون لم تُراجع معلوماتهم منذ 6 أشهر أو أكثر ({countLabel(toCheck, 'لاعب')}): تأكد من ناديهم الحالي بعد فترات الانتقالات (فلتر «يحتاج تحقق»).</p>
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
          canAi={canAi}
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
export function PlayerSheet({ player, attributes, onClose, onSaved, initial, notes, canAi = false }: {
  player: Item | null;
  attributes: Attribute[];
  onClose: () => void;
  onSaved: (msg: string) => void;
  /** Facts to start from (a Wikidata player, or the AI check). */
  initial?: Draft;
  /** What to check before saving (shown above the form). */
  notes?: string[];
  /** The optional AI check (Claude) is on. */
  canAi?: boolean;
}) {
  // With both, new facts update an existing player (who keeps their name and adds aliases).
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
  const [wd, setWd] = useState<WikidataCheck | null>(null);
  const [wdBusy, setWdBusy] = useState(false);
  const set = (patch: Partial<PlayerFacts>) => setF((x) => ({ ...x, ...patch }));

  // Live check on Wikidata: the current club (after a transfer), retirement, death.
  const checkWikidata = async () => {
    setWdBusy(true);
    setErr('');
    const res = await api<{ check: WikidataCheck }>('/football/wikidata', { method: 'POST', body: JSON.stringify({ qid: f.qid }) });
    setWdBusy(false);
    if (!res.ok) return setErr(res.error ?? 'تعذّر التحقق');
    setWd(res.check);
  };
  const applyWikidata = () => {
    const c = wd!;
    const clubs = [...new Set([...f.clubs, ...c.clubs])];
    if (c.died) set({ died: c.died, retired: f.retired ?? c.died, club: undefined, league: undefined, clubs });
    else if (c.club) set({ club: c.club, league: CLUBS[c.club] ? undefined : c.league, retired: undefined, died: undefined, clubs: clubs.includes(c.club) ? clubs : [...clubs, c.club] });
    else if (c.lastEnd) set({ retired: f.retired ?? c.lastEnd, club: undefined, league: undefined, clubs });
    setCustomClub(!c.died && !!c.club && !CLUBS[c.club]);
    setWd(null);
    setAiNotes((n) => [...n, 'طُبّقت معلومات Wikidata: راجعها ثم احفظ']);
  };
  const wdSummary = (c: WikidataCheck) =>
    c.died ? `توفي ${c.died}` : c.club ? `يلعب الآن في ${c.clubLabel ?? c.club}${c.since ? ` (منذ ${c.since})` : ''}` : c.lastEnd ? `آخر نادٍ انتهى ${c.lastEnd}: غالباً معتزل` : 'لا يوجد نادٍ حالي';
  const wdSame = (c: WikidataCheck) => (c.died ? f.died === c.died : c.club ? f.club === c.club && !f.retired : !!f.retired);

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
    onSaved(`✅ ${patch.disabled ? 'أُرشف' : player ? 'حُفظ' : 'أُضيف'} «${name}»: يصل للغرف خلال ثوانٍ`);
  };

  return (
    <Sheet label={player ? `تعديل ${player.name}` : 'إضافة لاعب'}>
      <h3>{player ? `تعديل ${player.name}` : initial ? `مراجعة ${initial.name}` : 'إضافة لاعب'}</h3>
      <div className="fb-form">
        {(f.qid || canAi) && (
          <div className="fb-ai-fill">
            {f.qid && (
              <button type="button" className="btn small" disabled={wdBusy} onClick={checkWikidata}>{wdBusy ? '⏳ جارٍ التحقق…' : '🔄 تحقق من Wikidata'}</button>
            )}
            {canAi && (
              <button type="button" className="btn small ghost" disabled={aiBusy || !name.trim()} onClick={fillFromAi}>
                {aiBusy ? '⏳ جارٍ البحث…' : '🤖 تحقق بالذكاء الاصطناعي'}
              </button>
            )}
          </div>
        )}
        {wd && (
          <div className="fb-warns" role="status" aria-label="نتيجة Wikidata">
            <span>📚 حسب Wikidata: <b>{wdSummary(wd)}</b></span>
            {wdSame(wd) ? <span className="ok-text">✔ مطابق لما هنا</span> : <button type="button" className="btn small primary" onClick={applyWikidata}>طبّق على النموذج</button>}
          </div>
        )}
        {aiNotes.length > 0 && (
          <ul className="fb-warns" aria-label="ملاحظات للمراجعة">
            {aiNotes.map((n) => <li key={n}>⚠️ {n}</li>)}
            <li className="muted">راجع المعلومات قبل الحفظ.</li>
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
            <summary>اللعبة ستجيب «نعم» على {countLabel(preview.length, 'سؤال', { oblique: true })}</summary>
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

/* ---------------- Real players from Wikidata ---------------- */

interface AiFacts {
  draft: Draft | null;
  warnings: string[];
  confidence: 'high' | 'medium' | 'low';
  notes: string;
  exists: { id: string; name: string } | null;
}

interface PoolPlayer {
  qid: string;
  name: string;
  aliases: string[];
  en?: string;
  facts: PlayerFacts;
  notes: string[];
  /** Number of Wikipedia languages with an article on them: how well known they are. */
  links: number;
  group: Group;
}

const PAGE = 20;
const stars = (links: number) => (links >= 100 ? '★★★' : links >= 40 ? '★★' : '★');

/**
 * Well-known real players the game does not have yet, from a list built from Wikidata
 * (scripts/wikidata, served as /football-pool.json): no made-up names or facts, nothing to pay.
 */
function PoolHelper({ neediest, items, attributes, canAi, onAdded }: {
  neediest: Group;
  items: Item[];
  attributes: Attribute[];
  canAi: boolean;
  onAdded: (msg: string) => void;
}) {
  const [pool, setPool] = useState<{ fetched: string; players: PoolPlayer[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const [group, setGroup] = useState<Group>(neediest);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [state, setState] = useState<Record<string, string>>({});
  const [review, setReview] = useState<PoolPlayer | null>(null);
  const [bulk, setBulk] = useState(false);

  const show = async () => {
    setOpen(true);
    if (pool) return;
    try {
      const res = await fetch('/football-pool.json');
      if (!res.ok) throw new Error();
      setPool(await res.json());
    } catch {
      setErr('تعذّر تحميل قائمة اللاعبين');
    }
  };

  // Players already in the game: by Wikidata item, else by name (a close spelling is marked).
  const known = useMemo(() => {
    const names = footballNames({ items } as ContentPack);
    const qids = new Set(items.map((i) => i.facts?.qid).filter(Boolean));
    return { names, qids };
  }, [items]);
  const n = normalizeArabic(q);
  const rows = useMemo(() => {
    if (!pool) return [];
    return pool.players
      .filter((p) => p.group === group && !known.qids.has(p.qid) && state[p.qid] !== 'added')
      .map((p) => ({ p, hit: findPlayer(known.names, [p.name, ...p.aliases]) }))
      .filter(({ hit }) => !hit || hit.near)
      .filter(({ p }) => !n || [p.name, ...p.aliases, p.en ?? '', ...p.facts.clubs.map((c) => CLUBS[c]?.name ?? c)].some((x) => normalizeArabic(x).includes(n)));
  }, [pool, group, known, n, state]);

  const add = async (p: PoolPlayer) => {
    setState((x) => ({ ...x, [p.qid]: 'adding' }));
    const res = await api('/football/player', { method: 'PUT', body: JSON.stringify({ player: { name: p.name, aliases: p.aliases, facts: p.facts } }) });
    setState((x) => ({ ...x, [p.qid]: res.ok ? 'added' : `⚠️ ${res.error ?? 'تعذّر الحفظ'}` }));
    if (res.ok) onAdded(`✅ أُضيف «${p.name}»: يصل للغرف خلال ثوانٍ`);
    return res.ok;
  };
  const addPicked = async () => {
    setBulk(true);
    let added = 0;
    for (const { p } of rows.filter(({ p }) => picked.has(p.qid))) if (await add(p)) added++;
    setPicked(new Set());
    setBulk(false);
    onAdded(`✅ أُضيف ${countLabel(added, 'لاعب')} من Wikidata`);
  };
  const toggle = (qid: string, on: boolean) => setPicked((s) => { const x = new Set(s); if (on) x.add(qid); else x.delete(qid); return x; });

  if (!open) {
    return (
      <div className="fb-ai">
        <div className="fb-ai-head"><strong>📚 أضف لاعبين حقيقيين من Wikidata</strong></div>
        <p className="hint">قائمة بأشهر اللاعبين (عالميون وسعوديون وعرب) غير الموجودين في اللعبة، بمعلوماتهم من Wikidata: الميلاد، الجنسية، المركز، الأندية، الاعتزال والبطولات.</p>
        <button type="button" className="btn" onClick={show}>اعرض القائمة</button>
      </div>
    );
  }
  const shown = rows.slice(0, limit);
  const pickedCount = rows.filter(({ p }) => picked.has(p.qid)).length;
  return (
    <div className="fb-ai" aria-label="لاعبون من Wikidata">
      <div className="fb-ai-head">
        <strong>📚 لاعبون من Wikidata</strong>
        {pool && <small className="muted">معلومات {pool.fetched}</small>}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      {!pool && !err && <p className="muted">جارٍ التحميل…</p>}
      {pool && (
        <>
          <div className="fb-chips" role="radiogroup" aria-label="المجموعة">
            {(Object.keys(TARGET) as Group[]).map((g) => (
              <button key={g} type="button" role="radio" aria-checked={group === g} className={`fb-chip ${group === g ? 'on' : ''}`} onClick={() => { setGroup(g); setLimit(PAGE); }}>
                {GROUP_LABEL[g]}{g === neediest ? ' · الأقل' : ''}
              </button>
            ))}
          </div>
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="ابحث باسم لاعب أو نادٍ (مثلاً: الهلال)" aria-label="ابحث في قائمة Wikidata" />
          <p className="muted small">ليسوا في اللعبة: {countLabel(rows.length, 'لاعب')}، الأشهر أولاً.</p>
          <ul className="fb-ai-list" aria-label="لاعبون مقترحون">
            {shown.map(({ p, hit }) => {
              const f = p.facts;
              const st = state[p.qid];
              return (
                <li key={p.qid} data-testid={`pool-${p.qid}`}>
                  <label className="fb-ai-pick">
                    <input type="checkbox" checked={picked.has(p.qid)} disabled={!!st && st !== 'adding' && !st.startsWith('⚠️')} onChange={(e) => toggle(p.qid, e.target.checked)} aria-label={`اختيار ${p.name}`} />
                    <span>
                      {NATIONS[f.nation]?.flag} <b>{p.name}</b> <small className="muted" dir="ltr">{p.en}</small> <small title="الشهرة">{stars(p.links)}</small>
                      <br />
                      <small className="muted">
                        {POSITIONS[f.pos[0]].name} · {f.died ? `توفي ${f.died}` : f.retired ? `معتزل ${f.retired}` : clubName(f.club) || 'بدون نادٍ'} · مواليد {f.born} · {f.clubs.length} أندية{f.awards?.length ? ` · ${f.awards.map((a) => AWARDS[a].label).join('، ')}` : ''}
                      </small>
                      {hit?.near && <small className="warn-text"> · قد يكون موجوداً باسم «{hit.name}»</small>}
                    </span>
                  </label>
                  {p.notes.length > 0 && <ul className="fb-warns">{p.notes.map((x) => <li key={x}>⚠️ {x}</li>)}</ul>}
                  <div className="fb-ai-actions">
                    {st === 'adding' ? <span>⏳ جارٍ الإضافة…</span> : st?.startsWith('⚠️') ? <span className="error-text">{st}</span> : null}
                    <button type="button" className="btn small" onClick={() => setReview(p)}>👀 راجِع</button>
                    <button type="button" className="btn small primary" disabled={st === 'adding'} onClick={() => add(p)}>➕ أضف</button>
                  </div>
                </li>
              );
            })}
            {shown.length === 0 && <li className="muted center">لا توجد نتائج</li>}
          </ul>
          <div className="fb-row">
            {rows.length > limit && <button type="button" className="btn ghost" onClick={() => setLimit((l) => l + PAGE)}>عرض المزيد</button>}
            <button type="button" className="btn primary" disabled={bulk || pickedCount === 0} onClick={addPicked}>{bulk ? '⏳ جارٍ الإضافة…' : `➕ أضف المختارين (${pickedCount})`}</button>
          </div>
          <p className="muted small">المصدر: Wikidata (بيانات حرة CC0). راجع النادي الحالي للاعبين الحاليين بعد فترات الانتقالات: زر «🔄 تحقق من Wikidata» في نموذج اللاعب.</p>
        </>
      )}
      {review && (
        <PlayerSheet
          player={null}
          initial={{ name: review.name, aliases: review.aliases, facts: review.facts }}
          notes={review.notes}
          attributes={attributes}
          canAi={canAi}
          onClose={() => setReview(null)}
          onSaved={(text) => { setState((x) => ({ ...x, [review.qid]: 'added' })); setReview(null); onAdded(text); }}
        />
      )}
    </div>
  );
}

const CLAUDE_MODELS: [string, string][] = [
  ['claude-opus-5-5', 'Claude Opus 5.5 (الأدق، الافتراضي)'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (أرخص)'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5 (الأرخص والأسرع)'],
];

/** The optional AI check of a player (Claude, with web search, on the owner's API key). */
export function AiCheckSettings({ settings, onSaved, label = 'التحقق بالذكاء الاصطناعي', hint }: { settings: Settings; onSaved: () => void; label?: string; hint?: string }) {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<boolean>(settings.footballAiEngine === 'claude');
  const knownClaude = CLAUDE_MODELS.some(([id]) => id === settings.claudeModel);
  const [claudeModel, setClaudeModel] = useState(knownClaude ? settings.claudeModel : '__other');
  const [otherClaude, setOtherClaude] = useState(knownClaude ? '' : settings.claudeModel);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');

  const save = async (patch: Record<string, unknown> = {}) => {
    setErr('');
    const res = await api('/settings', {
      method: 'PUT',
      body: JSON.stringify({ footballAiEngine: on ? 'claude' : 'none', claudeModel: claudeModel === '__other' ? otherClaude : claudeModel, claudeApiKey: key, ...patch }),
    });
    if (!res.ok) return setErr(res.error ?? 'تعذّر الحفظ');
    setOpen(false);
    onSaved();
  };

  const state = settings.footballAiEngine === 'claude' && settings.hasClaudeKey ? 'مفعّل' : 'غير مفعّل';
  return (
    <>
      <button type="button" className="btn small ghost" onClick={() => setOpen(true)} aria-label={`${label} (${state})`}>⚙️ {label} ({state})</button>
      {open && (
        <Sheet label={label}>
          <h3>{label} (اختياري)</h3>
          <p className="hint">{hint ?? <>يضيف في نموذج اللاعب زر «🤖 تحقق بالذكاء الاصطناعي»: يبحث Claude في الإنترنت عن النادي الحالي والاعتزال والبطولات، وتراجع النتيجة قبل الحفظ. مفيد للاعبين غير الموجودين في Wikidata أو حديثي الانتقال. يحتاج مفتاح API مدفوعاً حسب الاستخدام.</>}</p>
          <Toggle label="تفعيل Claude" help="" checked={on} onChange={setOn} />
          {on && (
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
            <button className="btn primary" onClick={() => save()} data-testid="ai-save">حفظ</button>
            {settings.hasClaudeKey && <button className="btn ghost" onClick={() => confirm('حذف مفتاح Claude من الخادم؟') && save({ claudeApiKey: null, footballAiEngine: 'none' })}>حذف المفتاح</button>}
            <button className="btn ghost" onClick={() => setOpen(false)}>إلغاء</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
