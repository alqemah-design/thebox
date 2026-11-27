import { useEffect, useMemo, useState } from 'react';
import { ATTRIBUTES, ITEMS, ITEMS_BY_ID, QUESTIONS, QUESTIONS_BY_ID } from '../../src/shared/content';
import { MIN_PLAYERS, askedAttrs } from '../../src/shared/gameEngine';
import { ITEM_EXACT_SCORE, matchItems } from '../../src/shared/matcher';
import type { Answer, Item, PublicPlayer, PublicState } from '../../src/shared/types';
import { call, loadSession, saveSession, socket } from './socket';

type State = PublicState & { serverNow: number };

const AVATARS = ['🦁', '🐼', '🦊', '🐸', '🐙', '🦄', '🐵', '🐯', '🐧', '🐨', '🦉', '🐢'];
const REACTIONS = ['😂', '😮', '👏', '🔥', '🤔', '😅'];
const ANSWER_ICON: Record<Answer, string> = { yes: '✅', no: '❌', sometimes: '🤷' };
const ANSWER_TEXT: Record<Answer, string> = { yes: 'نعم', no: 'لا', sometimes: 'أحياناً' };
const ATTR_LABEL = new Map(ATTRIBUTES.map((a) => [a.id, a.label]));

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [reactions, setReactions] = useState<{ key: number; emoji: string; from: string }[]>([]);
  const [clockOffset, setClockOffset] = useState(0);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 3000);
  };

  useEffect(() => {
    const onState = (s: State) => {
      setState(s);
      setClockOffset(s.serverNow - Date.now());
    };
    const onConnect = async () => {
      setConnected(true);
      const session = loadSession();
      if (session) {
        const res = await call('room:rejoin', session);
        if (!res.ok) saveSession(null);
      }
    };
    const onReaction = (r: { from: string; emoji: string }) => {
      const key = Math.random();
      setReactions((list) => [...list, { ...r, key }]);
      setTimeout(() => setReactions((list) => list.filter((x) => x.key !== key)), 2500);
    };
    socket.on('state:update', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', () => setConnected(false));
    socket.on('reaction', onReaction);
    if (socket.connected) onConnect();
    return () => {
      socket.off('state:update', onState);
      socket.off('connect', onConnect);
      socket.off('reaction', onReaction);
    };
  }, []);

  const leave = async () => {
    await call('room:leave');
    saveSession(null);
    setState(null);
  };

  let screen;
  if (!state) screen = <Home notify={notify} />;
  else if (state.phase === 'lobby') screen = <Lobby s={state} notify={notify} onLeave={leave} />;
  else if (state.phase === 'hiding') screen = <Hide s={state} offset={clockOffset} notify={notify} />;
  else if (state.phase === 'finished') screen = <Results s={state} notify={notify} onLeave={leave} />;
  else screen = <Game s={state} offset={clockOffset} notify={notify} />;

  return (
    <div className="app">
      {!connected && <div className="banner">جارٍ إعادة الاتصال…</div>}
      {screen}
      {toast && <div className="toast" role="status">{toast}</div>}
      <div className="reactions" aria-hidden>
        {reactions.map((r) => (
          <span key={r.key} className="float" style={{ insetInlineStart: `${(r.key * 80 + 10).toFixed(0)}%` }}>{r.emoji}</span>
        ))}
      </div>
    </div>
  );
}

type Notify = (msg: string) => void;

function useCountdown(deadline: number | null, offset: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return deadline ? Math.max(0, Math.ceil((deadline - (now + offset)) / 1000)) : 0;
}

function Timer({ deadline, offset }: { deadline: number | null; offset: number }) {
  const secs = useCountdown(deadline, offset);
  return <div className={`timer ${secs <= 10 ? 'urgent' : ''}`}>⏱ {secs}</div>;
}

const me = (s: PublicState) => s.players.find((p) => p.id === s.you)!;

/* ---------------- Home ---------------- */

