// Power cards in the game: the lobby switch, drawing a face-down card while hiding, using it on your
// turn, what 🔍/💡 told you, the badges on boxes, and the announcement everyone sees.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CARDS_BY_ID, CARD_BACK, cardAnnouncement, cardImage, usableCard } from '../../src/shared/cards';
import type { CardId, PublicPlayer, PublicState } from '../../src/shared/types';
import { Avatar } from './Avatar';
import { call } from './socket';
import { countLabel } from '../../src/shared/countLabel';

type Notify = (msg: string) => void;
type QuestionMatch = { understood: boolean; candidates: { id: string; text: string }[] };

const mine = (s: PublicState) => s.players.find((p) => p.id === s.you);
const ANSWER_LABEL = { yes: '✅ نعم', no: '❌ لا', sometimes: '🤷 أحياناً' } as const;

/** Cards will be dealt in this room's next round (shown in the lobby). */
export const cardsWillPlay = (s: PublicState) =>
  s.mode === 'classic' && s.cardsOn !== false && !!s.perks?.cardsAvailable && !s.perks?.cardsLocked;

/** One card, face up: its picture (which shows its name) and what it does. */
export function CardFace({ card }: { card: CardId }) {
  const def = CARDS_BY_ID.get(card);
  if (!def) return null;
  return (
    <div className="power-card face" data-testid="my-card">
      <img src={cardImage(card)} alt={def.title} width={360} height={490} />
      <small>{def.text}</small>
    </div>
  );
}

const shuffle = <T,>(list: T[]) => [...list].sort(() => Math.random() - 0.5);

/* ---------------- Lobby ---------------- */

export function CardsToggle({ s, notify }: { s: PublicState; notify: Notify }) {
  // Not in free play: 🔍 and 💡 need the game to know what is in the box.
  if (s.mode !== 'classic' || s.section === 'free' || !s.perks?.cardsAvailable) return null;
  const isHost = s.hostId === s.you;
  const locked = !!s.perks.cardsLocked;
  const on = s.cardsOn !== false && !locked;
  const set = async (next: boolean) => {
    const res = await call('room:cards', { on: next });
    if (!res.ok) notify(res.error);
  };
  return (
    <label className={`cards-toggle ${on ? 'on' : ''}`}>
      <span className="cards-toggle-icon" aria-hidden>🃏</span>
      <span className="cards-toggle-text">
        <strong>كروت المساعدة {locked && '🔒'}</strong>
        <small>
          {locked
            ? 'متاحة عندما يكون صاحب الغرفة مشتركاً'
            : on ? 'كل لاعب يسحب كرتاً سرياً قبل الجولة ويستخدمه مرة في دوره' : 'الجولة بدون كروت'}
        </small>
      </span>
      {isHost && !locked ? (
        <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} aria-label="كروت المساعدة" />
      ) : (
        <span className="muted small">{on ? 'مفعّلة' : 'متوقفة'}</span>
      )}
    </label>
  );
}

/* ---------------- Hiding: pick one of the face-down cards ---------------- */

/**
 * Every card in the deck lies face down (one of each). Tapping one turns it over; the others then
 * turn over too, dimmed, so you see what you could have had.
 */
