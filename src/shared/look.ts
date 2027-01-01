// The game's look: seasonal themes the owner switches on from the panel, and the TV's light or
// dark mode. Players' phones follow the device (or the player's own choice, kept on the phone).

export const SEASONS = ['none', 'ramadan', 'eid', 'national', 'summer', 'festive'] as const;
export type Season = (typeof SEASONS)[number];

export interface SeasonInfo {
  name: string;
  icon: string;
  /** Greeting shown at the top of the home screen and the TV. */
  greeting: string;
  /** Ornaments floating in the background (six). */
  decor: string[];
  /**
   * A drawn scene behind the page instead of the floating ornaments (client/public/seasons/<id>/), made
   * for the dark look only: while it is on, every device shows the dark look.
   */
  scene?: boolean;
}

export const SEASON_INFO: Record<Exclude<Season, 'none'>, SeasonInfo> = {
  ramadan: { name: 'رمضان', icon: '🌙', greeting: 'رمضان كريم 🌙', decor: ['🌙', '⭐', '🏮', '✨', '🌙', '⭐'], scene: true },
  eid: { name: 'العيد', icon: '🎉', greeting: 'عيدكم مبارك 🎉', decor: ['🎉', '🎈', '🎁', '✨', '🍬', '🎊'] },
  national: { name: 'اليوم الوطني', icon: '💚', greeting: 'اليوم الوطني 💚', decor: ['💚', '🌴', '⚔️', '✨', '💚', '🎆'] },
  summer: { name: 'الصيف', icon: '☀️', greeting: 'صيف ممتع ☀️', decor: ['☀️', '🌊', '🍉', '🏖️', '🍦', '🌴'] },
  festive: { name: 'احتفالي', icon: '✨', greeting: 'أجواء احتفالية ✨', decor: ['✨', '🎊', '🎈', '⭐', '🎉', '🎆'] },
};

export const isSeason = (v: unknown): v is Season => typeof v === 'string' && (SEASONS as readonly string[]).includes(v);

/**
 * The game's everyday look, chosen by the owner: «الكلاسيكي» (the purple box colours, light and dark)
 * or a drawn theme: «لاغون» (a turquoise glow and glass cubes, by day and by night), «غابة الزمرد» or
 * «سرّ نجد» (dark only). A season, while on, dresses the game
 * instead, and the base theme comes back after it.
 */
export const THEMES = ['classic', 'lagoon', 'emerald', 'najd'] as const;
export type Theme = (typeof THEMES)[number];
export const isTheme = (v: unknown): v is Theme => typeof v === 'string' && (THEMES as readonly string[]).includes(v);
export const THEME_INFO: Record<Theme, { name: string; icon: string; text: string; darkOnly?: boolean; thumbs?: string[] }> = {
  classic: { name: 'الكلاسيكي', icon: '📦', text: 'ألوان الصندوق البنفسجية المعروفة، نهاري وليلي.' },
  lagoon: {
    name: 'لاغون', icon: '💎', text: 'وهج فيروزي ومكعبات زجاجية وأزرار ذهبية: كحلي ليلاً، وسماوي فاتح نهاراً.',
    thumbs: ['/themes/lagoon/thumbnail.webp', '/themes/lagoon/light/thumbnail.webp'],
  },
  emerald: {
    name: 'غابة الزمرد', icon: '🌿', text: 'غابة خضراء وأعمدة قديمة فوق الماء، وألواح بإطار ذهبي، وأزرار ذهبية ونعناعية: ليلاً تحت القمر، ونهاراً في ضوء الشمس.',
    thumbs: ['/themes/emerald/thumbnail.webp', '/themes/emerald/light/thumbnail.webp'],
  },
  najd: {
    name: 'سرّ نجد', icon: '🏰', text: 'بيوت طين وفوانيس، وألواح بشريط سدو، وأزرار ذهبية وكريمية: غروب دافئ ليلاً، وسماء زرقاء نهاراً.',
    thumbs: ['/themes/najd/thumbnail.webp', '/themes/najd/light/thumbnail.webp'],
  },
};

/** The TV screen: always dark (as before), always light, or following the TV's own setting. */
export const TV_MODES = ['dark', 'light', 'auto'] as const;
export type TvMode = (typeof TV_MODES)[number];
export const isTvMode = (v: unknown): v is TvMode => typeof v === 'string' && (TV_MODES as readonly string[]).includes(v);

/**
 * Background music (client/public/music/): the owner turns it on or off for everyone and sets how
 * loud it is. On top of that each device has its own switch: the TV starts with it on, phones off
 * (players in one room would hear several phones out of step, and many play on a voice call).
 */
