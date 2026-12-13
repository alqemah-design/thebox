import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ITEMS_BY_ID, QUESTIONS_BY_ID, attrLabel, enabledItems, enabledQuestions } from '../../src/shared/content';
import { BOT_HUMANS_LIMIT, BOT_MAX, FREE_ITEM_MAX, FREE_QUESTION_MAX, MAX_PLAYERS, MIN_PLAYERS, MYSTERY_ID, askedAttrs } from '../../src/shared/gameEngine';
import { ITEM_EXACT_SCORE, matchItems } from '../../src/shared/matcher';
import { AVATARS, NAME_MAX, REACTIONS } from '../../src/shared/sanitize';
import { avatarLabel, avatarText } from '../../src/shared/avatars';
import { Avatar, AvatarChoice } from './Avatar';
import { TvCastButton, usePendingTv } from './TvCast';
import { BoxBadges, CardBanner, CardDraw, CardReminder, CardSecrets, CardUseButton, CardsToggle } from './Cards';
import type { Answer, GameMode, Item, PublicPlayer, PublicState, SectionId, ShownAnswer } from '../../src/shared/types';
import { GUESS_POINTS, SOMETIMES_POINTS, WIN_POINTS, YES_POINTS, gameStats, leaderboard } from '../../src/shared/stats';
import { ANSWER_CHOICES, STATE_ICON, STATE_TEXT, answerOf, shortQuestion, thingOf } from './things';
import { AccountBar, Paywall, SignIn, loadAccountToken, useAccount, } from './account';
import { sounds, useMuted, useWakeLock } from './feedback';
import { GiftBox } from './GiftBox';
import { HarmonyLobby, HarmonyResults, HarmonyReveal, HarmonyWriting } from './Harmony';
import { GuestCta, ShareResult } from './ShareResult';
import { readRef, roomCreated } from './track';
import { InstallButton } from './install';
import { LandingHero, LandingSections, Tour, shouldAutoShowTour } from './Landing';
import { call, leaveRoomQuietly, loadSession, saveSession, socket } from './socket';
import { useGameFeedback } from './useGameFeedback';
import { SITE_ORIGIN, isApp, isNative } from './platform';
import { sectionLoaded, syncSection, useContentVersion } from './contentSync';
import { UpdateBanner } from './update';
import { ModeButton, SeasonDecor, SeasonRibbon, setLook } from './look';
import { PLAYABLE_SECTIONS, SECTION_LABELS, sectionAccess } from '../../src/shared/sectionLabels';

type State = PublicState & { serverNow: number };