export function CardDraw({ s, notify }: { s: PublicState; notify: Notify }) {
  const me = mine(s);
  const deck = s.cardDeck ?? [];
  const [picked, setPicked] = useState<number | null>(null);
  const others = useMemo(() => {
    if (!me?.card) return [];
    const rest = [...deck];
    rest.splice(rest.indexOf(me.card), 1);
    return shuffle(rest);
  }, [me?.card, deck.join()]);
  if (!me || !deck.length) return null;

  // Already drawn before this screen opened (a reload): just the card.
  if (me.card && picked === null) {
    return (
      <div className="card-draw done">
        <p className="small">🃏 كرتك لهذه الجولة (سري، تستخدمه مرة في دورك):</p>
        <CardFace card={me.card} />
      </div>
    );
  }
  const draw = async (slot: number) => {
    if (picked !== null || me.card) return;
    setPicked(slot);
    const res = await call('card:draw');
    if (!res.ok) {
      setPicked(null);
      notify(res.error);
    }
  };
  const faceOf = (slot: number) => {
    if (!me.card || picked === null) return null;
    if (slot === picked) return me.card;
    return others[slot < picked ? slot : slot - 1] ?? null;
  };
  return (
    <div className="card-draw">
      <p className="small">{me.card ? '🃏 كرتك لهذه الجولة (سري، تستخدمه مرة في دورك):' : `🃏 اختر كرتاً من ${countLabel(deck.length, 'كرت', { oblique: true })} مقلوبة:`}</p>
      <div className="card-grid">
        {deck.map((_, slot) => {
          const face = faceOf(slot);
          return (
            <button
              key={slot}
              className={`card-slot ${face ? 'turned' : ''} ${face && slot !== picked ? 'other' : ''} ${slot === picked ? 'picked' : ''}`}
              onClick={() => draw(slot)}
              disabled={picked !== null}
              aria-label={`الكرت ${slot + 1}`}
              data-testid={`card-slot-${slot}`}
              style={{ ['--delay' as string]: face && slot !== picked ? `${0.35 + slot * 0.06}s` : '0s' }}
            >
              <img key={face ?? 'back'} src={face ? cardImage(face) : CARD_BACK} alt={face ? CARDS_BY_ID.get(face)?.title : ''} width={360} height={490} />
            </button>
          );
        })}
      </div>
      {me.card && <CardFace card={me.card} />}
    </div>
  );
}

/* ---------------- Your turn: use the card ---------------- */

