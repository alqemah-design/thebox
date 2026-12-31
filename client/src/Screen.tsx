// TV / presenter screen: shows the whole room on a big screen (TV, laptop, projector).
// It is not a player: it never sees hidden items, and phones stay the controllers.
import QRCode from 'qrcode';
import { Avatar } from './Avatar';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ITEMS_BY_ID, QUESTIONS_BY_ID, attrLabel } from '../../src/shared/content';
import { STATE_ICON, STATE_TEXT, answerOf, shortQuestion, thingOf } from './things';
import { MYSTERY_ID } from '../../src/shared/gameEngine';
import { gameStats, leaderboard } from '../../src/shared/stats';
import type { Answer, Perks, PublicPlayer, PublicState, ShownAnswer } from '../../src/shared/types';
import { sounds, useMuted, useWakeLock } from './feedback';
import { setMusicChosen, useMusic } from './music';
import { GiftBox } from './GiftBox';
import { BoxBadges, CardBanner } from './Cards';
import { call, socket } from './socket';
import { useGameFeedback } from './useGameFeedback';
import { syncSection, useContentVersion } from './contentSync';
import { SeasonDecor, SeasonPreviewBadge, SeasonRibbon, setLook } from './look';
import { HarmonyResults, TvHarmony, TvHarmonyLobby } from './Harmony';
import { apiUrl, SITE_ORIGIN, siteHost } from './platform';
import { BrandBox, ResultBox } from './Brand';

type ScreenState = PublicState & { perks: Perks; serverNow: number };

const ANSWER_ICON: Record<ShownAnswer, string> = { yes: '✅', no: '❌', sometimes: '🤷', masked: '🙈' };
const ANSWER_TEXT: Record<ShownAnswer, string> = { yes: 'نعم', no: 'لا', sometimes: 'أحياناً', masked: 'محجوب' };
const MEDALS = ['🥇', '🥈', '🥉'];
const WATCH_KEY = 'alsundooq:screen';

