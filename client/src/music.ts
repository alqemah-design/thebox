// Background music: one track (client/public/music/background.mp3) that loops without a gap.
//
// It plays only when the owner allows it (the panel's «🎨 المظهر» tab, sent with the look) and this
// device's own switch is on. The TV starts with it on; phones start with it off (several phones in
// one room would play out of step, and many players are on a voice call), and each player can turn it
// on from ⚙️. The file is downloaded only the first time the music actually starts.
//
// It uses the same audio context as the game's sounds (./feedback), so it starts after the first tap,
// like they do, and on the iPhone it stays quiet when the phone is on silent.
import { useEffect, useState } from 'react';
import { audioContext, onAudioUnlock } from './feedback';
import { currentLook, lookPage, onLookChange } from './look';

export const MUSIC_URL = '/music/background.mp3';
const KEY = 'alsundooq:music';
/** The loudest the music gets (at 100%), under the game's own sounds. */
const MAX_GAIN = 0.5;

type Choice = 'on' | 'off';
const readChoice = (): Choice | null => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'on' || v === 'off' ? v : null;
  } catch {
    return null;
  }
};

let choice: Choice | null = readChoice();
let buffer: AudioBuffer | null = null;
let loading: Promise<AudioBuffer | null> | null = null;
let source: AudioBufferSourceNode | null = null;
let gain: GainNode | null = null;
/** Where the track was when it stopped (seconds), so it carries on from there. */
let offset = 0;
let startedAt = 0;
let loop = { start: 0, end: 0 };
const listeners = new Set<() => void>();

/** This device's switch: what the player chose, or on for the TV and off for phones. */
export const musicChosen = () => (choice ?? (lookPage() === 'tv' ? 'on' : 'off')) === 'on';
/** The owner allows the music. */
export const musicAllowed = () => lookPage() !== 'admin' && currentLook().music;
const wanted = () => musicAllowed() && musicChosen() && document.visibilityState === 'visible';
const level = () => (currentLook().musicVolume / 100) * MAX_GAIN;

/**
 * The track's real start and end: decoders add a few silent samples at both ends, which would
 * be heard as a click or a gap at each loop.
 */
function loopPoints(b: AudioBuffer) {
  const chans = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  const loud = (i: number) => chans.some((c) => Math.abs(c[i]) > 1e-4);
  let first = 0;
  while (first < b.length - 1 && !loud(first)) first++;
  let last = b.length - 1;
  while (last > first && !loud(last)) last--;
  return { start: first / b.sampleRate, end: (last + 1) / b.sampleRate };
}

async function load(ctx: AudioContext): Promise<AudioBuffer | null> {
  loading ??= fetch(MUSIC_URL)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    // The callback form too: older Safari has no promise version.
    .then((data) => new Promise<AudioBuffer>((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, reject);
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    }))
    .then((b) => {
      buffer = b;
      loop = loopPoints(b);
      offset = loop.start;
      return b;
    })
    .catch(() => {
      loading = null; // try again next time
      return null;
    });
  return loading;
}

async function start() {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running' || source) return;
  const b = buffer ?? (await load(ctx));
  if (!b || source || !wanted()) return;
  gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(level(), ctx.currentTime + 1.5);
  gain.connect(ctx.destination);
  source = ctx.createBufferSource();
  source.buffer = b;
  source.loop = true;
  source.loopStart = loop.start;
  source.loopEnd = loop.end;
  source.connect(gain);
  startedAt = ctx.currentTime;
  source.start(0, offset);
  listeners.forEach((f) => f());
}

function stop() {
  const ctx = audioContext();
  if (!ctx || !source || !gain) return;
  const len = loop.end - loop.start;
  const played = ctx.currentTime - startedAt;
  offset = len > 0 ? loop.start + ((offset - loop.start + played) % len) : loop.start;
  const [s, g] = [source, gain];
  g.gain.cancelScheduledValues(ctx.currentTime);
  g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
  g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
  s.stop(ctx.currentTime + 0.45);
  setTimeout(() => g.disconnect(), 600);
  source = null;
  gain = null;
  listeners.forEach((f) => f());
}

/** Start or stop to match the owner's switch, this device's switch and whether the page is shown. */
function sync() {
  if (wanted()) {
    if (source && gain) {
      const ctx = audioContext()!;
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(level(), ctx.currentTime + 0.3);
    } else start();
  } else stop();
}

let started = false;
/** Call once at start (after initLook). */
export function initMusic() {
  if (started || typeof document === 'undefined' || lookPage() === 'admin') return;
  started = true;
  onAudioUnlock(sync);
  onLookChange(sync);
  document.addEventListener('visibilitychange', sync);
  sync();
}

/** This device's switch. Turning it on is a tap, so the sound is unlocked by then. */
export function setMusicChosen(on: boolean) {
  choice = on ? 'on' : 'off';
  try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
  listeners.forEach((f) => f());
  sync();
}

/** [allowed by the owner, on for this device, playing now]. */
export function useMusic(): { allowed: boolean; on: boolean; playing: boolean } {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    const off = onLookChange(f);
    return () => { listeners.delete(f); off(); };
  }, []);
  return { allowed: musicAllowed(), on: musicChosen(), playing: !!source };
}