function Home({ notify }: { notify: Notify }) {
  const initialCode = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('alsundooq:name') ?? ''; } catch { return ''; }
  });
  const [avatar, setAvatar] = useState(AVATARS[Math.floor(Math.random() * AVATARS.length)]);
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);

  const go = async (event: 'room:create' | 'room:join') => {
    if (!name.trim()) return notify('اكتب اسمك أولاً');
    if (event === 'room:join' && code.trim().length < 4) return notify('اكتب كود الروم');
    setBusy(true);
    try { localStorage.setItem('alsundooq:name', name.trim()); } catch { /* ignore */ }
    const res = await call<{ code: string; token: string }>(event, { name, avatar, code });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    saveSession({ code: res.code, token: res.token });
    history.replaceState(null, '', `?room=${res.code}`);
  };

  return (
    <main className="screen home">
      <div className="logo">📦</div>
      <h1>الصندوق</h1>
      <p className="muted">خبّئ شيئاً في صندوقك… وحاول كشف صناديق الآخرين قبل أن يكشفوا صندوقك!</p>

      <label className="field">
        <span>اسمك</span>
        <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: أبو فهد" />
      </label>
      <div className="avatars">
        {AVATARS.map((a) => (
          <button key={a} className={`avatar ${a === avatar ? 'selected' : ''}`} onClick={() => setAvatar(a)} aria-label={a}>{a}</button>
        ))}
      </div>

      {!initialCode && (
        <>
          <button className="btn primary" disabled={busy} onClick={() => go('room:create')}>إنشاء روم جديد</button>
          <div className="divider">أو</div>
        </>
      )}
      <div className="join">
        <input
          value={code}
          maxLength={4}
          dir="ltr"
          className="code-input"
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABCD"
          aria-label="كود الروم"
        />
        <button className={`btn ${initialCode ? 'primary' : ''}`} disabled={busy} onClick={() => go('room:join')}>دخول</button>
      </div>
    </main>
  );
}

/* ---------------- Lobby ---------------- */

function Lobby({ s, notify, onLeave }: { s: PublicState; notify: Notify; onLeave: () => void }) {
  const isHost = s.hostId === s.you;
  const link = `${location.origin}/?room=${s.code}`;
  const share = async () => {
    const text = `تعال العب معنا "الصندوق" 📦\nالكود: ${s.code}\n${link}`;
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch { /* cancelled */ }
    }
    try { await navigator.clipboard.writeText(link); notify('تم نسخ الرابط'); } catch { notify(link); }
  };
  const start = async () => {
    const res = await call('game:start');
    if (!res.ok) notify(res.error);
  };

  return (
    <main className="screen">
      <h2>غرفة الانتظار</h2>
      <div className="code-card">
        <span className="muted">كود الروم</span>
        <strong dir="ltr" data-testid="room-code">{s.code}</strong>
        <div className="row">
          <button className="btn" onClick={share}>📤 مشاركة الدعوة</button>
          <a className="btn whatsapp" href={`https://wa.me/?text=${encodeURIComponent(`تعال العب معنا الصندوق 📦 ${link}`)}`} target="_blank" rel="noreferrer">واتساب</a>
        </div>
      </div>

      <ul className="player-list">
        {s.players.map((p) => (
          <li key={p.id} className={p.connected ? '' : 'offline'}>
            <span className="avatar-sm">{p.avatar}</span>
            <span>{p.name}{p.id === s.you && ' (أنت)'}</span>
            {p.id === s.hostId && <span className="tag">المضيف</span>}
          </li>
        ))}
      </ul>

      {isHost ? (
        <button className="btn primary" onClick={start} disabled={s.players.length < MIN_PLAYERS}>
          {s.players.length < MIN_PLAYERS ? `بانتظار ${MIN_PLAYERS - s.players.length} لاعب على الأقل` : 'ابدأ اللعبة'}
        </button>
      ) : (
        <p className="muted center">بانتظار المضيف ليبدأ اللعبة…</p>
      )}
      <button className="btn ghost" onClick={onLeave}>خروج</button>
    </main>
  );
}

/* ---------------- Item picker (used for hiding and guessing) ---------------- */

