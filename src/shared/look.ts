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
}

export const SEASON_INFO: Record<Exclude<Season, 'none'>, SeasonInfo> = {
  ramadan: { name: 'رمضان', icon: '🌙', greeting: 'رمضان كريم 🌙', decor: ['🌙', '⭐', '🏮', '✨', '🌙', '⭐'] },
  eid: { name: 'العيد', icon: '🎉', greeting: 'عيدكم مبارك 🎉', decor: ['🎉', '🎈', '🎁', '✨', '🍬', '🎊'] },
  national: { name: 'اليوم الوطني', icon: '💚', greeting: 'اليوم الوطني 💚', decor: ['💚', '🌴', '⚔️', '✨', '💚', '🎆'] },
  summer: { name: 'الصيف', icon: '☀️', greeting: 'صيف ممتع ☀️', decor: ['☀️', '🌊', '🍉', '🏖️', '🍦', '🌴'] },
  festive: { name: 'احتفالي', icon: '✨', greeting: 'أجواء احتفالية ✨', decor: ['✨', '🎊', '🎈', '⭐', '🎉', '🎆'] },
};

export const isSeason = (v: unknown): v is Season => typeof v === 'string' && (SEASONS as readonly string[]).includes(v);

/** The TV screen: always dark (as before), always light, or following the TV's own setting. */
export const TV_MODES = ['dark', 'light', 'auto'] as const;
export type TvMode = (typeof TV_MODES)[number];
export const isTvMode = (v: unknown): v is TvMode => typeof v === 'string' && (TV_MODES as readonly string[]).includes(v);

/** What every device needs to dress itself (in app:config and in each room's perks). */
export interface Look {
  season: Season;
  tvMode: TvMode;
}
