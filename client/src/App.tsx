import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AVATARS, NAME_MAX } from '../../src/shared/sanitize';
import { avatarLabel } from '../../src/shared/avatars';
import { AvatarChoice } from './Avatar';
import { TvCastButton, usePendingTv } from './TvCast';
import type { PublicState, SectionId } from '../../src/shared/types';
import { AccountBar, loadAccountToken, useAccount } from './account';
import { sounds, useMuted, useWakeLock } from './feedback';
import { readRef, roomCreated } from './track';
import { InstallButton } from './install';
import { LandingHero, LandingSections, Tour, shouldAutoShowTour } from './Landing';
import { call, leaveRoomQuietly, loadSession, saveSession, socket } from './socket';
import { useGameFeedback } from './useGameFeedback';
import { isApp } from './platform';
import { syncSection, useContentVersion } from './contentSync';
import { UpdateBanner } from './update';
import { ModeButton, SeasonDecor, SeasonRibbon, setLook } from './look';
import { SECTION_LABELS } from '../../src/shared/sectionLabels';

type State = PublicState & { serverNow: number };

// The screens inside a room are a separate download, fetched when needed (or a little before:
// see preloadRoom), so the landing page loads only what it shows.
const loadRoom = () => import('./Room');
const RoomScreen = lazy(() => loadRoom().then((m) => ({ default: m.RoomScreen })));
// Sign-in and subscription screens: fetched when the player opens one.
const Paywall = lazy(() => import('./accountForms').then((m) => ({ default: m.Paywall })));
const SignIn = lazy(() => import('./accountForms').then((m) => ({ default: m.SignIn })));
let roomRequested = false;
/** Start downloading the room screens (when the player is about to create or join a room). */
export function preloadRoom() {
  if (roomRequested) return;
  roomRequested = true;
  loadRoom().catch(() => { roomRequested = false; });
}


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
        preloadRoom();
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

  const screen = !state ? <Home notify={notify} /> : (
    <Suspense fallback={<p className="muted center room-loading">جارٍ التحميل…</p>}>
      <RoomScreen state={state} offset={clockOffset} notify={notify} onLeave={leave} />
    </Suspense>
  );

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

/**
 * Opened from a guide page's «العب هذا القسم الآن» (/?play=football#start): the room this visitor
 * creates starts on that section, or in «صناديق التناغم».
 */
const PLAY_CHOICES: Record<string, string> = { general: 'عام', football: 'لاعبين', artists: 'فنانين', cities: 'عواصم', cars: 'سيارات', brands: 'براندات', free: 'اللعب الحر', harmony: 'صناديق التناغم 🤝' };
const playChoice = () => {
  const p = new URLSearchParams(location.search).get('play') ?? '';
  return Object.hasOwn(PLAY_CHOICES, p) ? p : '';
};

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
  // Opened from an invite: the player is about to join, so fetch the room screens now.
  useEffect(() => { if (initialCode) preloadRoom(); }, []);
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
  const [play] = useState(playChoice);
  // Straight to the name field (the page may have been scrolled before the app took over).
  useEffect(() => { if (play) document.getElementById('start')?.scrollIntoView({ block: 'start' }); }, []);
  const [tour, setTour] = useState(() => !initialCode && !play && ref !== 'guest' && shouldAutoShowTour());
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
    preloadRoom();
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
    if (event === 'room:create' && play) {
      // The new room's lobby: switch it to the section (or mode) the guide page offered.
      const chosen = play === 'harmony' ? await call('room:mode', { mode: 'harmony' }) : await call('room:section', { section: play });
      if (!chosen.ok) notify(chosen.error);
    }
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
      {play && !initialCode && <p className="play-note" role="note">ستبدأ الروم على «{PLAY_CHOICES[play]}»: اكتب اسمك وأنشئ الروم.</p>}
      {config?.maintenance && <div className="announcement warn" role="note">🛠️ اللعبة في صيانة قصيرة: لا يمكن إنشاء رومات جديدة الآن</div>}

      <label className="field">
        <span>اسمك</span>
        <input
          ref={nameRef}
          value={name}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          onFocus={preloadRoom}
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
          <button key={a} className={`avatar ${a === avatar ? 'selected' : ''}`} onClick={() => setAvatar(a)} aria-label={avatarLabel(a)} aria-pressed={a === avatar}><AvatarChoice a={a} lazy={!initialCode} /></button>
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
          <Suspense fallback={<p className="muted center">جارٍ التحميل…</p>}>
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
          </Suspense>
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
          onFocus={preloadRoom}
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