const ANSWER_ICON: Record<ShownAnswer, string> = { yes: '✅', no: '❌', sometimes: '🤷', masked: '🙈' };
const ANSWER_TEXT: Record<ShownAnswer, string> = { yes: 'نعم', no: 'لا', sometimes: 'أحياناً', masked: 'محجوب' };

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [reactions, setReactions] = useState<{ key: number; emoji: string; from: string }[]>([]);
  const [clockOffset, setClockOffset] = useState(0);
  const [muted, setMuted] = useMuted();
  useContentVersion();
  // The room says which section it plays and its content version: load that section (in the lobby
  // already, so it is there when hiding starts), and again whenever the owner changes it.
  useEffect(() => {
    if (state) syncSection(state.section ?? 'general', state.perks?.contentVersion);
  }, [state?.section, state?.perks?.contentVersion, !!state]);
  // Keep the phone's screen on while the game is open (power saving would otherwise dim and lock it).
  useWakeLock(true);
  useGameFeedback(state);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 3000);
  };
  // Opened by scanning a TV's QR code: the room goes to that TV once this player hosts one.
  const pendingTv = usePendingTv(state, notify);

  useEffect(() => {
    const onState = (s: State) => {
      setState(s);
      setClockOffset(s.serverNow - Date.now());
    };
    const onConnect = async () => {
      setConnected(true);
      const session = loadSession();
      // Opened from an invite to another room: the invite wins. Leave the old room (e.g. a finished
      // round the player closed without pressing «خروج») instead of going back to it.
      const invited = new URLSearchParams(location.search).get('room')?.trim().toUpperCase().slice(0, 4);
      if (session && invited && invited !== session.code.toUpperCase()) {
        saveSession(null);
        leaveRoomQuietly(session);
        return;
      }
      if (session) {
        const res = await call('room:rejoin', session);
        if (!res.ok && res.code !== 'rate_limited' && res.error !== 'انقطع الاتصال، حاول مرة أخرى') {
          saveSession(null);
          setState(null);
          notify(`${res.error}. ابدأ من جديد أو ادخل بكود الروم`);
        }
      }
    };
    const onReaction = (r: { from: string; emoji: string }) => {
      const key = Math.random();
      sounds.pop();
      setReactions((list) => [...list, { ...r, key }]);
      setTimeout(() => setReactions((list) => list.filter((x) => x.key !== key)), 2500);
    };
    socket.on('state:update', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', () => setConnected(false));
    socket.on('reaction', onReaction);
    const onKicked = () => {
      saveSession(null);
      setState(null);
      history.replaceState(null, '', '/');
      notify('أخرجك المضيف من الروم');
    };
    socket.on('kicked', onKicked);
    const onClosed = () => {
      saveSession(null);
      setState(null);
      history.replaceState(null, '', '/');
      notify('أغلق المشرف هذا الروم');
    };
    socket.on('room:closed', onClosed);
    if (socket.connected) onConnect();
    return () => {
      socket.off('kicked', onKicked);
      socket.off('room:closed', onClosed);
      socket.off('state:update', onState);
      socket.off('connect', onConnect);
      socket.off('reaction', onReaction);
    };
  }, []);

  const leave = async () => {
    await call('room:leave');
    saveSession(null);
    setState(null);
    history.replaceState(null, '', '/');
  };

  // The owner may switch the season on or off while a room is open.
  useEffect(() => setLook(state?.perks?.look), [state?.perks?.look?.season, state?.perks?.look?.tvMode]);

  let screen;
  if (!state) screen = <Home notify={notify} />;
  else if (state.phase === 'lobby') screen = <Lobby s={state} notify={notify} onLeave={leave} />;
  else if (state.phase === 'hiding') screen = <Hide s={state} offset={clockOffset} notify={notify} />;
  else if (state.phase === 'writing') screen = <HarmonyWriting s={state} offset={clockOffset} notify={notify} />;
  else if (state.phase === 'revealing') screen = <HarmonyReveal s={state} offset={clockOffset} notify={notify} />;
  else if (state.phase === 'finished') screen = <Results s={state} notify={notify} onLeave={leave} />;
  else if (state.mode === 'challenge') screen = <ChallengeGame s={state} offset={clockOffset} notify={notify} onLeave={leave} />;
  else screen = <Game s={state} offset={clockOffset} notify={notify} onLeave={leave} />;

  return (
    <div className="app">
      {/* One main heading for screen readers (each screen's visible title is an h2). */}
      {state && <header><h1 className="sr-only">لعبة الصندوق، روم {state.code}</h1></header>}
      {!connected && <div className="banner">جارٍ إعادة الاتصال…</div>}
      <UpdateBanner inGame={!!state && state.phase !== 'lobby' && state.phase !== 'finished'} />
      <SeasonDecor />
      <ModeButton />
      <button className="mute-btn" onClick={() => setMuted(!muted)} aria-label={muted ? 'تشغيل الصوت والاهتزاز' : 'كتم الصوت والاهتزاز'} title={muted ? 'تشغيل الصوت' : 'كتم الصوت'}>
        {muted ? '🔇' : '🔊'}
      </button>
      {pendingTv && !state && (
        <div className="announcement tv-pending" role="status">📺 التلفزيون جاهز: أنشئ روماً وسيُعرض عليه تلقائياً</div>
      )}
      {state && state.phase !== 'lobby' && <TvCastButton s={state} notify={notify} compact />}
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

/** Seconds left of the pause after the answers show, before the player may guess or pass (0 = none). */
function useReading(s: PublicState, offset: number) {
  return useCountdown(s.phase === 'guessing' ? s.guessFrom ?? null : null, offset);
}

function ReadingPanel({ secs, mine }: { secs: number; mine: boolean }) {
  return (
    <div className="panel waiting-panel" role="status" data-testid="reading">
      📖 {mine ? 'اقرأ الإجابات… بعد قليل تختار: تخمّن أو تمرّر الدور' : 'وقت قراءة الإجابات'} ({secs})
    </div>
  );
}

function Timer({ deadline, offset, tick = false }: { deadline: number | null; offset: number; tick?: boolean }) {
  const secs = useCountdown(deadline, offset);
  useEffect(() => {
    if (tick && secs > 0 && secs <= 5) sounds.tick();
  }, [secs, tick]);
  return <div className={`timer ${secs <= 10 ? 'urgent' : ''}`}>⏱ {secs}</div>;
}

const me = (s: PublicState) => s.players.find((p) => p.id === s.you)!;

/* ---------------- Home ---------------- */

function Home({ notify }: { notify: Notify }) {
  const [initialCode, setInitialCode] = useState(() => new URLSearchParams(location.search).get('room')?.toUpperCase().slice(0, 4) ?? '');
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('alsundooq:name') ?? ''; } catch { return ''; }
  });
  const [avatar, setAvatar] = useState(() => {
    try {
      const saved = localStorage.getItem('alsundooq:avatar');
      if (saved && AVATARS.includes(saved)) return saved;
    } catch { /* ignore */ }
    return AVATARS[Math.floor(Math.random() * AVATARS.length)];
  });
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const { config, account, signedIn, logout, refresh } = useAccount();
  const [showSignIn, setShowSignIn] = useState(false);
  const [paywall, setPaywall] = useState(false);
  const [subscribeOnly, setSubscribeOnly] = useState(false);
  const needsAccount = !!config?.requireAccount;
  const nameRef = useRef<HTMLInputElement>(null);
  // A guest who pressed «افتح غرفتك الخاصة» (?ref=guest): straight to the start card, no tour.
  const [ref] = useState(readRef);
  // First visit (not from an invite link): show the short tour once.
  const [tour, setTour] = useState(() => !initialCode && ref !== 'guest' && shouldAutoShowTour());
  useEffect(() => {
    if (ref !== 'guest' || initialCode) return;
    history.replaceState(null, '', '/');
    setTimeout(() => document.getElementById('start')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
  }, []);
  /** Scroll to the start card and put the cursor in the name field. */
  const toStart = () => {
    document.getElementById('start')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 400);
  };

  // Back from the payment page: tell the player how it went.
  useEffect(() => {
    const pay = new URLSearchParams(location.search).get('pay');
    if (!pay) return;
    const messages: Record<string, string> = {
      success: '✅ تم الدفع وتفعيل اشتراكك. شكراً لك!',
      pending: '⏳ الدفع قيد التأكيد، سيتفعّل اشتراكك خلال دقائق',
      failed: '❌ لم يكتمل الدفع. إذا خُصم المبلغ من حسابك تواصل معنا، وإلا حاول مرة أخرى',
      cancelled: 'ألغيت الدفع',
    };
    const q = new URLSearchParams(location.search);
    const bought = q.get('gift');
    const pack = q.get('pack');
    if (pay === 'success' && bought) setGiftBought(bought.slice(0, 20));
    else if (pay === 'success' && pack === 'harmony') notify('✅ تم الدفع وفُتحت صناديق التناغم 🤝 لك للأبد. شكراً لك!');
    else if (pay === 'success' && pack && SECTION_LABELS[pack as SectionId]) notify(`✅ تم الدفع وفُتح قسم ${SECTION_LABELS[pack as SectionId].title} لك للأبد. شكراً لك!`);
    else if (messages[pay]) notify(messages[pay]);
    history.replaceState(null, '', '/');
    refresh();
  }, []);
  const [giftBought, setGiftBought] = useState('');

  const go = async (event: 'room:create' | 'room:join') => {
    if (!name.trim()) return notify('اكتب اسمك أولاً');
    if (event === 'room:join' && code.trim().length < 4) return notify('اكتب كود الروم');
    if (event === 'room:create' && needsAccount) {
      if (!account) return setShowSignIn(true);
      if (!account.paid && account.freeLeft <= 0) return setPaywall(true);
    }
    setBusy(true);
    try {
      localStorage.setItem('alsundooq:name', name.trim());
      localStorage.setItem('alsundooq:avatar', avatar);
    } catch { /* ignore */ }
    const res = await call<{ code: string; token: string }>(event, { name, avatar, code, accountToken: loadAccountToken() });
    setBusy(false);
    if (!res.ok) {
      if (res.code === 'payment_required') return setPaywall(true);
      if (res.code === 'unauthorized') { await refresh(); return setShowSignIn(true); }
      return notify(res.error);
    }
    saveSession({ code: res.code, token: res.token });
    history.replaceState(null, '', `?room=${res.code}`);
    if (event === 'room:create') roomCreated();
  };

  return (
    <main className={`screen home ${initialCode ? 'invite' : 'landing'}`}>
      {initialCode ? (
        <header className="invite-head">
          <h1 className="sr-only">دعوة للعب في الصندوق</h1>
          <SeasonRibbon />
          <img className="brand-logo" src="/brand/logo-256.webp" alt="الصندوق" width={150} height={150} />
          <p className="muted">أنت مدعو للعب! اكتب اسمك واضغط «دخول».</p>
        </header>
      ) : (
        <LandingHero onStart={toStart} onTour={() => setTour(true)} />
      )}
      <section id="start" className="start-card" aria-label="ابدأ اللعب">
      {config?.announcement && <div className="announcement" role="note">📣 {config.announcement}</div>}
      {config?.maintenance && <div className="announcement warn" role="note">🛠️ اللعبة في صيانة قصيرة: لا يمكن إنشاء رومات جديدة الآن</div>}

      <label className="field">
        <span>اسمك</span>
        <input
          ref={nameRef}
          value={name}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          onChange={(e) => {
            setName(e.target.value);
            // Remembered as typed, so it survives a trip to the payment page or a reload.
            try { localStorage.setItem('alsundooq:name', e.target.value.trim()); } catch { /* ignore */ }
          }}
          placeholder="مثلاً: أبو فهد"
        />
      </label>
      <div className="avatars">
        {AVATARS.map((a) => (
          <button key={a} className={`avatar ${a === avatar ? 'selected' : ''}`} onClick={() => setAvatar(a)} aria-label={avatarLabel(a)} aria-pressed={a === avatar}><AvatarChoice a={a} /></button>
        ))}
      </div>

      {!initialCode && (
        <>
          {needsAccount && account && config && (
            <AccountBar account={account} config={config} onLogout={logout} onSubscribe={() => { setPaywall(true); setSubscribeOnly(true); }} />
          )}
          {giftBought && (
            <div className="panel gift-done" role="status" data-testid="gift-bought">
              <h3>🎁 شكراً لك! هذا كود الهدية</h3>
              <p className="gift-code" dir="ltr">{giftBought}</p>
              <p className="muted small">أرسلناه لبريدك أيضاً. أعطه لمن تريد: يسجّل دخوله ثم يضغط «عندي كود هدية».</p>
              <div className="row">
                <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(giftBought); notify('تم نسخ الكود'); } catch { notify(giftBought); } }}>📋 نسخ الكود</button>
                <button className="btn ghost" onClick={() => setGiftBought('')}>تم</button>
              </div>
            </div>
          )}
          {paywall ? (
            <Paywall config={config} exhausted={!subscribeOnly} signedIn={!!account} owned={account?.packs}
              onRedeemed={(a, days) => { signedIn(loadAccountToken() ?? '', a); setPaywall(false); setSubscribeOnly(false); notify(`🎁 تم تفعيل الهدية: ${days} يوماً من الاشتراك`); }}
              onBought={(a, msg) => { signedIn(loadAccountToken() ?? '', a); setPaywall(false); setSubscribeOnly(false); notify(msg); }}
              onClose={() => { setPaywall(false); setSubscribeOnly(false); }} />
          ) : showSignIn ? (
            <SignIn
              notify={notify}
              onCancel={() => setShowSignIn(false)}
              onDone={(token, a) => { signedIn(token, a); setShowSignIn(false); notify('تم تسجيل الدخول ✅'); }}
            />
          ) : (
            <button className="btn primary" disabled={busy} onClick={() => go('room:create')}>إنشاء روم جديد</button>
          )}
          <div className="divider">أو</div>
        </>
      )}
      <div className="join">
        <input
          value={code}
          maxLength={4}
          dir="ltr"
          className="code-input"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && go('room:join')}
          placeholder="ABCD"
          aria-label="كود الروم"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className={`btn ${initialCode ? 'primary' : ''}`} disabled={busy} onClick={() => go('room:join')}>دخول</button>
      </div>
      <p className="muted small center">الكود ٤ أحرف إنجليزية، تجده عند صاحب الروم</p>
      {!initialCode && !isApp && (
        <a className="btn tv-btn start-tv" href="/tv">
          📺 شاشة التلفزيون
          <small>اعرض اللعبة على التلفزيون أو اللابتوب ليتابعها الجميع</small>
        </a>
      )}
      {!isApp && <InstallButton />}
      {initialCode && (
        <button className="link center-link" onClick={() => { setInitialCode(''); setCode(''); history.replaceState(null, '', '/'); }}>
          أو أنشئ روماً خاصاً بك
        </button>
      )}
      </section>
      {!initialCode && <LandingSections onStart={toStart} onTour={() => setTour(true)} />}
      {tour && <Tour onClose={() => { setTour(false); toStart(); }} />}
    </main>
  );
}

/* ---------------- Lobby ---------------- */

