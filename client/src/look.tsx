// Dresses the page: light or dark mode and the owner's seasonal theme (data-mode / data-season on
// <html>, read by styles.css). The player's own mode choice stays on their phone; the season and
// the TV's mode come from the server (app:config, then each room update) and are remembered so the
// next visit opens in the right look before the server answers.
import { useEffect, useState } from 'react';
import { setMusicChosen, useMusic } from './music';
import { SEASON_INFO, THEME_INFO, isSeason, isTheme, isTvMode, musicVolumeOf, type Look, type Season, type Theme, type TvMode } from '../../src/shared/look';

export type Mode = 'auto' | 'light' | 'dark';
const MODE_KEY = 'alsundooq:mode';
const LOOK_KEY = 'alsundooq:look';
/** A season or a base theme the owner tries on this device only, from the panel (nobody else sees it). */
const PREVIEW_KEY = 'alsundooq:look-preview';
export type Preview = { kind: 'season'; id: Exclude<Season, 'none'> } | { kind: 'theme'; id: Theme };
const previewOf = (v: string | null | undefined): Preview | null => {
  const [kind, id] = (v ?? '').split(':');
  if (kind === 'season' && isSeason(id) && id !== 'none') return { kind, id };
  if (kind === 'theme' && isTheme(id)) return { kind, id };
  return null;
};
const previewKey = (p: Preview) => `${p.kind}:${p.id}`;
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
    return { season: isSeason(v.season) ? v.season : 'none', theme: isTheme(v.theme) ? v.theme : 'classic', tvMode: isTvMode(v.tvMode) ? v.tvMode : 'dark', music: v.music !== false, musicVolume: musicVolumeOf(v.musicVolume) };
  } catch {
    return { season: 'none', theme: 'classic', tvMode: 'dark', music: true, musicVolume: musicVolumeOf(undefined) };
  }
})();
let preview: Preview | null = previewOf(read(PREVIEW_KEY));
const listeners = new Set<() => void>();
const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

/**
 * The season this page wears: the owner's preview on this device, else the owner's choice. Previewing
 * a base theme shows it without the season, so the owner sees the theme itself.
 */
const shown = (): Season => (preview ? (preview.kind === 'season' ? preview.id : 'none') : look.season);
/** The base theme this page wears: a season, while on, dresses the game instead. */
const shownTheme = (): Theme => {
  if (shown() !== 'none') return 'classic';
  if (preview?.kind === 'theme') return preview.id;
  return isTheme(look.theme) ? look.theme : 'classic';
};
/** A season with a drawn scene, or a dark-only theme: the dark look on every device. */
const sceneOn = () => {
  if (page === 'admin') return false;
  const s = shown();
  return s !== 'none' ? SEASON_INFO[s].scene === true : THEME_INFO[shownTheme()].darkOnly === true;
};

/** The mode in use on this page: the TV follows the owner, everything else the player. */
const wanted = (): Mode => (page === 'tv' ? (look.tvMode as TvMode) : playerMode);
const resolved = (): 'light' | 'dark' => {
  if (sceneOn()) return 'dark';
  const m = wanted();
  if (m !== 'auto') return m;
  return dark && !dark.matches ? 'light' : 'dark';
};

function apply() {
  const root = document.documentElement;
  const mode = resolved();
  root.dataset.mode = mode;
  // The owner's panel stays plain; the game and the TV wear the season.
  if (page !== 'admin' && shown() !== 'none') root.dataset.season = shown();
  else delete root.dataset.season;
  if (page !== 'admin' && shownTheme() !== 'classic') root.dataset.theme = shownTheme();
  else delete root.dataset.theme;
  // The status bar: the theme's own colour if it has one (Lagoon matches its floor), else the panel.
  const css = getComputedStyle(root);
  const bar = (css.getPropertyValue('--bar') || css.getPropertyValue('--bg2')).trim();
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
  // The owner starts or ends a preview from the panel in another tab.
  addEventListener('storage', (e) => {
    if (e.key !== PREVIEW_KEY) return;
    preview = previewOf(e.newValue);
    apply();
  });
}