export function PresenterScreen() {
  const [s, setS] = useState<ScreenState | null>(null);
  const [offset, setOffset] = useState(0);
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '');
  const [error, setError] = useState('');
  const [reactions, setReactions] = useState<{ key: number; emoji: string }[]>([]);
  const [muted, setMuted] = useMuted();
  const music = useMusic();

  useWakeLock(true);
  const fitRef = useFitScreen(s);
  useGameFeedback(s);
  useContentVersion();
  // The TV loads the section the room plays, like the phones.
  useEffect(() => {
    if (s) syncSection(s.section ?? 'general', s.perks?.contentVersion);
  }, [s?.section, s?.perks?.contentVersion, !!s]);

  const watch = async (c: string) => {
    setError('');
    const res = await call<{ code: string }>('screen:watch', { code: c });
    if (!res.ok) {
      setError(res.error);
      try { sessionStorage.removeItem(WATCH_KEY); } catch { /* ignore */ }
      return;
    }
    try { sessionStorage.setItem(WATCH_KEY, res.code); } catch { /* ignore */ }
    history.replaceState(null, '', `/tv?room=${res.code}`);
  };

  useEffect(() => {
    const onUpdate = (st: ScreenState) => {
      setS(st);
      setOffset(st.serverNow - Date.now());
    };
    const onClosed = () => {
      setS(null);
      setError('انتهت الغرفة');
      try { sessionStorage.removeItem(WATCH_KEY); } catch { /* ignore */ }
    };
    const onReaction = (r: { emoji: string }) => {
      const key = Math.random();
      sounds.pop();
      setReactions((l) => [...l, { key, emoji: r.emoji }]);
      setTimeout(() => setReactions((l) => l.filter((x) => x.key !== key)), 2500);
    };
    // Resume watching after a reconnect or reload.
    const onConnect = () => {
      let saved = '';
      try { saved = sessionStorage.getItem(WATCH_KEY) ?? ''; } catch { /* ignore */ }
      // /tv?room=XXXX (e.g. «على هذا الجهاز» or Chromecast from the host's phone) starts at once.
      const fromLink = new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '';
      if (saved || fromLink.length === 4) watch(saved || fromLink);
    };
    socket.on('screen:update', onUpdate);
    socket.on('screen:closed', onClosed);
    socket.on('reaction', onReaction);
    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off('screen:update', onUpdate);
      socket.off('screen:closed', onClosed);
      socket.off('reaction', onReaction);
      socket.off('connect', onConnect);
    };
  }, []);

  // The owner's season and TV mode: once at start, then with every room update.
  useEffect(() => {
    call<{ config?: { look?: Parameters<typeof setLook>[0] } }>('app:config', {}).then((r) => r.ok && setLook(r.config?.look)).catch(() => {});
  }, []);
  useEffect(() => setLook(s?.perks?.look), [s?.perks?.look?.season, s?.perks?.look?.theme, s?.perks?.look?.tvMode, s?.perks?.look?.music, s?.perks?.look?.musicVolume]);

  if (!s) {
    return (
      <main className="tv tv-start">
        <SeasonDecor where="home" tv />
        <SeasonPreviewBadge />
        <SeasonRibbon />
        <BrandBox className="tv-start-logo" size={120} alt="الصندوق" priority />
        <h1>شاشة العرض</h1>
        <Pairing onLinked={watch} />
        {error && <p className="error-text" role="alert">{error}</p>}
        <details className="tv-manual">
          <summary>أو اكتب كود الغرفة بنفسك</summary>
        <form className="join" onSubmit={(e) => { e.preventDefault(); if (code.length === 4) watch(code); }}>
          <input
            value={code}
            maxLength={4}
            dir="ltr"
            className="code-input"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
            placeholder="ABCD"
            aria-label="كود الغرفة"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn primary" disabled={code.length !== 4}>اعرض</button>
        </form>
        </details>
        <a className="link" href="/">→ الرجوع للعبة</a>
      </main>
    );
  }

  return (
    <main className={`tv tv-phase-${s.phase}`} ref={fitRef}>
      <SeasonDecor where={s.phase === 'lobby' ? 'home' : 'inside'} tv />
      <SeasonPreviewBadge />
      <h1 className="sr-only">شاشة العرض، لعبة الصندوق</h1>
      <header className="tv-bar">
        <div className="tv-brand"><BrandBox size={64} priority /> <strong>الصندوق</strong></div>
        <div className="tv-code">الكود <strong dir="ltr">{s.code}</strong></div>
        <div className="tv-tools">
          {s.deadline && <TvTimer deadline={s.deadline} readUntil={s.phase === 'guessing' ? s.guessFrom ?? null : null} offset={offset} />}
          <button className="tv-icon" onClick={() => setMuted(!muted)} aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}>{muted ? '🔇' : '🔊'}</button>
          {music.allowed && (
            <button className="tv-icon" data-testid="tv-music" data-playing={music.playing} aria-pressed={music.on} onClick={() => setMusicChosen(!music.on)}
              aria-label={music.on ? 'إيقاف الموسيقى' : 'تشغيل الموسيقى'}>{music.on ? '🎵' : '🔕'}</button>
          )}
          <button
            className="tv-icon"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}
            aria-label="ملء الشاشة"
          >⛶</button>
        </div>
      </header>

      {s.phase === 'lobby' && <TvLobby s={s} />}
      {s.phase === 'hiding' && <TvHiding s={s} />}
      {(s.phase === 'asking' || s.phase === 'answering' || s.phase === 'guessing' || s.phase === 'judging') && (s.mode === 'challenge' ? <TvChallenge s={s} /> : <TvPlay s={s} />)}
      {(s.phase === 'writing' || s.phase === 'revealing') && <TvHarmony s={s} />}
      {s.phase === 'finished' && (s.mode === 'harmony' && s.harmony ? <section className="tv-results"><HarmonyResults s={s} tv /></section> : <TvResults s={s} />)}

      <div className="reactions" aria-hidden>
        {reactions.map((r) => (
          <span key={r.key} className="float tv-float" style={{ insetInlineStart: `${(r.key * 80 + 10).toFixed(0)}%` }}>{r.emoji}</span>
        ))}
      </div>
    </main>
  );
}

