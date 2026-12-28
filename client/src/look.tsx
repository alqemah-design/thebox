// Dresses the page: light or dark mode and the owner's seasonal theme (data-mode / data-season on
// <html>, read by styles.css). The player's own mode choice stays on their phone; the season and
// the TV's mode come from the server (app:config, then each room update) and are remembered so the
// next visit opens in the right look before the server answers.
import { useEffect, useState } from 'react';
import { setMusicChosen, useMusic } from './music';
import { SEASON_INFO, isSeason, isTvMode, musicVolumeOf, type Look, type Season, type TvMode } from '../../src/shared/look';

export type Mode = 'auto' | 'light' | 'dark';
const MODE_KEY = 'alsundooq:mode';
const LOOK_KEY = 'alsundooq:look';
const MODES: Mode[] = ['auto', 'light', 'dark'];

const read = (k: string) => {
  try { return localStorage.getItem(k); } catch { return null; }
};
const write = (k: string, v: string) => {
  try { localStorage.setItem(k, v); } catch { /* storage unavailable */ }
};

let page: 'game' | 'tv' | 'admin' = 'game';
let playerMode: Mode = MODES.includes(read(MODE_KEY) as Mode) ? (read(MODE_KEY) as Mode) : 'auto';
let look: Look = (() => {
  try {
    const v = JSON.parse(read(LOOK_KEY) ?? '{}');
    return { season: isSeason(v.season) ? v.season : 'none', tvMode: isTvMode(v.tvMode) ? v.tvMode : 'dark', music: v.music !== false, musicVolume: musicVolumeOf(v.musicVolume) };
  } catch {
    return { season: 'none', tvMode: 'dark', music: true, musicVolume: musicVolumeOf(undefined) };
  }
})();
const listeners = new Set<() => void>();
const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/** The mode in use on this page: the TV follows the owner, everything else the player. */
const wanted = (): Mode => (page === 'tv' ? (look.tvMode as TvMode) : playerMode);
const resolved = (): 'light' | 'dark' => {
  const m = wanted();
  if (m !== 'auto') return m;
  return dark && !dark.matches ? 'light' : 'dark';
};

function apply() {
  const root = document.documentElement;
  const mode = resolved();
  root.dataset.mode = mode;
  // The owner's panel stays plain; the game and the TV wear the season.
  if (page !== 'admin' && look.season !== 'none') root.dataset.season = look.season;
  else delete root.dataset.season;
  const bar = getComputedStyle(root).getPropertyValue('--bg2').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar || (mode === 'light' ? '#ffffff' : '#2b1d4e'));
  listeners.forEach((f) => f());
}

/** The look in use now, and a callback on every change (the music follows the owner's switch). */
export const currentLook = (): Look => look;
export const lookPage = () => page;
export function onLookChange(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** Call once at start, with the page being shown. */
export function initLook(p: typeof page) {
  page = p;
  apply();
  dark?.addEventListener?.('change', apply);
}

/** The season and TV mode as the server says (app:config, or a room's perks). */
export function setLook(next: Partial<Look> | undefined | null) {
  if (!next) return;
  const merged: Look = {
    season: isSeason(next.season) ? next.season : look.season,
    tvMode: isTvMode(next.tvMode) ? next.tvMode : look.tvMode,
    // An older server sends no music fields: keep what we had.
    music: typeof next.music === 'boolean' ? next.music : look.music,
    musicVolume: next.musicVolume === undefined ? look.musicVolume : musicVolumeOf(next.musicVolume),
  };
  if (merged.season === look.season && merged.tvMode === look.tvMode && merged.music === look.music && merged.musicVolume === look.musicVolume) return;
  look = merged;
  write(LOOK_KEY, JSON.stringify(look));
  apply();
}

/** The player's choice on this phone: follow the device, or always light / dark. */
export function setPlayerMode(m: Mode) {
  playerMode = m;
  write(MODE_KEY, m);
  apply();
}

function useLookVersion() {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
}

export function useSeason(): Season {
  useLookVersion();
  return look.season;
}

const MODE_LABEL: Record<Mode, { icon: string; text: string }> = {
  auto: { icon: '📱', text: 'المظهر يتبع جهازك' },
  light: { icon: '☀️', text: 'الوضع النهاري' },
  dark: { icon: '🌙', text: 'الوضع الليلي' },
};

/** Settings-menu item that cycles: follow the device → light → dark. */
export function ModeButton() {
  useLookVersion();
  const next = MODES[(MODES.indexOf(playerMode) + 1) % MODES.length];
  const now = MODE_LABEL[playerMode];
  return (
    <button
      className="menu-item"
      role="menuitem"
      data-testid="mode-btn"
      onClick={() => setPlayerMode(next)}
      aria-label={`${now.text}. اضغط للتبديل إلى: ${MODE_LABEL[next].text}`}
    >
      <span aria-hidden>{now.icon}</span> {now.text}
    </button>
  );
}

/** Settings-menu item: this device's background music (shown only when the owner allows it). */
export function MusicButton() {
  const { allowed, on, playing } = useMusic();
  if (!allowed) return null;
  return (
    <button className="menu-item" role="menuitem" data-testid="music-btn" data-playing={playing} aria-pressed={on} onClick={() => setMusicChosen(!on)}
      aria-label={on ? 'إيقاف الموسيقى' : 'تشغيل الموسيقى'}>
      <span aria-hidden>{on ? '🎵' : '🔕'}</span> {on ? 'الموسيقى تعمل' : 'الموسيقى متوقفة'}
    </button>
  );
}

/** The season's greeting (nothing when no season is on). */
export function SeasonRibbon() {
  const season = useSeason();
  if (season === 'none') return null;
  return <p className="season-ribbon" data-testid="season-ribbon">{SEASON_INFO[season].greeting}</p>;
}

/** A few ornaments floating behind the page (decoration only). */
export function SeasonDecor() {
  const season = useSeason();
  if (season === 'none') return null;
  return (
    <div className="season-decor" aria-hidden>
      {SEASON_INFO[season].decor.map((e, i) => <span key={i}>{e}</span>)}
    </div>
  );
}
