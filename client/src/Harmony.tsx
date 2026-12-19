// «🤝 صناديق التناغم»: every player fills the same boxes (one category each), then the boxes open one
// by one and whoever wrote the same thing scores together. Phones and the TV share these pieces.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  HARMONY_CATEGORIES, HARMONY_CATEGORY_MAX, HARMONY_COUNTS, HARMONY_TEXT_MAX,
  duoRating, harmonyGroups, harmonyScores, harmonyTitles, pairKey, pairPercent,
} from '../../src/shared/harmony';
import type { Harmony, PublicPlayer, PublicState } from '../../src/shared/types';
import { Avatar } from './Avatar';
import { GiftBox } from './GiftBox';
import { sounds } from './feedback';
import { call } from './socket';
import { countLabel } from '../../src/shared/countLabel';
import { ResultBox } from './Brand';

type Notify = (msg: string) => void;
const MEDALS = ['🥇', '🥈', '🥉'];
/** Colours of the matched groups in an opened box (the same group keeps its colour on the TV). */
const GROUP_COLORS = ['#2ec27e', '#ffb703', '#4ea8de', '#ff7ab6', '#a78bfa', '#ff8c42'];

/** Players taking part in this round (the ones who had boxes when it started). */
const playersOf = (s: PublicState, h: Harmony): PublicPlayer[] => s.players.filter((p) => p.id in h.answers);
/** A round of two: results as the pair's harmony (percent and a line), without titles or a winner. */
export const isHarmonyDuo = (s: PublicState) => !!s.harmony && playersOf(s, s.harmony).length === 2;

function useSeconds(deadline: number | null, offset: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return deadline ? Math.max(0, Math.ceil((deadline - (now + offset)) / 1000)) : 0;
}

function HarmonyTimer({ deadline, offset, tick = false }: { deadline: number | null; offset: number; tick?: boolean }) {
  const secs = useSeconds(deadline, offset);
  useEffect(() => {
    if (tick && secs > 0 && secs <= 5) sounds.tick();
  }, [secs, tick]);
  return <div className={`timer ${secs <= 5 ? 'urgent' : ''}`} role="timer" aria-label={countLabel(secs, 'ثانية')}>⏱ {secs}</div>;
}

/** «● ● ○ ○»: which box this is. */
function BoxSteps({ h, done }: { h: Harmony; done: number }) {
  return (
    <ol className="harmony-steps" aria-label={`الصندوق ${h.box + 1} من ${h.categories.length}`}>
      {h.categories.map((c, i) => (
        <li key={i} className={i === h.box ? 'now' : i < done ? 'done' : ''} title={c} />
      ))}
    </ol>
  );
}

/* ---------------- Lobby ---------------- */

