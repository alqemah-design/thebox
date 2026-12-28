// Sounds (made in the browser, no audio files), vibration, and keeping the screen awake.
import { useEffect, useState } from 'react';
import { isNative } from './platform';

/* ---------------- Sound ---------------- */

const MUTE_KEY = 'alsundooq:muted';
let ctx: AudioContext | null = null;
let muted = (() => {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
})();
const listeners = new Set<(m: boolean) => void>();

/** The page's one audio context (sounds and the background music share it), once a tap unlocked it. */
export const audioContext = () => ctx;

/** Browsers only allow sound after the user has touched the page: unlock on the first tap. */
function unlock() {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* no audio support */ }
  unlocked.forEach((f) => f());
}
const unlocked = new Set<() => void>();
/** Called after each tap (the music starts on the first one). */
export const onAudioUnlock = (f: () => void) => unlocked.add(f);
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { passive: true });
}

export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* ignore */ }
  listeners.forEach((l) => l(m));
}
export function useMuted(): [boolean, (m: boolean) => void] {
  const [m, set] = useState(muted);
  useEffect(() => {
    listeners.add(set);
    return () => { listeners.delete(set); };
  }, []);
  return [m, setMuted];
}

type Note = [freq: number, start: number, dur: number, type?: OscillatorType, gain?: number];

function play(notes: Note[]) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime + 0.01;
  for (const [freq, start, dur, type = 'sine', gain = 0.18] of notes) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0 + start);
    g.gain.setValueAtTime(0.0001, t0 + start);
    g.gain.exponentialRampToValueAtTime(gain, t0 + start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0 + start);
    osc.stop(t0 + start + dur + 0.05);
  }
}

export const sounds = {
  /** Your turn: the game's own five-note call, louder than the other sounds, so it is known at once. */
  yourTurn: () => play([
    [659, 0, 0.16, 'triangle', 0.28], [880, 0.13, 0.16, 'triangle', 0.28], [1319, 0.26, 0.24, 'sine', 0.32],
    [1047, 0.52, 0.14, 'triangle', 0.26], [1319, 0.64, 0.45, 'sine', 0.32],
  ]),
  /** Something waits for you (free play: answer about your box, judge a guess): two-note chime. */
  attention: () => play([[784, 0, 0.18], [1175, 0.14, 0.35]]),
  /** Answers land on the boxes. */
  answer: () => play([[520, 0, 0.09, 'triangle'], [700, 0.07, 0.12, 'triangle']]),
  /** A box is opened. */
  reveal: () => play([[392, 0, 0.12, 'triangle'], [523, 0.1, 0.12, 'triangle'], [659, 0.2, 0.12, 'triangle'], [1047, 0.3, 0.4, 'sine', 0.22]]),
  /** Wrong guess. */
  wrong: () => play([[220, 0, 0.18, 'sawtooth', 0.08], [165, 0.16, 0.3, 'sawtooth', 0.08]]),
  /** Someone joined the room. */
  join: () => play([[660, 0, 0.12], [880, 0.1, 0.18]]),
  /** Round won. */
  win: () => play([[523, 0, 0.15], [659, 0.15, 0.15], [784, 0.3, 0.15], [1047, 0.45, 0.6, 'sine', 0.24]]),
  /** A power card is used. */
  card: () => play([[880, 0, 0.08, 'triangle', 0.1], [1320, 0.08, 0.08, 'triangle', 0.1], [1760, 0.16, 0.18, 'sine', 0.12]]),
  /** A reaction pops up. */
  pop: () => play([[900, 0, 0.06, 'sine', 0.08]]),
  /** Last seconds of a timer. */
  tick: () => play([[1000, 0, 0.04, 'square', 0.04]]),
};

/* ---------------- Vibration ---------------- */

/** Vibrate the phone (Android; iPhones do not allow websites to vibrate). The app uses `haptic` instead. */
export function vibrate(pattern: number | number[]) {
  if (muted || isNative) return;
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

/** The phone app's own buzz (iPhone and Android): your turn, answers landing, a box opening. Nothing on the website. */
export function haptic(kind: 'turn' | 'answer' | 'open') {
  if (muted || !isNative) return;
  import('./native').then((n) => n.haptic(kind)).catch(() => { /* not critical */ });
}

/* ---------------- Keep the screen on ---------------- */

/**
 * Keeps the screen from dimming or locking while `active` (Screen Wake Lock API).
 * The browser drops the lock when the page is hidden, so it is taken again when the page comes back.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (cancelled || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch { /* denied (battery saver, not allowed): try again on the next tap */ }
    };
    const onVisible = () => document.visibilityState === 'visible' && acquire();
    acquire();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pointerdown', acquire, { passive: true });
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', acquire);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