/** The season and TV mode as the server says (app:config, or a room's perks). */
export function setLook(next: Partial<Look> | undefined | null) {
  if (!next) return;
  const merged: Look = {
    season: isSeason(next.season) ? next.season : look.season,
    // An older server sends no theme: the classic look.
    theme: isTheme(next.theme) ? next.theme : 'classic',
    tvMode: isTvMode(next.tvMode) ? next.tvMode : look.tvMode,
    // An older server sends no music fields: keep what we had.
    music: typeof next.music === 'boolean' ? next.music : look.music,
    musicVolume: next.musicVolume === undefined ? look.musicVolume : musicVolumeOf(next.musicVolume),
  };
  if (merged.season === look.season && merged.theme === look.theme && merged.tvMode === look.tvMode && merged.music === look.music && merged.musicVolume === look.musicVolume) return;
  look = merged;
  write(LOOK_KEY, JSON.stringify(look));
  apply();
}

/**
 * Try a season or a base theme on this device only (the owner, from the panel): the game and the TV
 * opened in this browser wear it, whatever the owner's setting says. Null ends the preview.
 */
export function setLookPreview(p: Preview | null) {
  preview = p;
  if (preview) write(PREVIEW_KEY, previewKey(preview));
  else {
    try { localStorage.removeItem(PREVIEW_KEY); } catch { /* storage unavailable */ }
  }
  apply();
}
export const lookPreview = () => preview;
export const previewName = (p: Preview) => (p.kind === 'season' ? SEASON_INFO[p.id] : THEME_INFO[p.id]);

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
  return shown();
}

const MODE_LABEL: Record<Mode, { icon: string; text: string }> = {
  auto: { icon: '📱', text: 'المظهر يتبع جهازك' },
  light: { icon: '☀️', text: 'الوضع النهاري' },
  dark: { icon: '🌙', text: 'الوضع الليلي' },
};

/** Settings-menu item that cycles: follow the device → light → dark. */
export function ModeButton() {
  useLookVersion();
  // The season's scene is dark only: no light mode to switch to while it is on.
  if (sceneOn()) return null;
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

/**
 * Behind the page (decoration only): a few floating ornaments, or the season's drawn scene. The scene
 * is richer on the home screen and the TV's waiting screens ('home'), and lighter in a game ('inside').
 */
export function SeasonDecor({ where: asked = 'inside', tv = false }: { where?: 'home' | 'room' | 'inside'; tv?: boolean }) {
  const season = useSeason();
  const theme = shownTheme();
  // The waiting room: Emerald and Najd light it on its own; the others treat it as in a game (a phone)
  // or as a waiting screen (the TV).
  const where = asked === 'room' && (season !== 'none' || theme === 'lagoon') ? (tv ? 'home' : 'inside') : asked;
  if (season === 'none' && (theme === 'emerald' || theme === 'najd')) {
    return (
      <div className={`theme-scene bx-scene${tv ? ' tv-scene' : ''}`} data-scene={theme} data-where={where} data-testid="theme-scene" aria-hidden>
        <i className="bx-side left" /><i className="bx-side right" /><i className="bx-air" />
      </div>
    );
  }
  if (season === 'none') {
    if (theme !== 'lagoon') return null;
    return (
      <div className={`theme-scene lagoon-scene${tv ? ' tv-scene' : ''}`} data-scene="lagoon" data-where={where} data-testid="theme-scene" aria-hidden>
        <div className="scene-art">
          <i className="scene-glow" /><i className="scene-cubes left" /><i className="scene-cubes right" />
        </div>
      </div>
    );
  }
  if (SEASON_INFO[season].scene) {
    return (
      <div className={`season-scene${tv ? ' tv-scene' : ''}`} data-scene={season} data-where={where} data-testid="season-scene" aria-hidden>
        <i className="scene-sky start" /><i className="scene-sky end" />
        <i className="scene-line start" /><i className="scene-line end" />
      </div>
    );
  }
  return (
    <div className="season-decor" aria-hidden>
      {SEASON_INFO[season].decor.map((e, i) => <span key={i}>{e}</span>)}
    </div>
  );
}

/** On the owner's own device while a preview is on: what is shown, and a way back. */
export function SeasonPreviewBadge() {
  useLookVersion();
  if (!preview) return null;
  const info = previewName(preview);
  return (
    <div className="season-preview-badge" role="status" data-testid="season-preview-badge">
      <span>👁️ معاينة {info.name} {info.icon}: على هذا الجهاز فقط</span>
      <button type="button" onClick={() => setLookPreview(null)} data-testid="season-preview-stop">إيقاف المعاينة</button>
    </div>
  );
}