/** The host picks how many boxes, shuffles the categories or edits one; everyone sees the list. */
export function HarmonyLobby({ s, notify }: { s: PublicState; notify: Notify }) {
  const h = s.harmony;
  const isHost = s.hostId === s.you;
  const [editing, setEditing] = useState<number | null>(null);
  const [text, setText] = useState('');
  if (!h) return null;
  const send = async (event: string, payload: Record<string, unknown> = {}) => {
    const res = await call(event, payload);
    if (!res.ok) notify(res.error);
    return res.ok;
  };
  const save = async () => {
    if (editing === null || !text.trim()) return;
    if (await send('harmony:category', { index: editing, text: text.trim() })) setEditing(null);
  };
  return (
    <section className="harmony-setup" data-testid="harmony-setup">
      <h3>🤝 صناديق التناغم</h3>
      <p className="muted small center">
        في كل صندوق فئة، والكل يكتب أول ما يجي في باله خلال {countLabel(s.perks?.harmonySeconds ?? 30, 'ثانية')}. إذا كتبت نفس كلام غيرك، تأخذون نقطة لكل واحد طابقك.
      </p>
      <div className="harmony-count" role="radiogroup" aria-label="عدد الصناديق">
        {HARMONY_COUNTS.map((n) => (
          <button key={n} role="radio" aria-checked={h.categories.length === n} className={`pick-chip ${h.categories.length === n ? 'on' : ''}`}
            disabled={!isHost} onClick={() => h.categories.length !== n && send('harmony:count', { count: n })} data-testid={`harmony-count-${n}`}>
            {countLabel(n, 'صندوق')}
          </button>
        ))}
      </div>
      <ol className="harmony-cats" data-testid="harmony-cats">
        {h.categories.map((c, i) => (
          <li key={i}>
            {editing === i ? (
              <form className="harmony-edit" onSubmit={(e) => { e.preventDefault(); save(); }}>
                <input value={text} onChange={(e) => setText(e.target.value)} maxLength={HARMONY_CATEGORY_MAX} list="harmony-cat-list"
                  aria-label={`فئة الصندوق ${i + 1}`} autoFocus />
                <button className="btn small primary" disabled={!text.trim()}>حفظ</button>
                <button type="button" className="btn small ghost" onClick={() => setEditing(null)}>إلغاء</button>
              </form>
            ) : (
              <button className="harmony-cat" disabled={!isHost} onClick={() => { setEditing(i); setText(c); }}
                aria-label={isHost ? `الصندوق ${i + 1}: ${c}، اضغط للتغيير` : `الصندوق ${i + 1}: ${c}`}>
                <span className="n">{i + 1}</span> {c} {isHost && <span aria-hidden="true">✏️</span>}
              </button>
            )}
          </li>
        ))}
      </ol>
      <datalist id="harmony-cat-list">
        {HARMONY_CATEGORIES.map((c) => <option key={c} value={c} />)}
      </datalist>
      {isHost ? (
        <button className="btn" onClick={() => send('harmony:shuffle')} data-testid="harmony-shuffle">🎲 فئات أخرى</button>
      ) : (
        <p className="muted small center">المضيف يختار الفئات</p>
      )}
    </section>
  );
}

/* ---------------- Writing ---------------- */

export function HarmonyWriting({ s, offset, notify, onLeave }: { s: PublicState; offset: number; notify: Notify; onLeave: () => void }) {
  const h = s.harmony!;
  const players = playersOf(s, h);
  const mine = h.answers[s.you];
  return (
    <main className="screen harmony">
      <div className="harmony-top">
        <span className="muted">الصندوق {h.box + 1} من {h.categories.length}</span>
        <HarmonyTimer deadline={s.deadline} offset={offset} tick={!!mine && !h.sent.includes(s.you)} />
      </div>
      <BoxSteps h={h} done={h.box} />
      <div className="harmony-box">
        <GiftBox theme={h.box % 12} size={110} key={h.box} />
        <h2 className="harmony-cat-title" data-testid="harmony-category">{h.categories[h.box]}</h2>
      </div>
      {mine ? (
        <WriteBox key={h.box} sent={h.sent.includes(s.you) ? mine[h.box] ?? '' : ''} notify={notify} />
      ) : (
        <p className="muted center">تتابع هذه الجولة، وتلعب معهم في الجولة القادمة</p>
      )}
      <ul className="harmony-who" aria-label="من أرسل">
        {players.map((p) => {
          const done = h.sent.includes(p.id);
          return (
            <li key={p.id} className={`${done ? 'done' : ''} ${p.connected ? '' : 'offline'}`}>
              <Avatar a={p.avatar} size={44} />
              <span>{p.name}</span>
              <span aria-label={done ? 'أرسل' : 'يكتب'}>{done ? '✅' : p.connected ? '✍️' : '📴'}</span>
            </li>
          );
        })}
      </ul>
      <LeaveRound onLeave={onLeave} />
    </main>
  );
}

/** «خروج من الجولة», with the same question as in the other modes. */
function LeaveRound({ onLeave }: { onLeave: () => void }) {
  return <button className="btn ghost" onClick={() => confirm('تبي تطلع من الجولة؟') && onLeave()} data-testid="harmony-leave">خروج من الجولة</button>;
}