/**
 * Keep the whole screen on the TV: when what is shown is taller or wider than the screen (many players,
 * a small or zoomed TV), everything is made smaller (sizes are in em) until it fits; never larger than
 * its normal size. Measured again on every change of the game and of the window.
 */
function useFitScreen(dep: unknown) {
  const ref = useRef<HTMLElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const again = () => setTick((t) => t + 1);
    window.addEventListener('resize', again);
    document.addEventListener('fullscreenchange', again);
    return () => {
      window.removeEventListener('resize', again);
      document.removeEventListener('fullscreenchange', again);
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let fit = 1;
    el.style.setProperty('--fit', '1');
    for (let i = 0; i < 6; i++) {
      const h = el.scrollHeight / el.clientHeight;
      const w = el.scrollWidth / el.clientWidth;
      const over = Math.max(h, w);
      if (over <= 1.005) break;
      fit = Math.max(0.3, fit / over * 0.98);
      el.style.setProperty('--fit', fit.toFixed(3));
    }
    // A part marked data-fit-part (the results tables) keeps to its own space and shrinks alone, so a long
    // table does not make the whole screen small (the winner, the boxes, the pictures). Too tall or too wide
    // (names have a least width there) both count.
    el.querySelectorAll<HTMLElement>('[data-fit-part]').forEach((part) => {
      let own = 1;
      part.style.setProperty('--part', '1');
      for (let i = 0; i < 6 && part.clientHeight > 0; i++) {
        let over = Math.max(part.scrollHeight / part.clientHeight, part.scrollWidth / part.clientWidth);
        // A name cut too short in its row counts as too wide (the row keeps its width, its contents shrink).
        part.querySelectorAll<HTMLElement>('.who').forEach((w) => {
          if (w.clientWidth > 0) over = Math.max(over, w.scrollWidth / w.clientWidth);
        });
        if (over <= 1.005) break;
        own = Math.max(0.35, own / over * 0.98);
        part.style.setProperty('--part', own.toFixed(3));
      }
    });
  }, [dep, tick]);
  return ref;
}

/** While the answers are being read (readUntil), counts down that pause first, then the guess time. */
function TvTimer({ deadline, readUntil, offset }: { deadline: number; readUntil: number | null; offset: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const reading = !!readUntil && now + offset < readUntil;
  const secs = Math.max(0, Math.ceil(((reading ? readUntil : deadline) - (now + offset)) / 1000));
  if (reading) return <div className="timer tv-timer" data-testid="tv-reading">📖 {secs}</div>;
  return <div className={`timer tv-timer ${secs <= 10 ? 'urgent' : ''}`}>⏱ {secs}</div>;
}

function JoinQr({ code }: { code: string }) {
  const [src, setSrc] = useState('');
  const link = `${SITE_ORIGIN}/?room=${code}`;
  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#1d1438', light: '#fff8ec' } }).then(setSrc).catch(() => {});
  }, [link]);
  return (
    <div className="qr-card">
      {src && <img src={src} alt={`رمز QR للانضمام إلى الغرفة ${code}`} width={260} height={260} />}
      <div className="qr-text">
        <span>امسح الرمز بكاميرا الجوال</span>
        <span className="muted">أو افتح <strong dir="ltr">{siteHost()}</strong> واكتب الكود</span>
        <strong className="big-code" dir="ltr">{code}</strong>
      </div>
    </div>
  );
}

function TvLobby({ s }: { s: ScreenState }) {
  const online = s.players.filter((p) => p.connected);
  return (
    <section className="tv-lobby">
      <div>
        <h2 className="tv-title">انضموا للعبة! 🎉</h2>
        <JoinQr code={s.code} />
      </div>
      <div>
        <h3 className="tv-sub">اللاعبون ({s.players.length}/{s.perks.maxPlayers}) · جاهز {online.filter((p) => p.ready).length} من {online.length}</h3>
        <ul className="tv-players">
          {s.players.map((p, i) => (
            <li key={p.id} className={`${p.ready ? 'ready' : ''} ${p.connected ? '' : 'offline'}`}>
              <GiftBox theme={i} size={60} tag={p.avatar} />
              <span className="tv-who"><Avatar a={p.avatar} size={72} tv /> {p.name}</span>
              <small>{!p.connected ? '📴' : p.ready ? '✅ جاهز' : '⏳'}{p.id === s.hostId && ' · المضيف'}</small>
            </li>
          ))}
        </ul>
        <TvHarmonyLobby s={s} />
        <p className="muted">المضيف يبدأ اللعبة من جواله</p>
      </div>
    </section>
  );
}