/** The button on your turn (🛟 also while deciding whether to guess). */
export function CardUseButton({ s, notify }: { s: PublicState; notify: Notify }) {
  const me = mine(s);
  const [open, setOpen] = useState(false);
  if (!me?.card || me.cardUsed) return null;
  const myTurn = s.players[s.turnIndex]?.id === s.you;
  const usable = myTurn && (s.phase === 'asking' || (s.phase === 'guessing' && me.card === 'safe'));
  // Once a question of this turn is asked, cards other than 🛟 wait for your next turn.
  const askedThisTurn = s.asked.some((a) => a.turn === s.turnNumber && a.askerId === s.you);
  if (!usable || !usableCard(me.card) || (askedThisTurn && me.card !== 'safe')) return null;
  const def = CARDS_BY_ID.get(me.card)!;
  return (
    <>
      <button className="btn card-use-btn" onClick={() => setOpen(true)} data-testid="card-use">
        🃏 استخدم كرتك: {def.icon} {def.title}
      </button>
      {open && <CardSheet s={s} card={me.card} notify={notify} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Your card when it is not your turn: in full during the round's first turn (the last player to
 * draw goes straight into the game without seeing it flip), then as a one-line reminder.
 */
export function CardReminder({ s }: { s: PublicState }) {
  const me = mine(s);
  if (!me?.card || me.cardUsed || me.eliminated) return null;
  const def = CARDS_BY_ID.get(me.card)!;
  // 🍀 has nothing to use later, so it only shows during the first turn.
  if (s.turnNumber > 1 && !usableCard(me.card)) return null;
  if (s.turnNumber <= 1) {
    return (
      <div className="card-draw done">
        <p className="small">🃏 كرتك لهذه الجولة (سري، تستخدمه مرة في دورك):</p>
        <CardFace card={me.card} />
      </div>
    );
  }
  return <p className="card-reminder small">🃏 كرتك: {def.icon} {def.title} · تستخدمه في دورك</p>;
}

function CardSheet({ s, card, notify, onClose }: { s: PublicState; card: CardId; notify: Notify; onClose: () => void }) {
  const def = CARDS_BY_ID.get(card)!;
  const targets = s.players.filter((p) => p.id !== s.you && !p.eliminated && !p.left);
  const [target, setTarget] = useState<string | null>(targets.length === 1 ? targets[0].id : null);
  const [text, setText] = useState('');
  const [match, setMatch] = useState<QuestionMatch | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('sheet-open');
    return () => root.classList.remove('sheet-open');
  }, []);

  const use = async (questionId?: string) => {
    setBusy(true);
    const res = await call<{ secret: { text: string; answer?: string } | null }>('card:use', { targetId: target ?? undefined, questionId });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    const who = s.players.find((p) => p.id === target)?.name ?? '';
    if (res.secret) {
      notify(card === 'secret'
        ? `🔍 صندوق ${who}: ${res.secret.text} ${ANSWER_LABEL[res.secret.answer as keyof typeof ANSWER_LABEL] ?? ''}`
        : `💡 صندوق ${who}: ${res.secret.text}`);
    }
    onClose();
  };
  const findQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const res = await call<QuestionMatch>('question:match', { text, secret: true });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    setMatch(res);
  };

  return createPortal(
    <div className="sheet" role="dialog" aria-modal="true" aria-label={def.title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-card card-sheet">
        <CardFace card={card} />
        {def.target && (
          <>
            <p className="small">{card === 'silence' ? 'من تسكت؟' : 'صندوق من؟'}</p>
            <div className="target-list">
              {targets.map((p) => (
                <button key={p.id} className={`target ${target === p.id ? 'on' : ''}`} onClick={() => { setTarget(p.id); setMatch(null); }} data-testid={`target-${p.name}`}>
                  <Avatar a={p.avatar} size={36} />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {card === 'secret' && target && (
          <>
            <form className="ask-form" onSubmit={findQuestion}>
              <input value={text} onChange={(e) => { setText(e.target.value); setMatch(null); }} placeholder="سؤالك السري… مثلاً: هل هو معدن؟" aria-label="سؤالك السري" autoFocus />
              <button className="btn primary" disabled={busy || !text.trim()}>ابحث</button>
            </form>
            {match && !match.understood && <p className="hint">لم أفهم السؤال 🤔 جرّب صياغة أخرى{match.candidates.length ? '، أو اختر:' : '.'}</p>}
            {match && (
              <div className="choices column">
                {match.candidates.map((c) => (
                  <button key={c.id} className="choice" disabled={busy} onClick={() => use(c.id)}>🔍 {c.text}</button>
                ))}
              </div>
            )}
          </>
        )}
        <div className="sheet-actions">
          {card !== 'secret' && (
            <button className="btn primary" disabled={busy || (def.target && !target)} onClick={() => use()} data-testid="card-confirm">
              {def.icon} استخدم الكرت
            </button>
          )}
          <button className="btn ghost" onClick={onClose}>لاحقاً</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** What 🔍 and 💡 told me (nobody else sees this). */
export function CardSecrets({ s }: { s: PublicState }) {
  const list = s.cardSecrets ?? [];
  if (!list.length) return null;
  const name = (id: string) => s.players.find((p) => p.id === id)?.name ?? '';
  return (
    <div className="card-secrets" data-testid="card-secrets">
      <strong className="small">🤫 ما عرفته بالكروت (لك وحدك):</strong>
      <ul>
        {list.map((x, i) => (
          <li key={i}>
            {x.card === 'secret' ? '🔍' : '💡'} صندوق {name(x.targetId)}: {x.text}{' '}
            {x.answer && <b>{ANSWER_LABEL[x.answer]}</b>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small badges on a box: 🔒 locked, 🙈 hidden, 🃏 still holds a card. */
export function BoxBadges({ p }: { p: PublicPlayer }) {
  if (p.eliminated) return null;
  const badges = [
    p.locked && { k: 'lock', t: '🔒 مقفل' },
    (p.shield ?? 0) > 0 && { k: 'shield', t: `🙈 محجوب (${p.shield})` },
  ].filter(Boolean) as { k: string; t: string }[];
  return (
    <>
      {badges.map((b) => <div key={b.k} className={`tag card-tag ${b.k}`}>{b.t}</div>)}
      {p.hasCard && <img className="card-held" src={CARD_BACK} alt="معه كرت" title="معه كرت لم يستخدمه" width={36} height={49} />}
    </>
  );
}

/** The cards used this turn, for everyone (the phone and the TV). */
export function CardBanner({ s, tv = false }: { s: PublicState; tv?: boolean }) {
  const used = useMemo(() => (s.cardLog ?? []).filter((c) => c.turn === s.turnNumber), [s.cardLog, s.turnNumber]);
  if (!used.length) return null;
  const name = (id?: string) => s.players.find((p) => p.id === id)?.name ?? '';
  return (
    <div className={`card-banner ${tv ? 'tv' : ''}`} role="status" data-testid="card-banner">
      {used.map((c, i) => <div key={i}>{cardAnnouncement(c.card, name(c.playerId), name(c.targetId))}</div>)}
    </div>
  );
}