function WriteBox({ sent: fromServer, notify }: { sent: string; notify: Notify }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  // Shown as sent at once (the room's update follows a moment later).
  const [justSent, setJustSent] = useState('');
  const sent = fromServer || justSent;
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const res = await call('harmony:write', { text: t });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    setJustSent(t);
    setChanging(false);
    sounds.pop();
  };
  if (sent && !changing) {
    return (
      <div className="harmony-sent" role="status" data-testid="harmony-sent">
        <span>✅ كتبت: <strong>{sent}</strong></span>
        <small className="muted">ننتظر البقية… أول ما يرسل الكل يُفتح الصندوق التالي</small>
        <button className="link" onClick={() => { setChanging(true); setText(sent); }}>تغيير</button>
      </div>
    );
  }
  return (
    <form className="harmony-write" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={HARMONY_TEXT_MAX} placeholder="أول ما يجي في بالك…"
        aria-label="إجابتك" autoFocus autoComplete="off" data-testid="harmony-input" />
      <button className="btn primary" disabled={!text.trim() || busy} data-testid="harmony-send">أرسل</button>
    </form>
  );
}

/* ---------------- Reveal ---------------- */

interface Group { key: string; ids: string[]; color: string | null }

/** One box's answers: groups of the same thing (biggest first, each with a colour), then the lone ones. */
function boxGroups(h: Harmony, box: number, ids: string[]): Group[] {
  const keys = h.keys[box] ?? {};
  const matched = harmonyGroups(keys).filter((g) => g.length > 1);
  const out: Group[] = matched.map((g, i) => ({ key: keys[g[0]], ids: g, color: GROUP_COLORS[i % GROUP_COLORS.length] }));
  const inGroups = new Set(matched.flat());
  for (const id of ids) if (!inGroups.has(id) && keys[id]) out.push({ key: keys[id], ids: [id], color: null });
  const blank = ids.filter((id) => !keys[id]);
  if (blank.length) out.push({ key: '', ids: blank, color: null });
  return out;
}