function TvHiding({ s }: { s: ScreenState }) {
  const cards = !!s.cardDeck?.length;
  return (
    <section className="tv-center">
      <h2 className="tv-title">{s.section === 'football' ? 'كل لاعب يخبّئ لاعب كرة قدم في صندوقه ⚽' : s.section === 'artists' ? 'كل لاعب يخبّئ فناناً في صندوقه 🎤' : s.section === 'cities' ? 'كل لاعب يخبّئ عاصمة في صندوقه 🏙️' : s.section === 'cars' ? 'كل لاعب يخبّئ سيارة في صندوقه 🚗' : s.section === 'brands' ? 'كل لاعب يخبّئ براند في صندوقه 🏷️' : 'كل لاعب يخبّئ شيئاً في صندوقه 🤫'}{cards && ' ويسحب كرت مساعدة 🃏'}</h2>
      <ul className="tv-players">
        {s.players.map((p, i) => (
          <li key={p.id} className={p.hasHidden && (!cards || p.hasCard) ? 'ready' : ''}>
            <GiftBox theme={i} size={72} tag={p.avatar} shake={p.hasHidden} />
            <span className="tv-who"><Avatar a={p.avatar} size={80} tv /> {p.name}</span>
            <small>{p.hasHidden ? '✅ خبّأ' : '… يفكّر'}{cards && p.hasCard ? ' · 🃏' : ''}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TvBox({ p, i, s }: { p: PublicPlayer; i: number; s: ScreenState }) {
  const last = s.asked[s.asked.length - 1];
  const latest = last && tvQuestionShown(s) ? answerOf(last, p.id) : undefined;
  const showLatest = !!latest;
  const isTurn = s.players[s.turnIndex]?.id === p.id;
  const item = thingOf(p);
  const history = s.asked.filter((a) => answerOf(a, p.id)).slice(-6).reverse();
  return (
    <div className={`tv-box ${p.eliminated ? 'opened' : ''} ${isTurn ? 'turn' : ''}`}>
      {latest && <div className={`answer-bubble ${latest}`} key={last.questionId}>{STATE_ICON[latest]} {STATE_TEXT[latest]}</div>}
      <GiftBox theme={i} open={p.eliminated} icon={item?.icon} tag={p.avatar} shake={!!showLatest} size={100} key={`${p.id}-${s.asked.length}`} />
      <strong className="tv-name"><Avatar a={p.avatar} size={72} tv /> {p.name}{!p.connected && ' 📴'}</strong>
      {p.eliminated && item && <span className="revealed">{p.left ? '🚪 خارج · ' : ''}{item.name}</span>}
      <BoxBadges p={p} />
      <div className="chips">
        {history.map((a) => {
          const ans = answerOf(a, p.id)!;
          return <span key={a.questionId} className={`chip ${ans}`}>{STATE_ICON[ans]} {a.free ? shortQuestion(a.text) : attrLabel(QUESTIONS_BY_ID.get(a.questionId)?.attr ?? '')}</span>;
        })}
      </div>
    </div>
  );
}

const tvQuestionShown = (s: ScreenState) => {
  const last = s.asked[s.asked.length - 1];
  return !!last && (s.phase === 'answering' || s.phase === 'guessing' || s.phase === 'judging' || (s.phase === 'asking' && last.turn === s.turnNumber));
};

function TvPlay({ s }: { s: ScreenState }) {
  const current = s.players[s.turnIndex];
  const last = s.asked[s.asked.length - 1];
  const lastGuess = s.guesses[s.guesses.length - 1];
  const name = (id: string) => s.players.find((p) => p.id === id)?.name ?? '';
  return (
    <section className="tv-play">
      <div className="tv-turn">
        <span className="muted">الدور {s.turnNumber}</span>
        <h2>دور <Avatar a={current.avatar} size={88} tv /> {current.name}</h2>
        {s.phase === 'asking' && <span className="muted">يكتب سؤاله…</span>}
        {s.phase === 'answering' && <span className="muted">اللاعبون يجاوبون عن صناديقهم…</span>}
        {s.phase === 'guessing' && <span className="muted">يقرر هل يخمّن صندوقاً…</span>}
        {s.phase === 'judging' && s.pendingGuess && (
          <span className="muted">⚖️ تخمين «{s.pendingGuess.text}» لصندوق {name(s.pendingGuess.targetId)}… بانتظار حكم صاحب الصندوق</span>
        )}
      </div>
      <CardBanner s={s} tv />
      {last && tvQuestionShown(s) ? (
        <div className="question-banner tv-question">❓ {last.text}</div>
      ) : lastGuess && lastGuess.turn === s.turnNumber - 1 ? (
        <div className={`tv-guess ${lastGuess.correct ? 'yes' : 'no'}`}>
          {lastGuess.correct
            ? `🎯 انكشف صندوق ${name(lastGuess.targetId)}! كشفه: ${name(lastGuess.guesserId)}`
            : `💨 تخمين ${name(lastGuess.guesserId)}: «${lastGuess.text ?? ITEMS_BY_ID.get(lastGuess.itemId)?.name}» لصندوق ${name(lastGuess.targetId)}… خطأ`}
        </div>
      ) : null}
      <div className="tv-grid" style={{ ['--cols' as string]: Math.min(s.players.length > 8 ? 6 : 4, s.players.length) }}>
        {s.players.map((p, i) => <TvBox key={p.id} p={p} i={i} s={s} />)}
      </div>
    </section>
  );
}

function TvResults({ s }: { s: ScreenState }) {
  const winners = s.players.filter((p) => s.winnerIds.includes(p.id));
  const rows = gameStats(s);
  const board = leaderboard(s.series);
  const index = (id: string) => s.players.findIndex((p) => p.id === id);
  return (
    <section className="tv-results">
      <div className="tv-winner">
        <ResultBox joy={winners.length > 0} />
        <h2 className="tv-title tv-winner-line">
          {s.mode === 'challenge'
            ? winners.length ? <><span>🎯 الفائز بتخمين الصندوق:</span><span className="tv-winner-who"><Avatar a={winners[0].avatar} size={130} tv /> {winners[0].name}</span></> : 'الصندوق انتصر! لم يخمّنه أحد'
            : winners.length === 1 ? <><span>🏆 الفائز:</span><span className="tv-winner-who"><Avatar a={winners[0].avatar} size={130} tv /> {winners[0].name}</span></> : `تعادل: ${winners.map((w) => w.name).join('، ')}`}
        </h2>
        {s.mode === 'challenge' && s.mysteryItemId ? (
          <div className="mystery-reveal">
            <GiftBox theme={7} open icon={ITEMS_BY_ID.get(s.mysteryItemId)?.icon} size={200} />
            <strong>{ITEMS_BY_ID.get(s.mysteryItemId)?.name}</strong>
          </div>
        ) : (
        <div className="tv-reveal">
          {s.players.map((p, i) => (
            <div key={p.id} className={s.winnerIds.includes(p.id) ? 'win' : ''}>
              <GiftBox theme={i} open icon={thingOf(p)?.icon ?? ''} size={52} />
              <span className="tv-who"><Avatar a={p.avatar} size={64} tv /> {p.name}</span>
              <small>{thingOf(p)?.name ?? ''}</small>
            </div>
          ))}
        </div>
        )}
      </div>
      <TvTables
        games={s.series.gamesPlayed}
        round={
          <ol className={`stat-rows ${rows.length > 5 ? 'two-cols' : ''}`}>
            {rows.map((r) => (
              <li key={r.id} className={r.won ? 'win' : ''}>
                <span className="rank">{MEDALS[r.rank - 1] ?? r.rank}</span>
                <span className="who"><strong><span className="av-badge"><Avatar a={r.avatar} size={88} tv /><GiftBox theme={index(r.id)} size={34} /></span> <span className="nm">{r.name}</span></strong><small className="nums"><span>❓ {r.questionsAsked}</span><span>🎯 {r.correctGuesses}</span></small></span>
                <span className="points" dir="ltr">+{r.points}</span>
              </li>
            ))}
          </ol>
        }
        all={
          <ol className={`stat-rows ${board.length > 5 ? 'two-cols' : ''}`}>
            {board.map((t, i) => (
              <li key={t.id} className={i === 0 ? 'win' : ''}>
                <span className="rank">{MEDALS[i] ?? i + 1}</span>
                <span className="who"><strong><Avatar a={t.avatar} size={88} tv /> <span className="nm">{t.name}</span></strong><small>فاز {t.wins} من {t.games}</small></span>
                <span className="points">{t.points}</span>
              </li>
            ))}
          </ol>
        }
      />
    </section>
  );
}

/** How long each results table stays on the TV before the other one takes its place. */
const TABLE_SWAP_MS = 8000;

/**
 * The two results tables take turns in one place, each shown alone and large, instead of both squeezed
 * together. Both stay laid out (the hidden one invisible), so the space never jumps when they swap. After
 * the first game there is only «this round», shown alone with nothing to swap.
 */
function TvTables({ games, round, all }: { games: number; round: ReactNode; all: ReactNode }) {
  const both = games > 1;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    if (!both) return;
    const t = setInterval(() => setShown((v) => 1 - v), TABLE_SWAP_MS);
    return () => clearInterval(t);
  }, [both, games]);
  const titles = ['هذه الجولة', `كل الجولات (${games})`];
  if (!both) {
    return (
      <div className="tv-tables" data-fit-part>
        <div className="stats-card"><h3>{titles[0]}</h3>{round}</div>
      </div>
    );
  }
  return (
    <div className="tv-tables" data-fit-part>
      <div className="tv-tabs">
        {titles.map((t, i) => (
          <span key={i} className={shown === i ? 'on' : ''}>
            {t}
            {shown === i && <i key={`${games}-${shown}`} className="tv-tab-time" style={{ animationDuration: `${TABLE_SWAP_MS}ms` }} />}
          </span>
        ))}
      </div>
      <div className="tv-swap">
        <div className={`stats-card ${shown === 0 ? 'on' : ''}`} aria-hidden={shown !== 0}>{round}</div>
        <div className={`stats-card ${shown === 1 ? 'on' : ''}`} aria-hidden={shown !== 1}>{all}</div>
      </div>
    </div>
  );
}

function TvChallenge({ s }: { s: ScreenState }) {
  const current = s.players[s.turnIndex];
  const last = s.asked[s.asked.length - 1];
  const lastGuess = s.guesses[s.guesses.length - 1];
  const order = [...s.players.slice(s.turnIndex), ...s.players.slice(0, s.turnIndex)].filter((p) => !p.eliminated);
  const who = (id: string) => s.players.find((p) => p.id === id)?.name ?? '';
  return (
    <section className="tv-challenge">
      <div className="tv-challenge-box">
        <div className="tv-turn">
          <span className="muted">تحدي الصندوق الواحد · الدور {s.turnNumber} من {s.maxTurns}</span>
          <h2>دور <Avatar a={current.avatar} size={88} tv /> {current.name}</h2>
        </div>
        <div className="mystery">
          {s.phase === 'guessing' && last && (
            <div className={`answer-bubble ${last.answers[MYSTERY_ID]}`} key={last.questionId}>
              {ANSWER_ICON[last.answers[MYSTERY_ID]]} {ANSWER_TEXT[last.answers[MYSTERY_ID]]}
            </div>
          )}
          <GiftBox theme={7} size={240} shake={s.phase === 'guessing'} key={s.asked.length} />
        </div>
        {s.phase === 'guessing' && last ? (
          <div className="question-banner tv-question">❓ {last.text}</div>
        ) : lastGuess && !lastGuess.correct && lastGuess.turn === s.turnNumber - 1 ? (
          <div className="tv-guess no">💨 تخمين {who(lastGuess.guesserId)}: «{ITEMS_BY_ID.get(lastGuess.itemId)?.name}»… خطأ، والدور القادم يفوته</div>
        ) : null}
        <ol className="turn-order tv-order">
          {order.map((p, i) => (
            <li key={p.id} className={`${i === 0 ? 'now' : ''} ${p.skipNext ? 'skip' : ''}`}>
              <span><Avatar a={p.avatar} size={64} tv /></span> <span>{p.name}</span> {p.skipNext && <small>⏭️ الدور القادم يفوته</small>}
            </li>
          ))}
        </ol>
      </div>
      <div className="tv-clues">
        <h3 className="tv-sub">ما نعرفه عن الصندوق</h3>
        <ol className="answer-list">
          {[...s.asked].reverse().slice(0, 10).map((a) => (
            <li key={a.questionId} className={a.answers[MYSTERY_ID]}>
              <span className="q">{a.text}</span>
              <span className={`pill ${a.answers[MYSTERY_ID]}`}>{ANSWER_ICON[a.answers[MYSTERY_ID]]} {ANSWER_TEXT[a.answers[MYSTERY_ID]]}</span>
            </li>
          ))}
        </ol>
        {s.asked.length === 0 && <p className="muted">أول سؤال قادم…</p>}
      </div>
    </section>
  );
}

/* ---------------- Pairing: the TV shows a number, the host links it from the game ---------------- */

const POLL_MS = 2000;

/** Shows a 4-digit number and a QR code; when the room's host links it, starts showing the room. */
function Pairing({ onLinked }: { onLinked: (room: string) => void }) {
  const [pair, setPair] = useState<{ code: string; key: string; expiresAt: number } | null>(null);
  const [qr, setQr] = useState('');
  const [failed, setFailed] = useState('');

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: { code: string; key: string; expiresAt: number } | null = null;

    const fresh = async () => {
      try {
        const res = await fetch(apiUrl('/api/screens'), { method: 'POST' }).then((r) => r.json());
        if (stopped) return;
        if (!res.ok) throw new Error(res.error);
        current = res;
        setPair(res);
        setFailed('');
        const link = `${SITE_ORIGIN}/?tv=${res.code}`;
        QRCode.toDataURL(link, { margin: 1, width: 320, color: { dark: '#1d1438', light: '#fff8ec' } }).then(setQr).catch(() => {});
      } catch (err) {
        if (stopped) return;
        setFailed(err instanceof Error && err.message ? err.message : 'تعذّر الاتصال، نحاول مرة أخرى…');
        current = null;
      }
      timer = setTimeout(poll, POLL_MS);
    };

    const poll = async () => {
      if (stopped) return;
      if (!current || Date.now() > current.expiresAt - 5000) return fresh();
      try {
        const res = await fetch(apiUrl(`/api/screens/${current.code}?key=${encodeURIComponent(current.key)}`), { cache: 'no-store' });
        if (res.status === 410) return fresh();
        const body = await res.json();
        if (body.ok && body.room) {
          stopped = true;
          onLinked(body.room);
          return;
        }
      } catch {
        /* offline for a moment: keep trying */
      }
      timer = setTimeout(poll, POLL_MS);
    };

    fresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <section className="pairing" data-testid="pairing">
      <div className="pair-main">
        <p className="pairing-lead">من جوال منشئ الغرفة: اضغط <strong>📺 اعرض على التلفزيون</strong> واكتب هذا الرقم</p>
        <div className="pair-code" dir="ltr" data-testid="pair-code" aria-label={pair ? `رقم الشاشة ${pair.code.split('').join(' ')}` : 'جارٍ تجهيز الرقم'}>
          {pair ? pair.code : '····'}
        </div>
      </div>
      {qr && (
        <div className="pair-qr">
          <img src={qr} alt="" width={180} height={180} />
          <small className="muted">أو امسح الرمز بكاميرا الجوال</small>
        </div>
      )}
      {failed && <p className="muted small">{failed}</p>}
    </section>
  );
}