function Lobby({ s, notify, onLeave }: { s: PublicState; notify: Notify; onLeave: () => void }) {
  const isHost = s.hostId === s.you;
  const mine = me(s);
  const link = `${SITE_ORIGIN}/?room=${s.code}`;
  const online = s.players.filter((p) => p.connected);
  const readyCount = online.filter((p) => p.ready).length;
  const allReady = readyCount === online.length;
  const enough = online.length >= MIN_PLAYERS;
  const kick = async (id: string, name: string, bot?: boolean) => {
    if (!bot && !confirm(`إخراج ${name} من الروم؟`)) return;
    const res = await call('player:kick', { playerId: id });
    if (!res.ok) notify(res.error);
  };

  // Tell everyone when someone new joins.
  const [known, setKnown] = useState(() => new Set(s.players.map((p) => p.id)));
  const botsBefore = useRef(s.players.filter((p) => p.bot).map((p) => p.id));
  useEffect(() => {
    const joined = s.players.filter((p) => !known.has(p.id));
    // A 4th person joined: the computer players made room for them.
    const robotsLeft = botsBefore.current.some((id) => !s.players.some((p) => p.id === id)) && !s.players.some((p) => p.bot) && joined.length > 0;
    botsBefore.current = s.players.filter((p) => p.bot).map((p) => p.id);
    if (joined.length) {
      notify(`انضم ${joined.map((p) => `${avatarText(p.avatar)} ${p.name}`.trim()).join('، ')} 🎉${robotsLeft ? ' وخرج الروبوت ليفسح له المكان 🤖' : ''}`);
      setKnown(new Set(s.players.map((p) => p.id)));
    }
  }, [s.players]);

  const share = async () => {
    const text = `تعال العب معنا "الصندوق" 📦\nالكود: ${s.code}\n${link}`;
    // The app: the phone's own share sheet.
    if (isNative && (await import('./native').then((n) => n.shareLink(`تعال العب معنا "الصندوق" 📦\nالكود: ${s.code}`, link)).catch(() => false))) return;
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch { /* cancelled */ }
    }
    try { await navigator.clipboard.writeText(link); notify('تم نسخ الرابط'); } catch { notify(link); }
  };
  const [paywall, setPaywall] = useState<false | { pack?: string }>(false);
  const { config, account, signedIn: setAccount } = useAccount();
  const start = async () => {
    const res = await call('game:start');
    if (!res.ok) {
      if (res.code === 'payment_required') return setPaywall({});
      notify(res.error);
    }
  };
  const toggleReady = async () => {
    const res = await call('player:ready', { ready: !mine.ready });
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

      <div className="lobby-head">
        <span>اللاعبون ({s.players.filter((p) => !p.bot).length}/{s.perks?.maxPlayers ?? MAX_PLAYERS})</span>
        <span className={`ready-count ${allReady ? 'all' : ''}`} data-testid="ready-count">جاهز {readyCount} من {online.length}</span>
      </div>
      <ul className="player-list">
        {s.players.map((p, i) => (
          <li key={p.id} className={`${p.connected ? '' : 'offline'} ${p.bot ? 'bot' : ''}`} data-testid={p.bot ? 'bot-player' : undefined}>
            <GiftBox theme={i} size={40} />
            <span className="avatar-sm"><Avatar a={p.avatar} size={42} /></span>
            <span>{p.name}{p.id === s.you && ' (أنت)'}</span>
            {p.id === s.hostId && <span className="tag">المضيف</span>}
            <span className={`status ${p.ready && p.connected ? 'ready' : ''}`}>
              {p.bot ? '🤖 كمبيوتر' : !p.connected ? '📴 غير متصل' : p.ready ? '✅ جاهز' : '⏳ ينتظر'}
            </span>
            {isHost && p.id !== s.you && (
              <button className="kick" onClick={() => kick(p.id, p.name, p.bot)} aria-label={`إخراج ${p.name}`}>✕</button>
            )}
          </li>
        ))}
        {s.mode !== 'harmony' && <BotSlot s={s} notify={notify} />}
        {s.players.length < MAX_PLAYERS && (
          <li className="slot">
            <span className="dots"><i /><i /><i /></span> بانتظار انضمام لاعبين… شارك الكود
          </li>
        )}
      </ul>

      {paywall && (
        <Paywall config={config} pack={paywall.pack} exhausted={!paywall.pack} signedIn={!!account} owned={account?.packs} onClose={() => setPaywall(false)}
          onRedeemed={(a, days) => { setAccount(loadAccountToken() ?? '', a); setPaywall(false); notify(`🎁 تم تفعيل الهدية: ${days} يوماً من الاشتراك`); }}
          onBought={(a, msg) => { setAccount(loadAccountToken() ?? '', a); setPaywall(false); notify(msg); }} />
      )}
      <AvatarSwitcher s={s} notify={notify} />
      {s.mode !== 'harmony' && <SectionPicker s={s} notify={notify} packs={config?.offer?.packs.map((p) => p.section) ?? []} onBuy={(pack) => setPaywall({ pack })} />}
      <ModePicker s={s} notify={notify} packs={config?.offer?.packs.map((p) => p.section) ?? []} onLocked={(pack) => setPaywall({ pack })} />
      {s.mode === 'harmony' ? <HarmonyLobby s={s} notify={notify} /> : <CardsToggle s={s} notify={notify} />}
      {isHost && !s.perks?.presenterLocked ? (
        <TvCastButton s={s} notify={notify} />
      ) : (
        <div className="tv-tip">
          {s.perks?.presenterLocked ? (
            <span>📺 شاشة العرض على التلفزيون 🔒 للمشتركين</span>
          ) : s.perks?.screens ? (
            <span>📺 الروم معروض على {s.perks.screens === 1 ? 'شاشة' : `${s.perks.screens} شاشات`} ✅</span>
          ) : (
            <span>📺 منشئ الروم يستطيع عرض اللعبة على التلفزيون ليتابعها الجميع</span>
          )}
        </div>
      )}
      {isHost ? (
        <div className="host-panel">
          {!enough ? (
            <p className="muted center">تحتاج {MIN_PLAYERS} لاعبين متصلين على الأقل للبدء</p>
          ) : allReady ? (
            <p className="muted center">الجميع جاهز! 🎉</p>
          ) : (
            <p className="muted center">بعض اللاعبين لم يجهزوا بعد. تقدر تبدأ الآن أو تنتظرهم.</p>
          )}
          <button className="btn primary" onClick={start} disabled={!enough}>
            {allReady || !enough ? 'ابدأ اللعبة 🚀' : `ابدأ الآن (${readyCount} من ${online.length} جاهزين)`}
          </button>
        </div>
      ) : (
        <>
          <button className={`btn ${mine.ready ? '' : 'primary'}`} onClick={toggleReady}>
            {mine.ready ? 'لست جاهزاً بعد' : 'أنا جاهز ✋'}
          </button>
          <p className="muted center">المضيف يبدأ اللعبة متى ما شاف الجميع جاهز</p>
        </>
      )}
      <button className="btn ghost" onClick={onLeave}>خروج</button>
    </main>
  );
}


/**
 * «🤖 الروبوت»: the host adds a computer player while the room has fewer than 4 people (at most 2),
 * in every section except free play. Removed with ✕ like anyone, or by itself when a 4th person joins.
 */
function BotSlot({ s, notify }: { s: PublicState; notify: Notify }) {
  const [busy, setBusy] = useState(false);
  if (s.hostId !== s.you || !s.perks?.botAvailable || s.section === 'free') return null;
  const people = s.players.filter((p) => !p.bot).length;
  const bots = s.players.length - people;
  if (people >= BOT_HUMANS_LIMIT || bots >= BOT_MAX) return null;
  const add = async () => {
    setBusy(true);
    const res = await call('bot:add');
    setBusy(false);
    if (!res.ok) notify(res.error);
  };
  return (
    <li className="slot bot-slot">
      <button className="btn" onClick={add} disabled={busy} data-testid="add-bot">🤖 أضف {bots ? 'روبوتاً ثانياً' : 'الروبوت'}</button>
      <span className="muted small">يلعب معكم إذا كنتم أقل من {BOT_HUMANS_LIMIT} أشخاص</span>
    </li>
  );
}

/* ---------------- Item picker (used for hiding and guessing) ---------------- */