function ItemPicker({ onPick, placeholder, actionLabel }: { onPick: (item: Item) => void; placeholder: string; actionLabel: string }) {
  const [text, setText] = useState('');
  const [browse, setBrowse] = useState(false);
  const results = useMemo(() => matchItems(text, ITEMS), [text]);
  const exact = results[0] && results[0].score >= ITEM_EXACT_SCORE ? results[0].value : null;
  const categories = useMemo(() => [...new Set(ITEMS.map((i) => i.category))], []);

  return (
    <div className="picker">
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {text.trim() && (
        <>
          {exact ? (
            <p className="hint">وجدناه 👇</p>
          ) : (
            <p className="hint">ليس في القائمة بهذا الاسم. هل تقصد أحد هذه؟</p>
          )}
          <div className="choices">
            {(exact ? [exact] : results.map((r) => r.value)).map((item) => (
              <button key={item.id} className={`choice ${exact ? 'big' : ''}`} onClick={() => onPick(item)}>
                <span className="icon">{item.icon}</span> {item.name}
                {exact && <span className="action">{actionLabel}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      <button className="link" onClick={() => setBrowse((b) => !b)}>{browse ? 'إخفاء القائمة' : 'تصفح كل الأصناف'}</button>
      {browse && categories.map((c) => (
        <div key={c}>
          <h4>{c}</h4>
          <div className="choices">
            {ITEMS.filter((i) => i.category === c).map((item) => (
              <button key={item.id} className="choice" onClick={() => onPick(item)}>
                <span className="icon">{item.icon}</span> {item.name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Hiding ---------------- */

function Hide({ s, offset, notify }: { s: PublicState; offset: number; notify: Notify }) {
  const mine = me(s);
  const hidden = mine.itemId ? ITEMS_BY_ID.get(mine.itemId) : null;
  const pick = async (item: Item) => {
    const res = await call('item:hide', { itemId: item.id });
    if (!res.ok) notify(res.error);
  };
  const waiting = s.players.filter((p) => !p.hasHidden).length;

  return (
    <main className="screen">
      <div className="top"><h2>خبّئ شيئاً في صندوقك</h2><Timer deadline={s.deadline} offset={offset} /></div>
      {hidden ? (
        <div className="hidden-card">
          <div className="box closed">📦</div>
          <p>خبّأت: <strong>{hidden.icon} {hidden.name}</strong></p>
          <p className="muted">بانتظار {waiting} لاعب…</p>
          <p className="muted small">يمكنك تغييره قبل انتهاء الوقت:</p>
        </div>
      ) : (
        <p className="muted">اكتب اسم الشيء، ولا تخلي أحد يشوف شاشتك 🤫</p>
      )}
      <ItemPicker onPick={pick} placeholder="مثلاً: ملعقة، سيارة، قطة…" actionLabel="خبّئه" />
      <div className="mini-players">
        {s.players.map((p) => <span key={p.id} className={p.hasHidden ? 'done' : ''}>{p.avatar} {p.hasHidden ? '✔' : '…'}</span>)}
      </div>
    </main>
  );
}

/* ---------------- Game ---------------- */

function BoxCard({ p, s, selectable, selected, onSelect }: {
  p: PublicPlayer; s: PublicState; selectable: boolean; selected: boolean; onSelect: () => void;
}) {
  const last = s.asked[s.asked.length - 1];
  const showLatest = last && s.phase === 'guessing';
  const isTurn = s.players[s.turnIndex]?.id === p.id && (s.phase === 'asking' || s.phase === 'guessing');
  const item = p.itemId ? ITEMS_BY_ID.get(p.itemId) : null;
  const history = s.asked.filter((a) => a.answers[p.id] !== undefined);

  return (
    <button
      className={`box-card ${p.eliminated ? 'opened' : ''} ${isTurn ? 'turn' : ''} ${selected ? 'selected' : ''}`}
      disabled={!selectable}
      onClick={onSelect}
      data-testid={`box-${p.name}`}
    >
      {showLatest && (
        <div className={`answer-bubble ${last.answers[p.id]}`} key={last.questionId}>
          {ANSWER_ICON[last.answers[p.id]]} {ANSWER_TEXT[last.answers[p.id]]}
        </div>
      )}
      <div className={`box ${p.eliminated ? 'open' : 'closed'}`}>
        {p.eliminated && item ? item.icon : '📦'}
      </div>
      <div className="box-name">
        {p.avatar} {p.name}{p.id === s.you && ' (أنت)'} {!p.connected && '📴'}
      </div>
      {p.eliminated && item && <div className="revealed">{item.name}</div>}
      {p.id === s.you && !p.eliminated && item && <div className="mine">صندوقك: {item.icon} {item.name}</div>}
      {p.skipNext && !p.eliminated && <div className="tag warn">يخسر دوره القادم</div>}
      {history.length > 0 && (
        <div className="chips">
          {history.map((a) => (
            <span key={a.questionId} className={`chip ${a.answers[p.id]}`}>
              {ANSWER_ICON[a.answers[p.id]]} {ATTR_LABEL.get(QUESTIONS_BY_ID.get(a.questionId)!.attr)}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}

function Game({ s, offset, notify }: { s: PublicState; offset: number; notify: Notify }) {
  const current = s.players[s.turnIndex];
  const myTurn = current.id === s.you;
  const [target, setTarget] = useState<string | null>(null);
  const last = s.asked[s.asked.length - 1];
  const guessable = myTurn && s.phase === 'guessing';

  useEffect(() => setTarget(null), [s.turnNumber, s.phase]);

  return (
    <main className="screen game">
      <div className="top">
        <div>
          <div className="muted small">الدور {s.turnNumber}</div>
          <h2>{myTurn ? 'دورك!' : `دور ${current.avatar} ${current.name}`}</h2>
        </div>
        <Timer deadline={s.deadline} offset={offset} />
      </div>

      {s.phase === 'guessing' && last && (
        <div className="question-banner" data-testid="last-question">❓ {last.text}</div>
      )}

      <div className="boxes">
        {s.players.map((p) => (
          <BoxCard
            key={p.id}
            p={p}
            s={s}
            selectable={guessable && p.id !== s.you && !p.eliminated}
            selected={target === p.id}
            onSelect={() => setTarget(p.id)}
          />
        ))}
      </div>

      {myTurn && s.phase === 'asking' && <AskPanel s={s} notify={notify} />}
      {guessable && <GuessPanel s={s} target={target} notify={notify} />}
      {!myTurn && (
        <div className="react-bar">
          {REACTIONS.map((r) => <button key={r} onClick={() => call('reaction', { emoji: r })}>{r}</button>)}
        </div>
      )}
      {me(s).eliminated && <p className="muted center">صندوقك انكشف 😅 تقدر تتابع اللعب وتتفاعل.</p>}
    </main>
  );
}

function AskPanel({ s, notify }: { s: PublicState; notify: Notify }) {
  const [text, setText] = useState('');
  // A few random questions not asked yet, as ideas for players who are stuck.
  const ideas = useMemo(() => {
    const asked = new Set(askedAttrs(s as never));
    return QUESTIONS.filter((q) => !asked.has(q.attr)).sort(() => Math.random() - 0.5).slice(0, 4);
  }, [s.turnNumber]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ understood: boolean; candidates: { id: string; text: string }[] } | null>(null);

  const match = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const res = await call<{ understood: boolean; candidates: { id: string; text: string }[] }>('question:match', { text });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    setResult(res);
  };
  const confirm = async (questionId: string) => {
    setBusy(true);
    const res = await call('question:confirm', { questionId, typed: text });
    setBusy(false);
    if (!res.ok) notify(res.error);
  };

  return (
    <div className="panel">
      <form onSubmit={match} className="ask-form">
        <input
          autoFocus
          value={text}
          onChange={(e) => { setText(e.target.value); setResult(null); }}
          placeholder="اكتب سؤالك… مثلاً: هل هو معدن؟"
          aria-label="سؤالك"
        />
        <button className="btn primary" disabled={busy || !text.trim()}>اسأل</button>
      </form>
      {!result && (
        <div className="ideas">
          <span className="muted small">أفكار:</span>
          {ideas.map((q) => (
            <button key={q.id} className="idea" disabled={busy} onClick={() => confirm(q.id)}>{q.text}</button>
          ))}
        </div>
      )}
      {result && !result.understood && (
        <p className="hint">لم أفهم السؤال 🤔 جرّب صياغة أخرى{result.candidates.length ? '، أو اختر:' : '.'}</p>
      )}
      {result && result.understood && <p className="hint">هل تقصد:</p>}
      {result && (
        <div className="choices column">
          {result.candidates.map((c, i) => (
            <button key={c.id} className={`choice ${i === 0 && result.understood ? 'big' : ''}`} disabled={busy} onClick={() => confirm(c.id)}>
              {c.text} {i === 0 && result.understood && <span className="action">✔ نعم</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GuessPanel({ s, target, notify }: { s: PublicState; target: string | null; notify: Notify }) {
  const targetPlayer = s.players.find((p) => p.id === target);
  const submit = async (item: Item) => {
    if (!target) return;
    const res = await call<{ correct: boolean }>('guess:submit', { targetId: target, itemId: item.id });
    if (!res.ok) return notify(res.error);
    notify(res.correct ? '🎉 صح! انكشف الصندوق' : '❌ تخمين خاطئ… ستخسر دورك القادم');
  };
  const skip = async () => {
    const res = await call('guess:skip');
    if (!res.ok) notify(res.error);
  };

  return (
    <div className="panel">
      {!targetPlayer ? (
        <p className="hint">تعرف ما في صندوق أحدهم؟ اضغط على صندوقه للتخمين، أو مرّر الدور.</p>
      ) : (
        <>
          <p className="hint">ماذا يوجد في صندوق {targetPlayer.avatar} {targetPlayer.name}؟</p>
          <ItemPicker onPick={submit} placeholder="اكتب تخمينك…" actionLabel="خمّن" key={target} />
        </>
      )}
      <button className="btn ghost" onClick={skip}>تمرير الدور بدون تخمين</button>
    </div>
  );
}

/* ---------------- Results ---------------- */

function Results({ s, notify, onLeave }: { s: PublicState; notify: Notify; onLeave: () => void }) {
  const winners = s.players.filter((p) => s.winnerIds.includes(p.id));
  const name = (id: string) => s.players.find((p) => p.id === id)?.name ?? '';
  const kills = new Map<string, number>();
  for (const g of s.guesses) if (g.correct) kills.set(g.guesserId, (kills.get(g.guesserId) ?? 0) + 1);
  const topHunter = [...kills.entries()].sort((a, b) => b[1] - a[1])[0];
  const again = async () => {
    const res = await call('room:reset');
    if (!res.ok) notify(res.error);
  };

  return (
    <main className="screen">
      <div className="logo">🏆</div>
      <h2 className="center" data-testid="winner">
        {winners.length === 1 ? `الفائز: ${winners[0].avatar} ${winners[0].name}` : `تعادل بين: ${winners.map((w) => w.name).join('، ')}`}
      </h2>
      <div className="boxes">
        {s.players.map((p) => {
          const item = p.itemId ? ITEMS_BY_ID.get(p.itemId) : null;
          return (
            <div key={p.id} className={`box-card ${s.winnerIds.includes(p.id) ? 'winner' : 'opened'}`}>
              <div className="box open">{item?.icon}</div>
              <div className="box-name">{p.avatar} {p.name}</div>
              <div className="revealed">{item?.name}</div>
              {p.eliminatedBy && <div className="muted small">كشفه {name(p.eliminatedBy)}</div>}
            </div>
          );
        })}
      </div>
      <ul className="stats">
        <li>عدد الأسئلة: {s.asked.length}</li>
        <li>التخمينات: {s.guesses.length} (الصحيحة {s.guesses.filter((g) => g.correct).length})</li>
        {topHunter && <li>أمهر كاشف: {name(topHunter[0])} ({topHunter[1]})</li>}
      </ul>
      {s.hostId === s.you ? (
        <button className="btn primary" onClick={again}>جولة جديدة</button>
      ) : (
        <p className="muted center">بانتظار المضيف لبدء جولة جديدة…</p>
      )}
      <button className="btn ghost" onClick={onLeave}>خروج</button>
    </main>
  );
}