/** An opened box: who wrote what, grouped. The host may tap two answers to count them as the same. */
export function BoxAnswers({ s, h, box, tv = false, onMerge }: { s: PublicState; h: Harmony; box: number; tv?: boolean; onMerge?: (a: string, b: string) => void }) {
  const players = playersOf(s, h);
  const byId = new Map(players.map((p) => [p.id, p]));
  const groups = boxGroups(h, box, players.map((p) => p.id));
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [box, JSON.stringify(h.keys[box] ?? {})]);
  const tap = (id: string) => {
    if (!onMerge) return;
    if (!picked || picked === id) return setPicked(picked === id ? null : id);
    if (h.keys[box][picked] !== h.keys[box][id]) onMerge(picked, id);
    setPicked(null);
  };
  return (
    <div className={`harmony-groups ${tv ? 'on-tv' : ''}`} data-testid="harmony-groups">
      {groups.map((g) => (
        <div key={g.key || 'blank'} className={`harmony-group ${g.color ? 'matched' : ''} ${g.key ? '' : 'blank'}`}
          style={g.color ? ({ ['--g' as string]: g.color }) : undefined} data-testid={g.color ? 'harmony-match' : undefined}>
          {g.color && <div className="harmony-group-head">👯 تطابق {countLabel(g.ids.length, 'لاعب')} <span dir="ltr">+{g.ids.length - 1}</span></div>}
          <ul>
            {g.ids.map((id) => {
              const p = byId.get(id);
              const text = h.answers[id]?.[box];
              const tappable = !!onMerge && !!g.key;
              return (
                <li key={id}>
                  <button className={`harmony-answer ${picked === id ? 'picked' : ''}`} disabled={!tappable} onClick={() => tap(id)}
                    aria-pressed={tappable ? picked === id : undefined}>
                    {p && <Avatar a={p.avatar} size={tv ? 72 : 30} tv={tv} />}
                    <span className="who">{p?.name}</span>
                    <strong>{text || '—'}</strong>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Points so far (the boxes opened up to now). */
function RunningScores({ s, h, upTo, tv = false }: { s: PublicState; h: Harmony; upTo: number; tv?: boolean }) {
  const players = playersOf(s, h);
  const { points } = harmonyScores(h, players.map((p) => p.id), upTo);
  const rows = [...players].sort((a, b) => (points[b.id] ?? 0) - (points[a.id] ?? 0));
  return (
    <ol className={`harmony-scores ${tv ? 'on-tv' : ''}`} aria-label="النقاط حتى الآن">
      {rows.map((p) => (
        <li key={p.id} className={p.id === s.you ? 'me' : ''}>
          <Avatar a={p.avatar} size={tv ? 56 : 24} tv={tv} /> <span>{p.name}</span> <strong>{points[p.id] ?? 0}</strong>
        </li>
      ))}
    </ol>
  );
}

export function HarmonyReveal({ s, offset, notify, onLeave }: { s: PublicState; offset: number; notify: Notify; onLeave: () => void }) {
  const h = s.harmony!;
  const isHost = s.hostId === s.you;
  const last = h.box + 1 >= h.categories.length;
  const [busy, setBusy] = useState(false);
  const next = async () => {
    setBusy(true);
    const res = await call('harmony:next');
    setBusy(false);
    if (!res.ok) notify(res.error);
  };
  const merge = async (a: string, b: string) => {
    const res = await call('harmony:merge', { box: h.box, a, b });
    if (!res.ok) notify(res.error);
    else notify('🔗 صارت الإجابتان وحدة');
  };
  return (
    <main className="screen harmony">
      <div className="harmony-top">
        <span className="muted">فتح الصندوق {h.box + 1} من {h.categories.length}</span>
        <HarmonyTimer deadline={s.deadline} offset={offset} />
      </div>
      <BoxSteps h={h} done={h.box} />
      <div className="harmony-box">
        <GiftBox theme={h.box % 12} open size={90} key={h.box} />
        <h2 className="harmony-cat-title" data-testid="harmony-category">{h.categories[h.box]}</h2>
      </div>
      <BoxAnswers s={s} h={h} box={h.box} onMerge={isHost ? merge : undefined} />
      {isHost && <p className="muted small center">إجابتان بنفس المعنى؟ اضغط الأولى ثم الثانية لتحسبها اللعبة متطابقة</p>}
      <RunningScores s={s} h={h} upTo={h.box + 1} />
      {isHost ? (
        <button className="btn primary" onClick={next} disabled={busy} data-testid="harmony-next">{last ? 'النتائج 🏁' : 'الصندوق التالي ▶'}</button>
      ) : (
        <p className="muted center">المضيف يفتح الصندوق التالي، أو يُفتح وحده بعد قليل</p>
      )}
      <LeaveRound onLeave={onLeave} />
    </main>
  );
}

/* ---------------- Results ---------------- */

const names = (s: PublicState, ids: string[]) => ids.map((id) => s.players.find((p) => p.id === id)?.name ?? '').filter(Boolean).join(' و');

/** The round's end: who was most in tune, the titles, who is most like you, and every box again (two players: their harmony). */
export function HarmonyResults({ s, tv = false }: { s: PublicState; tv?: boolean }) {
  const h = s.harmony!;
  const players = playersOf(s, h);
  const ids = players.map((p) => p.id);
  const sc = useMemo(() => harmonyScores(h, ids), [h, ids.join()]);
  const titles = harmonyTitles(sc, ids);
  const boxes = h.categories.length;
  const ranked = [...players].sort((a, b) => (sc.points[b.id] ?? 0) - (sc.points[a.id] ?? 0));
  const winners = players.filter((p) => s.winnerIds.includes(p.id));
  const meIn = ids.includes(s.you);
  const alike = meIn
    ? players.filter((p) => p.id !== s.you).map((p) => ({ p, pct: pairPercent(sc, s.you, p.id, boxes) })).sort((a, b) => b.pct - a.pct)
    : [];
  const pairs = useMemo(() => {
    const out: { a: string; b: string; pct: number }[] = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push({ a: ids[i], b: ids[j], pct: pairPercent(sc, ids[i], ids[j], boxes) });
    return out.sort((x, y) => y.pct - x.pct);
  }, [sc]);
  const total = (sc.points ? Object.values(sc.points).reduce((n, x) => n + x, 0) : 0);
  const rank = (id: string) => 1 + ranked.filter((p) => (sc.points[p.id] ?? 0) > (sc.points[id] ?? 0)).length;
  const duo = players.length === 2;
  const duoPct = duo ? pairPercent(sc, ids[0], ids[1], boxes) : 0;
  const played = useRef(false);
  useEffect(() => {
    if (played.current) return;
    played.current = true;
    if (duo ? duoPct >= 50 && meIn : s.winnerIds.includes(s.you)) sounds.win();
  }, []);

  if (duo) {
    const rating = duoRating(duoPct);
    const matched = sc.pairs[pairKey(ids[0], ids[1])] ?? 0;
    return (
      <div className={`harmony-results ${tv ? 'on-tv' : ''}`}>
        <ResultBox joy={duoPct >= 50} />
        <section className="harmony-duo" data-testid="harmony-duo">
          <p className="duo-pair">
            <Avatar a={players[0].avatar} size={tv ? 110 : 34} tv={tv} moving={!tv} /> {players[0].name}
            <span aria-hidden="true"> 🤝 </span>
            <Avatar a={players[1].avatar} size={tv ? 110 : 34} tv={tv} moving={!tv} /> {players[1].name}
          </p>
          <h2 className="center" data-testid="winner">تناغمكم: <span dir="ltr">{duoPct}%</span></h2>
          <span className="duo-meter" aria-hidden="true"><i style={{ width: `${duoPct}%` }} /></span>
          <p className="duo-line" data-testid="duo-line">{rating.emoji} {rating.line}</p>
          <p className="muted center small">{matched ? `كتبتم نفس الإجابة في ${countLabel(matched, 'صندوق', { oblique: true })} من ${boxes}` : `${countLabel(boxes, 'صندوق')} وما تطابقتم في أي منها`}</p>
        </section>
        {!tv && (
          <details className="stats-card harmony-recap">
            <summary>كل الصناديق ({boxes})</summary>
            {h.categories.map((c, i) => (
              <div key={i} className="harmony-recap-box">
                <h4>{i + 1}. {c}</h4>
                <BoxAnswers s={s} h={h} box={i} />
              </div>
            ))}
          </details>
        )}
      </div>
    );
  }

  return (
    <div className={`harmony-results ${tv ? 'on-tv' : ''}`}>
      <ResultBox joy={winners.length > 0} />
      <h2 className="center" data-testid="winner">
        {winners.length === 0
          ? 'ولا تطابق! كل واحد في عالم 😅'
          : winners.length === 1
            ? <>الأكثر تناغماً: <Avatar a={winners[0].avatar} size={tv ? 110 : 34} tv={tv} moving={!tv} /> {winners[0].name}</>
            : `الأكثر تناغماً: ${names(s, winners.map((w) => w.id))}`}
      </h2>
      <p className="muted center small">{countLabel(boxes, 'صندوق')} · {total ? `${countLabel(total, 'نقطة')} تطابق بينكم` : 'لا نقاط هذه المرة'}</p>

      <div className="harmony-titles" data-testid="harmony-titles">
        {titles.twins.map(([a, b]) => (
          <div key={`${a}${b}`} className="harmony-title"><span>👯</span><strong>التوأم</strong><small>{names(s, [a, b])} · <span dir="ltr">{pairPercent(sc, a, b, boxes)}%</span></small></div>
        ))}
        {titles.spirit.length > 0 && (
          <div className="harmony-title"><span>🤝</span><strong>روح الجماعة</strong><small>{names(s, titles.spirit)}</small></div>
        )}
        {titles.odd.length > 0 && (
          <div className="harmony-title"><span>🦄</span><strong>المختلف</strong><small>{names(s, titles.odd)}</small></div>
        )}
      </div>

      <section className="stats-card" data-testid="harmony-ranking">
        <h3>النقاط</h3>
        <ol className="stat-rows">
          {ranked.map((p) => (
            <li key={p.id} className={s.winnerIds.includes(p.id) ? 'win' : ''}>
              <span className="rank">{MEDALS[rank(p.id) - 1] ?? rank(p.id)}</span>
              <span className="who"><strong><Avatar a={p.avatar} size={tv ? 72 : 28} tv={tv} /> {p.name}</strong></span>
              <span className="points" dir="ltr">+{sc.points[p.id] ?? 0}</span>
            </li>
          ))}
        </ol>
        <p className="legend">نقطة لكل لاعب كتب نفس إجابتك، في كل صندوق</p>
      </section>

      {!tv && alike.length > 0 && (
        <section className="stats-card" data-testid="harmony-alike">
          <h3>مين أكثر واحد يشبهك؟</h3>
          <ul className="harmony-bars">
            {alike.map(({ p, pct }) => (
              <li key={p.id}>
                <Avatar a={p.avatar} size={34} /> <span>{p.name}</span>
                <span className="bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                <strong dir="ltr">{pct}%</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(tv || alike.length === 0 || players.length > 2) && pairs.length > 0 && (
        <section className="stats-card" data-testid="harmony-pairs">
          <h3>التناغم بين كل اثنين</h3>
          <ul className="harmony-bars">
            {pairs.slice(0, tv ? 6 : 15).map(({ a, b, pct }) => (
              <li key={`${a}${b}`}>
                <span>{names(s, [a, b])}</span>
                <span className="bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                <strong dir="ltr">{pct}%</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!tv && (
        <details className="stats-card harmony-recap">
          <summary>كل الصناديق ({boxes})</summary>
          {h.categories.map((c, i) => (
            <div key={i} className="harmony-recap-box">
              <h4>{i + 1}. {c}</h4>
              <BoxAnswers s={s} h={h} box={i} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/* ---------------- TV ---------------- */

export function TvHarmony({ s }: { s: PublicState }) {
  const h = s.harmony;
  if (!h) return null;
  const players = playersOf(s, h);
  if (s.phase === 'writing') {
    return (
      <section className="tv-harmony">
        <BoxSteps h={h} done={h.box} />
        <div className="harmony-box on-tv">
          <GiftBox theme={h.box % 12} size={220} key={h.box} />
          <div>
            <span className="muted">الصندوق {h.box + 1} من {h.categories.length}</span>
            <h2 className="tv-title">{h.categories[h.box]}</h2>
          </div>
        </div>
        <ul className="harmony-who on-tv">
          {players.map((p) => (
            <li key={p.id} className={h.sent.includes(p.id) ? 'done' : ''}>
              <Avatar a={p.avatar} size={88} tv /> <span>{p.name}</span> <span>{h.sent.includes(p.id) ? '✅' : '✍️'}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }
  return (
    <section className="tv-harmony">
      <BoxSteps h={h} done={h.box} />
      <div className="harmony-box on-tv">
        <GiftBox theme={h.box % 12} open size={160} key={h.box} />
        <div>
          <span className="muted">فتح الصندوق {h.box + 1} من {h.categories.length}</span>
          <h2 className="tv-title">{h.categories[h.box]}</h2>
        </div>
      </div>
      <div className="tv-harmony-body">
        <BoxAnswers s={s} h={h} box={h.box} tv />
        <RunningScores s={s} h={h} upTo={h.box + 1} tv />
      </div>
    </section>
  );
}

/** The TV lobby: the boxes this round will have. */
export function TvHarmonyLobby({ s }: { s: PublicState }) {
  const h = s.harmony;
  if (s.mode !== 'harmony' || !h) return null;
  return (
    <div className="tv-harmony-cats">
      <strong>🤝 صناديق التناغم · {countLabel(h.categories.length, 'صندوق')}</strong>
      <ol>{h.categories.map((c, i) => <li key={i}>{c}</li>)}</ol>
    </div>
  );
}