function ItemPicker({ onPick, placeholder, actionLabel, section, suggest = true }: {
  /** The thing picked, and what the player had typed (kept for the owner when it is not a known name). */
  onPick: (item: Item, typed: string) => void;
  placeholder: string;
  actionLabel: string;
  section: SectionId;
  /** Off (from the admin panel): no «did you mean» list and no browse list, only the exact name. */
  suggest?: boolean;
}) {
  const [text, setText] = useState('');
  const [browse, setBrowse] = useState(false);
  const cv = useContentVersion();
  const results = useMemo(() => matchItems(text, enabledItems(section)), [text, cv, section]);
  const exact = results[0] && results[0].score >= ITEM_EXACT_SCORE ? results[0].value : null;
  const categories = useMemo(() => [...new Set(enabledItems(section).map((i) => i.category))], [cv, section]);

  return (
    <div className="picker">
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {text.trim() && (
        <>
          {exact ? (
            <p className="hint">وجدناه 👇</p>
          ) : suggest ? (
            <p className="hint">ليس في القائمة بهذا الاسم. هل تقصد أحد هذه؟</p>
          ) : (
            <p className="hint">لم نجده بهذا الاسم: اكتبه كاملاً أو بطريقة أخرى</p>
          )}
          <div className="choices">
            {(exact ? [exact] : suggest ? results.map((r) => r.value) : []).map((item) => (
              <button key={item.id} className={`choice ${exact ? 'big' : ''}`} onClick={() => onPick(item, text)}>
                <span className="icon">{item.icon}</span> {item.name}
                {exact && <span className="action">{actionLabel}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {suggest && <button className="link" onClick={() => setBrowse((b) => !b)}>{browse ? 'إخفاء القائمة' : section === 'general' ? 'تصفح كل الأصناف' : `تصفح كل ${SECTION_LABELS[section].many}`}</button>}
      {suggest && browse && categories.map((c) => (
        <div key={c}>
          <h4>{c}</h4>
          <div className="choices">
            {enabledItems(section).filter((i) => i.category === c).map((item) => (
              <button key={item.id} className="choice" onClick={() => onPick(item, text)}>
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

const hardItems = (section: SectionId) => enabledItems(section).filter((i) => i.hard);
const sectionOfState = (s: PublicState): SectionId => s.section ?? 'general';

function Hide({ s, offset, notify }: { s: PublicState; offset: number; notify: Notify }) {
  if (s.section === 'free') return <FreeHide s={s} offset={offset} notify={notify} />;
  return <ItemHide s={s} offset={offset} notify={notify} />;
}

/** Free play: write anything at all; nobody else sees it until the box opens. */
function FreeHide({ s, offset, notify }: { s: PublicState; offset: number; notify: Notify }) {
  const mine = me(s);
  const myIndex = s.players.findIndex((p) => p.id === s.you);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = s.players.filter((p) => !p.hasHidden).length;
  const hide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const res = await call('free:hide', { text });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    setText('');
  };
  return (
    <main className="screen">
      <div className="top"><h2>اكتب ما تخبّئه ✍️</h2><Timer deadline={s.deadline} offset={offset} /></div>
      <div className="hidden-card">
        <GiftBox theme={myIndex} open={!!mine.freeItem} icon="✍️" size={120} />
        {mine.freeItem ? (
          <>
            <p>خبّأت: <strong data-testid="my-free-item">{mine.freeItem}</strong></p>
            <p className="muted">{waiting ? `بانتظار ${waiting} لاعب…` : '✅ الكل جاهز، تبدأ الجولة…'}</p>
            <p className="muted small">يمكنك تغييره قبل انتهاء الوقت:</p>
          </>
        ) : (
          <p className="muted">اكتب أي شيء: شخص، مكان، أكلة، فيلم… أنت من يجاوب على الأسئلة عنه، فاختر شيئاً تعرفه 🤫</p>
        )}
      </div>
      <form className="ask-form" onSubmit={hide}>
        <input autoFocus value={text} maxLength={FREE_ITEM_MAX} onChange={(e) => setText(e.target.value)} placeholder="مثلاً: برج خليفة، الكبسة، قطتي مشمش…" aria-label="ما تخبّئه" />
        <button className="btn primary" disabled={busy || !text.trim()}>خبّئه</button>
      </form>
      <p className="small muted">اكتبه بالاسم الذي يعرفه الجميع: إذا كتب أحد نفس الاسم ينكشف صندوقك مباشرة، وإذا كتبه بطريقة أخرى تحكم أنت هل هو صحيح.</p>
      <div className="mini-players">
        {s.players.map((p) => <span key={p.id} className={p.hasHidden ? 'done' : ''}><Avatar a={p.avatar} /> {p.hasHidden ? '✔' : '…'}</span>)}
      </div>
    </main>
  );
}

function ItemHide({ s, offset, notify }: { s: PublicState; offset: number; notify: Notify }) {
  const mine = me(s);
  const hidden = mine.itemId ? ITEMS_BY_ID.get(mine.itemId) : null;
  const myIndex = s.players.findIndex((p) => p.id === s.you);
  const section = sectionOfState(s);
  const labels = SECTION_LABELS[section];
  const [ideas, setIdeas] = useState(() => shuffle(hardItems(section)).slice(0, 4));
  const cv = useContentVersion();
  // The section arrived after this screen opened: offer its ideas.
  useEffect(() => {
    if (!ideas.length) setIdeas(shuffle(hardItems(section)).slice(0, 4));
  }, [cv]);
  const hideSuggest = s.perks?.hideSuggestions !== false;
  const pick = async (item: Item, typed: string) => {
    const res = await call('item:hide', { itemId: item.id, typed });
    if (!res.ok) notify(res.error);
  };
  // With cards, a player is done once they have hidden an item and drawn a card.
  const cards = !!s.cardDeck?.length;
  const done = (p: PublicPlayer) => p.hasHidden && (!cards || !!p.hasCard);
  const waiting = s.players.filter((p) => !done(p)).length;

  return (
    <main className="screen">
      <div className="top"><h2>{labels.hideTitle}</h2><Timer deadline={s.deadline} offset={offset} /></div>
      {hidden ? (
        <div className="hidden-card">
          <GiftBox theme={myIndex} open icon={hidden.icon} size={120} />
          <p>خبّأت: <strong>{hidden.icon} {hidden.name}</strong></p>
          <p className="muted">{waiting ? `بانتظار ${waiting} لاعب…` : '✅ الكل جاهز، تبدأ الجولة…'}</p>
          <p className="muted small">يمكنك تغييره قبل انتهاء الوقت:</p>
        </div>
      ) : (
        <div className="hidden-card">
          <GiftBox theme={myIndex} size={120} />
          <p className="muted">{labels.hideLine}، ولا تخلي أحد يشوف شاشتك 🤫</p>
          {cards && <p className="muted small">بعدها تسحب كرت مساعدة 🃏</p>}
        </div>
      )}
      {hidden && <CardDraw s={s} notify={notify} />}
      {!sectionLoaded(section) && <p className="hint" role="status">⏳ جارٍ تحميل {labels.many}…</p>}
      <ItemPicker onPick={pick} section={section} suggest={hideSuggest} placeholder={labels.placeholder} actionLabel="خبّئه" />
      {!hideSuggest ? null : s.perks?.hardItemsLocked ? (
        <div className="ideas hard-ideas locked"><span className="small">🔥 الأشياء الصعبة 🔒 متاحة عندما يكون صاحب الروم مشتركاً</span></div>
      ) : (
        <div className="ideas hard-ideas">
          <span className="small">🔥 تبي تصعّبها؟</span>
          {ideas.map((item) => (
            <button key={item.id} className="idea" onClick={() => pick(item, '')}>{item.icon} {item.name}</button>
          ))}
          <button className="idea more" onClick={() => setIdeas(shuffle(hardItems(section)).slice(0, 4))} aria-label="أفكار أخرى">🔄</button>
        </div>
      )}
      <div className="mini-players">
        {s.players.map((p) => <span key={p.id} className={done(p) ? 'done' : ''}><Avatar a={p.avatar} /> {done(p) ? '✔' : '…'}</span>)}
      </div>
    </main>
  );
}

function shuffle<T>(list: T[]): T[] {
  return [...list].sort(() => Math.random() - 0.5);
}


/* ---------------- Game ---------------- */

const CHIP_LIMIT = 4;

function BoxCard({ p, index, s, selected, onOpen }: {
  p: PublicPlayer; index: number; s: PublicState; selected: boolean; onOpen: () => void;
}) {
  const last = s.asked[s.asked.length - 1];
  const latest = last && questionShown(s) ? answerOf(last, p.id) : undefined;
  const showLatest = !!latest;
  const isTurn = s.players[s.turnIndex]?.id === p.id && s.phase !== 'lobby' && s.phase !== 'hiding' && s.phase !== 'finished';
  const item = thingOf(p);
  const history = s.asked.filter((a) => answerOf(a, p.id) !== undefined);
  const recent = history.slice(-CHIP_LIMIT).reverse();

  return (
    <button
      className={`box-card ${p.eliminated ? 'opened' : ''} ${isTurn ? 'turn' : ''} ${selected ? 'selected' : ''}`}
      onClick={onOpen}
      data-testid={`box-${p.name}`}
      aria-label={`عرض صندوق ${p.name}`}
    >
      {latest && (
        <div className={`answer-bubble ${latest}`} key={last.questionId}>
          {STATE_ICON[latest]} {STATE_TEXT[latest]}
        </div>
      )}
      <GiftBox theme={index} open={p.eliminated} icon={item?.icon} shake={!!showLatest} tag={p.avatar} size={92} key={`${p.id}-${s.asked.length}`} />
      <div className="box-name">
        <Avatar a={p.avatar} size={30} /> {p.name}{p.id === s.you && ' (أنت)'} {!p.connected && '📴'}
      </div>
      {p.eliminated && item && <div className="revealed">{item.name}</div>}
      {p.id === s.you && !p.eliminated && item && <div className="mine">صندوقك: {item.icon} {item.name}</div>}
      {p.skipNext && !p.eliminated && <div className="tag warn">{(p.skipMore ?? 0) > 0 ? 'يخسر دوريه القادمين' : 'يخسر دوره القادم'}</div>}
      <BoxBadges p={p} />
      {recent.length > 0 && (
        <div className="chips">
          {recent.map((a) => {
            const ans = answerOf(a, p.id)!;
            return (
              <span key={a.questionId} className={`chip ${ans}`}>
                {STATE_ICON[ans]} {a.free ? shortQuestion(a.text) : attrLabel(QUESTIONS_BY_ID.get(a.questionId)?.attr ?? '')}
              </span>
            );
          })}
          {history.length > CHIP_LIMIT && <span className="chip more">+{history.length - CHIP_LIMIT}</span>}
        </div>
      )}
      <span className="expand-hint" aria-hidden>⤢</span>
    </button>
  );
}

/**
 * Full-screen view of one box with every answer so far.
 * Swipe sideways (scroll-snap) to move between players; back returns to the grid.
 */
function BoxViewer({ s, start, onClose, canGuess, onGuess }: {
  s: PublicState; start: number; onClose: () => void; canGuess: (p: PublicPlayer) => boolean; onGuess: (id: string) => void;
}) {
  const [index, setIndex] = useState(start);
  const track = useRef<HTMLDivElement>(null);

  // Jump to the starting box without animation.
  useLayoutEffect(() => {
    track.current?.children[start]?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'instant' as ScrollBehavior });
  }, []);

  // Phone back gesture / browser back closes the viewer.
  useEffect(() => {
    history.pushState({ viewer: true }, '');
    let closed = false;
    const onPop = () => { closed = true; onClose(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') history.back();
      // Right-to-left: the right arrow goes to the previous box, the left arrow to the next.
      if (e.key === 'ArrowLeft') goRef.current(indexRef.current + 1);
      if (e.key === 'ArrowRight') goRef.current(indexRef.current - 1);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      // Closed for another reason (round ended): drop the history entry we added.
      if (!closed && history.state?.viewer) history.back();
    };
  }, []);

  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    const i = Math.round(Math.abs(el.scrollLeft) / el.clientWidth);
    if (i !== index) setIndex(Math.min(i, s.players.length - 1));
  };
  const go = (i: number) => {
    const target = (i + s.players.length) % s.players.length;
    track.current?.children[target]?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'smooth' });
  };
  const goRef = useRef(go);
  goRef.current = go;
  const indexRef = useRef(index);
  indexRef.current = index;

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="عرض الصندوق">
      <div className="viewer-top">
        <button className="btn back" onClick={() => history.back()}>→ كل الصناديق</button>
        <span className="muted" dir="ltr" data-testid="viewer-count">{index + 1} / {s.players.length}</span>
      </div>

      <div className="viewer-track" ref={track} onScroll={onScroll}>
        {s.players.map((p, i) => {
          const item = thingOf(p);
          const rows = [...s.asked].reverse().filter((a) => answerOf(a, p.id) !== undefined);
          const count = (a: Answer) => s.asked.filter((q) => q.answers[p.id] === a).length;
          return (
            <section className="viewer-page" key={p.id} aria-label={`صندوق ${p.name}`}>
              <div className="viewer-hero">
                <GiftBox theme={i} open={p.eliminated} icon={item?.icon} tag={p.avatar} size={150} />
                <h2><Avatar a={p.avatar} size={34} /> {p.name}{p.id === s.you && ' (أنت)'}</h2>
                {p.eliminated && item && <div className="revealed big">{item.icon} {item.name}</div>}
                {p.id === s.you && !p.eliminated && item && <div className="mine">صندوقك: {item.icon} {item.name}</div>}
                {s.asked.length > 0 && (
                  <div className="tally">
                    <span className="chip yes">✅ {count('yes')}</span>
                    <span className="chip no">❌ {count('no')}</span>
                    <span className="chip sometimes">🤷 {count('sometimes')}</span>
                    {s.asked.some((q) => q.answers[p.id] === 'masked') && <span className="chip masked">🙈 {s.asked.filter((q) => q.answers[p.id] === 'masked').length}</span>}
                  </div>
                )}
                {canGuess(p) && (
                  <button className="btn primary" onClick={() => onGuess(p.id)}>🎯 خمّن هذا الصندوق</button>
                )}
                {p.locked && !p.eliminated && <p className="hint">🔒 مقفل: لا أحد يستطيع تخمينه حتى يرجع الدور لـ{p.name}</p>}
              </div>
              {rows.length === 0 ? (
                <p className="muted center">لم يُسأل أي سؤال بعد</p>
              ) : (
                <ol className="answer-list">
                  {rows.map((a) => {
                    const asker = s.players.find((x) => x.id === a.askerId);
                    const ans = answerOf(a, p.id)!;
                    return (
                      <li key={a.questionId} className={ans}>
                        <span className="q">
                          {a.text}
                          <small>سأله <Avatar a={asker?.avatar} /> {asker?.name}</small>
                        </span>
                        <span className={`pill ${ans}`}>{STATE_ICON[ans]} {STATE_TEXT[ans]}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          );
        })}
      </div>

      <div className="viewer-nav">
        <button className="nav-btn" onClick={() => go(index - 1)} aria-label="الصندوق السابق">›</button>
        <div className="dots-nav">
          {s.players.map((p, i) => (
            <button key={p.id} className={i === index ? 'on' : ''} onClick={() => go(i)} aria-label={p.name} />
          ))}
        </div>
        <button className="nav-btn" onClick={() => go(index + 1)} aria-label="الصندوق التالي">‹</button>
      </div>
    </div>
  );
}

/** The latest question stays on screen while it is answered and until the next turn's question. */
const questionShown = (s: PublicState) => {
  const last = s.asked[s.asked.length - 1];
  return !!last && (s.phase === 'answering' || s.phase === 'guessing' || s.phase === 'judging' || (s.phase === 'asking' && last.turn === s.turnNumber));
};

function Game({ s, offset, notify, onLeave }: { s: PublicState; offset: number; notify: Notify; onLeave: () => void }) {
  const [reactBusy, setReactBusy] = useState(false);
  const react = async (emoji: string) => {
    if (reactBusy) return;
    setReactBusy(true);
    setTimeout(() => setReactBusy(false), 1200);
    const res = await call('reaction', { emoji });
    if (!res.ok && res.code !== 'rate_limited') notify(res.error);
  };
  const quit = () => {
    if (confirm('تبي تطلع من الجولة؟ صندوقك بينكشف وتخرج من اللعب.')) onLeave();
  };
  const current = s.players[s.turnIndex];
  const myTurn = current.id === s.you;
  const [target, setTarget] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const last = s.asked[s.asked.length - 1];
  const reading = useReading(s, offset);
  const guessable = myTurn && s.phase === 'guessing' && !reading;

  useEffect(() => setTarget(null), [s.turnNumber, s.phase]);
  // When my turn to ask starts, bring me back to the grid so I see the question box.
  useEffect(() => {
    if (myTurn && s.phase === 'asking' && viewing !== null) history.back();
  }, [myTurn, s.phase, s.turnNumber]);

  const canGuess = (p: PublicPlayer) => guessable && p.id !== s.you && !p.eliminated && !p.locked;
  // ➕: the first of two questions this turn stays on screen while the second is asked.
  const showQuestion = questionShown(s);
  const free = s.section === 'free';

  return (
    <main className="screen game">
      <div className="top">
        <div>
          <div className="muted small">الدور {s.turnNumber}</div>
          <h2>{myTurn ? 'دورك!' : <>دور <Avatar a={current.avatar} size={30} /> {current.name}</>}</h2>
        </div>
        <Timer deadline={reading ? s.guessFrom ?? null : s.deadline} offset={offset} tick={myTurn && !reading} />
      </div>

      <CardBanner s={s} />
      {showQuestion && (
        <div className="question-banner" data-testid="last-question">❓ {last.text}</div>
      )}
      {s.phase === 'answering' && <AnswerPanel s={s} notify={notify} />}
      {s.phase === 'judging' && <JudgePanel s={s} notify={notify} />}
      {reading > 0 && <ReadingPanel secs={reading} mine={myTurn} />}
      {guessable && <GuessPanel s={s} target={target} setTarget={setTarget} canGuess={canGuess} notify={notify} />}

      <div className={`boxes ${s.players.length > 8 ? 'many' : ''}`}>
        {s.players.map((p, i) => (
          <BoxCard key={p.id} p={p} index={i} s={s} selected={target === p.id} onOpen={() => setViewing(i)} />
        ))}
      </div>
      <p className="muted small center">اضغط على أي صندوق لعرض كل إجاباته</p>

      {myTurn && <CardUseButton s={s} notify={notify} />}
      {myTurn && s.phase === 'asking' && (free ? <FreeAskPanel key={s.asked.length} notify={notify} /> : <AskPanel key={s.asked.length} s={s} notify={notify} />)}
      {!myTurn && <CardReminder s={s} />}
      <CardSecrets s={s} />
      {!myTurn && (
        <div className="react-bar">
          {REACTIONS.map((r) => <button key={r} disabled={reactBusy} onClick={() => react(r)} aria-label={`تفاعل ${r}`}>{r}</button>)}
        </div>
      )}
      {me(s).eliminated && <p className="muted center">صندوقك انكشف 😅 تقدر تتابع اللعب وتتفاعل.</p>}
      <button className="btn ghost" onClick={quit}>خروج من الجولة</button>

      {viewing !== null && (
        <BoxViewer
          s={s}
          start={viewing}
          onClose={() => setViewing(null)}
          canGuess={canGuess}
          onGuess={(id) => { setTarget(id); history.back(); }}
        />
      )}
    </main>
  );
}


function AskPanel({ s, notify }: { s: PublicState; notify: Notify }) {
  const [text, setText] = useState('');
  // A few random questions not asked yet, as ideas for players who are stuck.
  const ideas = useMemo(() => {
    const asked = new Set(askedAttrs(s as never));
    return enabledQuestions(sectionOfState(s)).filter((q) => !asked.has(q.attr)).sort(() => Math.random() - 0.5).slice(0, 4);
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

  // ➕: the second question of this turn.
  const second = s.asked.some((a) => a.turn === s.turnNumber && a.askerId === s.you);
  return (
    <div className="panel">
      {second && <p className="hint">➕ اسأل سؤالك الإضافي</p>}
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

/** Free play: the question in the player's own words. The box owners answer it themselves. */
function FreeAskPanel({ notify }: { notify: Notify }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const res = await call('free:ask', { text });
    setBusy(false);
    if (!res.ok) notify(res.error);
  };
  return (
    <div className="panel">
      <form onSubmit={ask} className="ask-form">
        <input autoFocus value={text} maxLength={FREE_QUESTION_MAX} onChange={(e) => setText(e.target.value)} placeholder="اكتب أي سؤال… مثلاً: لونه أخضر؟" aria-label="سؤالك" />
        <button className="btn primary" disabled={busy || !text.trim()}>اسأل</button>
      </form>
      <p className="small muted">سؤال يُجاب بنعم أو لا أو أحياناً. كل لاعب يجاوب عن صندوقه بنفسه.</p>
    </div>
  );
}

/** Free play: answering the question about your own box (others see who is still thinking). */
function AnswerPanel({ s, notify }: { s: PublicState; notify: Notify }) {
  const last = s.asked[s.asked.length - 1];
  const [busy, setBusy] = useState(false);
  if (!last) return null;
  const awaiting = s.players.filter((p) => last.awaiting?.includes(p.id));
  const mine = me(s);
  const answer = async (a: Answer) => {
    setBusy(true);
    const res = await call('free:answer', { answer: a });
    setBusy(false);
    if (!res.ok) notify(res.error);
  };
  if (last.awaiting?.includes(s.you)) {
    return (
      <div className="panel answer-panel" role="group" aria-label="أجب عن صندوقك">
        <p className="hint">أجب عن صندوقك{mine.freeItem ? <> (<strong>{mine.freeItem}</strong>)</> : null} بصدق:</p>
        <div className="answer-choices">
          {ANSWER_CHOICES.map((a) => (
            <button key={a} className={`btn answer-btn ${a}`} disabled={busy} onClick={() => answer(a)}>{STATE_ICON[a]} {STATE_TEXT[a]}</button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="panel waiting-panel" role="status">
      <span className="small muted">بانتظار إجابة:</span>
      {awaiting.map((p) => <span key={p.id} className="chip waiting"><Avatar a={p.avatar} /> {p.name}</span>)}
    </div>
  );
}

/** Free play: a guess in other words waits for the box owner to say if it is right. */
function JudgePanel({ s, notify }: { s: PublicState; notify: Notify }) {
  const g = s.pendingGuess;
  const [busy, setBusy] = useState(false);
  if (!g) return null;
  const guesser = s.players.find((p) => p.id === g.guesserId);
  const owner = s.players.find((p) => p.id === g.targetId);
  const judge = async (correct: boolean) => {
    setBusy(true);
    const res = await call('free:judge', { correct });
    setBusy(false);
    if (!res.ok) notify(res.error);
  };
  if (g.targetId === s.you) {
    return (
      <div className="panel judge-panel" role="group" aria-label="هل التخمين صحيح؟">
        <p className="hint"><Avatar a={guesser?.avatar} /> {guesser?.name} يخمّن أن في صندوقك: <strong>«{g.text}»</strong></p>
        <p className="small muted">أنت خبّأت: {me(s).freeItem}. هل هذا تخمين صحيح؟</p>
        <div className="answer-choices two">
          <button className="btn answer-btn yes" disabled={busy} onClick={() => judge(true)}>✅ صح، انكشف صندوقي</button>
          <button className="btn answer-btn no" disabled={busy} onClick={() => judge(false)}>❌ خطأ</button>
        </div>
      </div>
    );
  }
  return (
    <div className="panel waiting-panel" role="status" data-testid="judging">
      ⚖️ {guesser?.name} خمّن «{g.text}» لصندوق {owner?.name}… بانتظار حكم {owner?.name}
    </div>
  );
}

/**
 * After their question, the player guesses a box or passes: two big buttons right under the
 * question (players used to forget the «pass» button at the bottom). «Guess» lists the boxes that
 * can be guessed, then the field to type the guess.
 */
function GuessPanel({ s, target, setTarget, canGuess, notify }: {
  s: PublicState;
  target: string | null;
  setTarget: (id: string | null) => void;
  canGuess: (p: PublicPlayer) => boolean;
  notify: Notify;
}) {
  const [choosing, setChoosing] = useState(false);
  const targetPlayer = s.players.find((p) => p.id === target);
  const boxes = s.players.filter(canGuess);
  const submit = async (item: Item, typed: string) => {
    if (!target) return;
    const res = await call<{ correct: boolean }>('guess:submit', { targetId: target, itemId: item.id, typed });
    if (!res.ok) return notify(res.error);
    notify(res.correct ? '🎉 صح! انكشف الصندوق' : '❌ تخمين خاطئ… ستخسر دورك القادم');
  };
  const submitFree = async (text: string) => {
    if (!target) return;
    const res = await call<{ correct?: boolean; pending?: boolean }>('free:guess', { targetId: target, text });
    if (!res.ok) return notify(res.error);
    if (!res.pending) notify(res.correct ? '🎉 صح! انكشف الصندوق' : '❌ تخمين خاطئ… ستخسر دورك القادم');
  };

  return (
    <div className="panel turn-panel">
      <TurnActions guessLabel="🎯 خمّن صندوق" guessing={choosing || !!targetPlayer} onGuess={() => { setChoosing((c) => !c); setTarget(null); }} notify={notify} />
      {choosing && !targetPlayer && (
        <div className="guess-targets" role="group" aria-label="أي صندوق تخمّن؟">
          <span className="small muted">أي صندوق؟</span>
          {boxes.map((p) => (
            <button key={p.id} className="btn guess-target" onClick={() => { setTarget(p.id); setChoosing(false); }}>
              <Avatar a={p.avatar} size={26} /> {p.name}
            </button>
          ))}
          {boxes.length === 0 && <span className="small muted">لا يوجد صندوق يمكن تخمينه الآن</span>}
        </div>
      )}
      {targetPlayer && (
        <>
          <p className="hint">ماذا يوجد في صندوق <Avatar a={targetPlayer.avatar} /> {targetPlayer.name}؟ <button className="link" onClick={() => { setTarget(null); setChoosing(true); }}>غيّر الصندوق</button></p>
          {s.section === 'free' ? (
            <FreeGuessField onGuess={submitFree} key={target} />
          ) : (
            <ItemPicker onPick={submit} section={sectionOfState(s)} suggest={s.perks?.guessSuggestions !== false} placeholder="اكتب تخمينك…" actionLabel="خمّن" key={target} />
          )}
          <p className="small muted">التخمين الخاطئ يخسّرك دورك القادم.</p>
        </>
      )}
    </div>
  );
}

function FreeGuessField({ onGuess }: { onGuess: (text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    await onGuess(text);
    setBusy(false);
  };
  return (
    <form className="ask-form" onSubmit={go}>
      <input autoFocus value={text} maxLength={FREE_ITEM_MAX} onChange={(e) => setText(e.target.value)} placeholder="اكتب تخمينك…" aria-label="تخمينك" />
      <button className="btn primary" disabled={busy || !text.trim()}>خمّن</button>
    </form>
  );
}

/** «Guess» and «pass the turn», side by side and big. */
function TurnActions({ guessLabel, guessing, onGuess, notify }: { guessLabel: string; guessing: boolean; onGuess: () => void; notify: Notify }) {
  const [busy, setBusy] = useState(false);
  const pass = async () => {
    setBusy(true);
    const res = await call('guess:skip');
    setBusy(false);
    if (!res.ok) notify(res.error);
  };
  return (
    <div className="turn-actions" role="group" aria-label="ماذا تفعل الآن؟">
      <button className={`btn turn-btn ${guessing ? 'on' : ''}`} aria-pressed={guessing} onClick={onGuess}>{guessLabel}</button>
      <button className="btn primary turn-btn" disabled={busy} onClick={pass}>⏭️ مرّر الدور</button>
    </div>
  );
}

/* ---------------- Results ---------------- */

const MEDALS = ['🥇', '🥈', '🥉'];

function Results({ s, notify, onLeave }: { s: PublicState; notify: Notify; onLeave: () => void }) {
  const winners = s.players.filter((p) => s.winnerIds.includes(p.id));
  const multi = s.series.gamesPlayed > 1;
  const [tab, setTab] = useState<'game' | 'all'>('game');
  const rows = gameStats(s);
  const board = leaderboard(s.series);
  const name = (id?: string) => s.players.find((p) => p.id === id)?.name ?? '';
  const index = (id: string) => s.players.findIndex((p) => p.id === id);
  const again = async () => {
    const res = await call('room:reset');
    if (!res.ok) notify(res.error);
  };
  const footer = (
    <>
      <ShareResult s={s} notify={notify} />
      {s.hostId === s.you ? (
        <button className="btn primary" onClick={again}>جولة جديدة 🔁</button>
      ) : (
        <>
          <GuestCta onLeave={onLeave} />
          <p className="muted center">بانتظار المضيف لبدء جولة جديدة…</p>
        </>
      )}
      <button className="btn ghost" onClick={onLeave}>خروج</button>
    </>
  );

  if (s.mode === 'harmony' && s.harmony) {
    return (
      <main className="screen">
        <HarmonyResults s={s} />
        {multi && (
          <section className="stats-card" data-testid="series-stats">
            <h3>كل الجولات ({s.series.gamesPlayed})</h3>
            <ol className="stat-rows">
              {board.map((t, i) => (
                <li key={t.id} className={i === 0 ? 'win' : ''}>
                  <span className="rank">{MEDALS[i] ?? i + 1}</span>
                  <span className="who"><strong><Avatar a={t.avatar} size={28} /> {t.name}</strong><small>الأكثر تناغماً {t.wins} من {t.games}</small></span>
                  <span className="points">{t.points}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
        {footer}
      </main>
    );
  }

  return (
    <main className="screen">
      <div className="logo">{winners.length ? '🏆' : '📦'}</div>
      <h2 className="center" data-testid="winner">
        {s.mode === 'challenge'
          ? winners.length ? <>🎯 <Avatar a={winners[0].avatar} size={34} /> {winners[0].name} خمّن الصندوق وفاز!</> : 'الصندوق انتصر! لم يخمّنه أحد'
          : winners.length === 1 ? <>الفائز: <Avatar a={winners[0].avatar} size={34} /> {winners[0].name}</> : `تعادل بين: ${winners.map((w) => w.name).join('، ')}`}
      </h2>
      <p className="muted center small">الجولة رقم {s.series.gamesPlayed} في هذا الروم · {s.mode === 'challenge' ? 'تحدي الصندوق الواحد' : s.section === 'free' ? 'اللعب الحر ✍️' : 'الكلاسيكي'}</p>

      {s.mode === 'challenge' && s.mysteryItemId && (
        <div className="mystery-reveal" data-testid="mystery-reveal">
          <GiftBox theme={7} open icon={ITEMS_BY_ID.get(s.mysteryItemId)?.icon} size={150} />
          <strong>كان في الصندوق: {ITEMS_BY_ID.get(s.mysteryItemId)?.icon} {ITEMS_BY_ID.get(s.mysteryItemId)?.name}</strong>
        </div>
      )}

      {s.mode !== 'challenge' && <div className={`boxes reveal-all ${s.players.length > 8 ? 'many' : ''}`}>
        {s.players.map((p, i) => {
          const item = thingOf(p);
          return (
            <div key={p.id} className={`box-card ${s.winnerIds.includes(p.id) ? 'winner' : 'opened'}`}>
              <GiftBox theme={i} open icon={item?.icon} tag={p.avatar} size={84} />
              <div className="box-name">{p.name}</div>
              <div className="revealed">{item?.name}</div>
            </div>
          );
        })}
      </div>}

      {multi && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'game'} className={tab === 'game' ? 'on' : ''} onClick={() => setTab('game')}>هذه الجولة</button>
          <button role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>
            كل الجولات ({s.series.gamesPlayed})
          </button>
        </div>
      )}

      {tab === 'game' || !multi ? (
        <section className="stats-card" data-testid="game-stats">
          {!multi && <h3>إحصائيات الجولة</h3>}
          <ol className="stat-rows">
            {rows.map((r) => (
              <li key={r.id} className={r.won ? 'win' : ''}>
                <span className="rank">{MEDALS[r.rank - 1] ?? r.rank}</span>
                <GiftBox theme={index(r.id)} size={34} />
                <span className="who">
                  <strong><Avatar a={r.avatar} size={28} /> {r.name}</strong>
                  <small>
                    {s.mode === 'challenge'
                      ? r.won ? 'خمّن الصندوق 🎯' : r.left ? 'غادر الجولة 🚪' : `${r.wrongGuesses ? `${r.wrongGuesses} تخمين خاطئ` : 'لم يخمّن'}`
                      : r.won ? 'صندوقه لم يُكشف 🛡️' : r.left ? 'غادر الجولة 🚪' : `كشفه ${name(r.revealedBy)} في الدور ${r.revealedOnTurn}`}
                  </small>
                </span>
                <span className="nums">
                  <span title="أسئلة">❓ {r.questionsAsked}</span>
                  <span title="تخمين صحيح">🎯 {r.correctGuesses}</span>
                  <span title="تخمين خاطئ">💨 {r.wrongGuesses}</span>
                </span>
                <span className="points" dir="ltr">+{r.points}</span>
              </li>
            ))}
          </ol>
          <p className="legend">❓ أسئلة · 🎯 تخمين صحيح · 💨 تخمين خاطئ · النقاط: كل «نعم» لسؤالك {YES_POINTS} · «أحياناً» {SOMETIMES_POINTS} · كشف صندوق {GUESS_POINTS} · الفوز بالجولة {WIN_POINTS}</p>
        </section>
      ) : (
        <section className="stats-card" data-testid="series-stats">
          <ol className="stat-rows">
            {board.map((t, i) => (
              <li key={t.id} className={i === 0 ? 'win' : ''}>
                <span className="rank">{MEDALS[i] ?? i + 1}</span>
                <span className="who">
                  <strong><Avatar a={t.avatar} size={28} /> {t.name}</strong>
                  <small>فاز {t.wins} من {t.games} · انكشف {t.timesRevealed} مرة</small>
                </span>
                <span className="nums">
                  <span title="أسئلة">❓ {t.questionsAsked}</span>
                  <span title="تخمين صحيح">🎯 {t.correctGuesses}</span>
                  <span title="تخمين خاطئ">💨 {t.wrongGuesses}</span>
                </span>
                <span className="points">{t.points}</span>
              </li>
            ))}
          </ol>
          <p className="legend">مجموع النقاط في كل الجولات التي لعبتموها في هذا الروم</p>
        </section>
      )}

      {footer}
    </main>
  );
}

/* ---------------- Avatar switcher (lobby) ---------------- */

/** Each player has their own character in a room: taken ones are greyed out and cannot be picked. */
function AvatarSwitcher({ s, notify }: { s: PublicState; notify: Notify }) {
  const me = s.players.find((p) => p.id === s.you);
  const owner = new Map(s.players.filter((p) => !p.left && p.id !== s.you).map((p) => [p.avatar, p.name]));
  const [busy, setBusy] = useState(false);

  // If the character picked on the home page was already taken, the server gave another one: say so once.
  useEffect(() => {
    if (!me) return;
    let wanted = '';
    try { wanted = localStorage.getItem('alsundooq:avatar') ?? ''; } catch { /* ignore */ }
    if (wanted && wanted !== me.avatar && AVATARS.includes(wanted)) {
      notify(`«${avatarLabel(wanted)}» مأخوذة، فأخذت «${avatarLabel(me.avatar)}». تقدر تغيّرها من «شخصيتك»`);
    }
    try { localStorage.setItem('alsundooq:avatar', me.avatar); } catch { /* ignore */ }
  }, [me?.id]);

  if (!me) return null;
  const pick = async (a: string) => {
    if (a === me.avatar || owner.has(a) || busy) return;
    setBusy(true);
    const res = await call('player:avatar', { avatar: a });
    setBusy(false);
    if (!res.ok) return notify(res.error);
    try { localStorage.setItem('alsundooq:avatar', a); } catch { /* ignore */ }
  };
  return (
    <details className="avatar-switch" data-testid="avatar-switch">
      <summary>
        <Avatar a={me.avatar} size={40} alive /> شخصيتك: <strong>{avatarLabel(me.avatar)}</strong> <span className="muted small">(غيّرها)</span>
      </summary>
      <div className="avatars">
        {AVATARS.map((a) => {
          const takenBy = owner.get(a);
          return (
            <button
              key={a}
              className={`avatar ${a === me.avatar ? 'selected' : ''} ${takenBy ? 'taken' : ''}`}
              onClick={() => pick(a)}
              disabled={!!takenBy || busy}
              aria-pressed={a === me.avatar}
              aria-label={takenBy ? `${avatarLabel(a)}، مأخوذة من ${takenBy}` : avatarLabel(a)}
              title={takenBy ? `مأخوذة من ${takenBy}` : avatarLabel(a)}
            >
              <AvatarChoice a={a} />
            </button>
          );
        })}
      </div>
    </details>
  );
}

/* ---------------- Game mode picker (lobby) ---------------- */

const MODES: { id: GameMode; icon: string; title: string; text: string }[] = [
  { id: 'classic', icon: '🎁', title: 'الكلاسيكي', text: 'كل لاعب يخبّي شيئاً في صندوقه، وآخر صندوق ما انكشف يفوز' },
  { id: 'challenge', icon: '📦', title: 'تحدي الصندوق الواحد', text: 'اللعبة تخبّي شيئاً عشوائياً في صندوق واحد، الكل يسأل بالدور، وأول من يخمّن صح يفوز. التخمين الخاطئ يخسّرك دورك القادم' },
  { id: 'harmony', icon: '🤝', title: 'صناديق التناغم', text: 'صناديق بفئات (وجبة، لاعب، مدينة…) والكل يكتب أول ما يجي في باله. كم مرة بتتطابقون؟' },
];

function ModePicker({ s, notify, packs = [], onLocked }: { s: PublicState; notify: Notify; packs?: string[]; onLocked?: (pack?: string) => void }) {
  const isHost = s.hostId === s.you;
  const harmonyLocked = !!s.perks?.harmonyLocked;
  const pick = async (mode: GameMode) => {
    if (!isHost || mode === s.mode) return;
    if (mode === 'harmony' && harmonyLocked && onLocked) return onLocked(packs.includes('harmony') ? 'harmony' : undefined);
    const res = await call('room:mode', { mode });
    if (!res.ok) {
      if (res.code === 'payment_required' && onLocked) return onLocked();
      notify(res.error);
    }
  };
  const shown = MODES.filter((m) => (m.id === 'harmony' ? !!s.perks?.harmonyAvailable || s.mode === 'harmony' : m.id === 'classic' || s.section !== 'free'));
  return (
    <div className={`modes ${shown.length === 3 ? 'three' : ''}`} role="radiogroup" aria-label="نوع اللعب">
      {shown.map((m) => {
        const locked = m.id === 'harmony' && harmonyLocked;
        return (
          <button
            key={m.id}
            role="radio"
            aria-checked={s.mode === m.id}
            className={`mode ${s.mode === m.id ? 'on' : ''} ${locked ? 'locked' : ''}`}
            disabled={!isHost}
            onClick={() => pick(m.id)}
            data-testid={`mode-${m.id}`}
          >
            <span className="mode-icon">{m.icon}{locked && <span className="mode-lock" aria-hidden="true">🔒</span>}</span>
            <strong>{m.title}{locked && <span className="sr-only"> (مقفل)</span>}</strong>
            <small>{locked ? 'للمشتركين 🔒' : m.text}</small>
          </button>
        );
      })}
      {s.section === 'free' && s.mode !== 'harmony' && <p className="muted small center">في اللعب الحر: بدون تحدي الصندوق الواحد</p>}
      {!isHost && <p className="muted small center">المضيف يختار نوع اللعب</p>}
    </div>
  );
}

/** Lobby: what is hidden this round. Shown when the owner has another section (football, artists, free play) on. */
function SectionPicker({ s, notify, packs = [], onBuy }: { s: PublicState; notify: Notify; packs?: string[]; onBuy?: (section: string) => void }) {
  const shown = PLAYABLE_SECTIONS.map((id) => SECTION_LABELS[id])
    .filter((x) => x.id === 'general' || (x.id === 'free' ? s.perks?.freeAvailable : sectionAccess(s.perks, x.id).available));
  if (shown.length < 2) return null;
  const isHost = s.hostId === s.you;
  const current = sectionOfState(s);
  const pick = async (section: SectionId) => {
    if (!isHost || section === current) return;
    const res = await call('room:section', { section });
    if (!res.ok) notify(res.error);
  };
  return (
    <div className="modes sections" role="radiogroup" aria-label="القسم">
      {shown.map((x) => {
        const locked = x.id !== 'general' && x.id !== 'free' && sectionAccess(s.perks, x.id).locked;
        const buyable = locked && isHost && !!onBuy && packs.includes(x.id);
        return (
          <button
            key={x.id}
            role="radio"
            aria-checked={current === x.id}
            className={`mode ${current === x.id ? 'on' : ''}`}
            disabled={!isHost || (locked && !buyable)}
            onClick={() => (buyable ? onBuy!(x.id) : pick(x.id))}
            data-testid={`section-${x.id}`}
          >
            <span className="section-art">
              <img src={`/sections/${x.id}.webp`} alt="" width={104} height={104} decoding="async" />
              {locked && <span className="section-lock" aria-hidden="true">🔒</span>}
            </span>
            <strong className="sr-only">{x.title}{locked && ' (مقفل)'}</strong>
            <small>{locked ? 'متاح عندما يكون صاحب الروم مشتركاً' : x.text}</small>
            {buyable && <span className="buy-pack">🔓 افتحه للأبد</span>}
          </button>
        );
      })}
      {!isHost && <p className="muted small center">المضيف يختار القسم</p>}
    </div>
  );
}

/* ---------------- Challenge mode: one shared box ---------------- */

function ChallengeGame({ s, offset, notify, onLeave }: { s: PublicState; offset: number; notify: Notify; onLeave: () => void }) {
  const current = s.players[s.turnIndex];
  const myTurn = current.id === s.you;
  const last = s.asked[s.asked.length - 1];
  const mine = me(s);
  const order = [...s.players.slice(s.turnIndex), ...s.players.slice(0, s.turnIndex)].filter((p) => !p.eliminated);
  const wrong = s.guesses.filter((g) => !g.correct).slice().reverse();
  const name = (id: string) => s.players.find((p) => p.id === id);

  const submit = async (item: Item, typed: string) => {
    const res = await call<{ correct: boolean }>('guess:submit', { targetId: MYSTERY_ID, itemId: item.id, typed });
    if (!res.ok) return notify(res.error);
    if (!res.correct) notify('❌ تخمين خاطئ… ستخسر دورك في اللفة القادمة');
  };
  // The guess field opens with «🎯 خمّن الصندوق» (closed again on every turn).
  const [guessOpen, setGuessOpen] = useState(false);
  useEffect(() => setGuessOpen(false), [s.turnNumber, s.phase]);
  const reading = useReading(s, offset);
  const react = async (emoji: string) => {
    const res = await call('reaction', { emoji });
    if (!res.ok && res.code !== 'rate_limited') notify(res.error);
  };

  return (
    <main className="screen game challenge">
      <div className="top">
        <div>
          <div className="muted small">تحدي الصندوق الواحد · الدور {s.turnNumber} من {s.maxTurns}</div>
          <h2>{myTurn ? 'دورك!' : <>دور <Avatar a={current.avatar} size={30} /> {current.name}</>}</h2>
        </div>
        <Timer deadline={reading ? s.guessFrom ?? null : s.deadline} offset={offset} tick={myTurn && !reading} />
      </div>

      <div className="mystery" data-testid="mystery-box">
        {s.phase === 'guessing' && last && (
          <div className={`answer-bubble ${last.answers[MYSTERY_ID]}`} key={last.questionId}>
            {ANSWER_ICON[last.answers[MYSTERY_ID]]} {ANSWER_TEXT[last.answers[MYSTERY_ID]]}
          </div>
        )}
        <GiftBox theme={7} size={150} shake={s.phase === 'guessing'} key={s.asked.length} />
        {s.phase === 'guessing' && last && <div className="question-banner" data-testid="last-question">❓ {last.text}</div>}
      </div>

      {reading > 0 && <ReadingPanel secs={reading} mine={myTurn} />}
      {myTurn && s.phase === 'guessing' && !reading && (
        <div className="panel turn-panel">
          <TurnActions guessLabel="🎯 خمّن الصندوق" guessing={guessOpen} onGuess={() => setGuessOpen((o) => !o)} notify={notify} />
          {guessOpen && (
            <>
              <ItemPicker onPick={submit} section={sectionOfState(s)} suggest={s.perks?.challengeSuggestions !== false} placeholder="اكتب تخمينك…" actionLabel="خمّن" />
              <p className="small muted">التخمين الخاطئ يخسّرك دورك القادم.</p>
            </>
          )}
        </div>
      )}

      <ol className="turn-order" aria-label="ترتيب الأدوار">
        {order.map((p, i) => (
          <li key={p.id} className={`${i === 0 ? 'now' : ''} ${p.skipNext ? 'skip' : ''}`}>
            <span className="avatar-sm"><Avatar a={p.avatar} size={42} /></span>
            <span>{p.name}{p.id === s.you && ' (أنت)'}</span>
            {p.skipNext && <small>يخسر دوره</small>}
          </li>
        ))}
      </ol>

      {myTurn && s.phase === 'asking' && <AskPanel key={s.asked.length} s={s} notify={notify} />}

      {mine.skipNext && <p className="hint center">⏭️ خمّنت خطأ، فستخسر دورك القادم</p>}

      <section className="clues">
        <h3>ما نعرفه عن الصندوق ({s.asked.length})</h3>
        {s.asked.length === 0 ? (
          <p className="muted">لم يُسأل أي سؤال بعد</p>
        ) : (
          <ol className="answer-list">
            {[...s.asked].reverse().map((a) => {
              const asker = name(a.askerId);
              return (
                <li key={a.questionId} className={a.answers[MYSTERY_ID]}>
                  <span className="q">{a.text}<small>سأله <Avatar a={asker?.avatar} /> {asker?.name}</small></span>
                  <span className={`pill ${a.answers[MYSTERY_ID]}`}>{ANSWER_ICON[a.answers[MYSTERY_ID]]} {ANSWER_TEXT[a.answers[MYSTERY_ID]]}</span>
                </li>
              );
            })}
          </ol>
        )}
        {wrong.length > 0 && (
          <>
            <h3>تخمينات خاطئة</h3>
            <div className="chips wrong-guesses">
              {wrong.map((g, i) => (
                <span key={i} className="chip no">❌ {ITEMS_BY_ID.get(g.itemId)?.name} · {name(g.guesserId)?.name}</span>
              ))}
            </div>
          </>
        )}
      </section>

      {!myTurn && (
        <div className="react-bar">
          {REACTIONS.map((r) => <button key={r} onClick={() => react(r)} aria-label={`تفاعل ${r}`}>{r}</button>)}
        </div>
      )}
      <button className="btn ghost" onClick={() => confirm('تبي تطلع من الجولة؟') && onLeave()}>خروج من الجولة</button>
    </main>
  );
}