export const MUSIC_VOLUME_MIN = 5;
export const MUSIC_VOLUME_MAX = 100;
export const MUSIC_VOLUME_DEFAULT = 40;

/** What every device needs to dress itself (in app:config and in each room's perks). */
export interface Look {
  season: Season;
  /** The everyday look when no season is on (older servers send none: classic). */
  theme?: Theme;
  tvMode: TvMode;
  /** The owner allows the background music. */
  music: boolean;
  /** Its loudness, MUSIC_VOLUME_MIN–MUSIC_VOLUME_MAX (percent). */
  musicVolume: number;
}

export const musicVolumeOf = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(MUSIC_VOLUME_MAX, Math.max(MUSIC_VOLUME_MIN, Math.round(v))) : MUSIC_VOLUME_DEFAULT;

/** The look the server sends, from its settings. */
export function lookOf(s: { season?: Season; seasonAuto?: boolean; theme?: Theme; tvMode?: TvMode; music?: boolean; musicVolume?: number }, now: number = Date.now()): Look {
  return { season: activeSeason(s, now), theme: isTheme(s.theme) ? s.theme : 'classic', tvMode: isTvMode(s.tvMode) ? s.tvMode : 'dark', music: s.music !== false, musicVolume: musicVolumeOf(s.musicVolume) };
}

/* ---------------- Automatic themes by date ---------------- */

/**
 * When the owner turns on «تلقائي حسب التاريخ», the theme follows the calendar in Saudi time:
 * Eid al-Fitr (1–3 Shawwal) and Eid al-Adha (9–13 Dhu al-Hijjah, from the day of Arafah) → العيد;
 * Ramadan → رمضان; 20–24 September → اليوم الوطني; July and August → الصيف; otherwise none.
 * Hijri dates are the Umm al-Qura calendar (the official sighting may differ by a day).
 */
export const SEASON_TIME_ZONE = 'Asia/Riyadh';

interface Day { hy: number; hm: number; hd: number; gm: number; gd: number }

let hijri: Intl.DateTimeFormat | null | undefined;
const gregorian = new Intl.DateTimeFormat('en-u-nu-latn', { timeZone: SEASON_TIME_ZONE, month: 'numeric', day: 'numeric' });

/** The Umm al-Qura formatter, or null where the runtime does not have that calendar. */
function hijriFormat(): Intl.DateTimeFormat | null {
  if (hijri !== undefined) return hijri;
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: SEASON_TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' });
    hijri = f.resolvedOptions().calendar === 'islamic-umalqura' ? f : null;
  } catch {
    hijri = null;
  }
  return hijri;
}

const parts = (f: Intl.DateTimeFormat, t: number) => Object.fromEntries(f.formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));

function dayOf(t: number): Day {
  const g = parts(gregorian, t);
  const h = hijriFormat();
  const hp = h ? parts(h, t) : { year: 0, month: 0, day: 0 };
  return { hy: hp.year, hm: hp.month, hd: hp.day, gm: g.month, gd: g.day };
}

/** The occasion on a given moment, or null on an ordinary day. */
export function seasonOn(t: number): Exclude<Season, 'none' | 'festive'> | null {
  const d = dayOf(t);
  if ((d.hm === 10 && d.hd <= 3) || (d.hm === 12 && d.hd >= 9 && d.hd <= 13)) return 'eid';
  if (d.hm === 9) return 'ramadan';
  if (d.gm === 9 && d.gd >= 20 && d.gd <= 24) return 'national';
  if (d.gm === 7 || d.gm === 8) return 'summer';
  return null;
}

/** The theme everyone sees now: the owner's choice, or the calendar's when automatic is on. */
export function activeSeason(s: { season?: Season; seasonAuto?: boolean }, now: number = Date.now()): Season {
  if (s.seasonAuto) return seasonOn(now) ?? 'none';
  return s.season ?? 'none';
}

/** The next occasions from a moment (for the panel): each one's first and last day, in order. */
export function upcomingSeasons(now: number, days = 400): { season: Exclude<Season, 'none' | 'festive'>; from: number; to: number }[] {
  const out: { season: Exclude<Season, 'none' | 'festive'>; from: number; to: number }[] = [];
  const DAY = 86_400_000;
  let current = seasonOn(now);
  let start = now;
  for (let i = 1; i <= days; i++) {
    const t = now + i * DAY;
    const s = seasonOn(t);
    if (s === current) continue;
    if (current) out.push({ season: current, from: start, to: t - DAY });
    current = s;
    start = t;
  }
  return out;
}
