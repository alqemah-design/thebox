// The subscription page (/pricing): what a free host gets against a subscriber. The server sends
// the owner's settings as `tiers` in app:config (src/server/settingsCore.ts publicTiers), so the page
// always says what the game really does; the build writes the page with the default settings first.
import { countLabel } from './countLabel';
import { SECTION_LABELS } from './sectionLabels';
import type { SectionId } from './types';

/** Free for everyone, or for subscribers only. */
export type Access = 'free' | 'paid';

export interface PublicTiers {
  /** Creating a room needs an account. Off = everything is free and unlimited (the launch period). */
  requireAccount: boolean;
  /** Games each account may start for free, all sections together. */
  freeGames: number;
  freeMaxPlayers: number;
  maxPlayers: number;
  /** The lobby's sections in order (general first, free play last); locked = subscribers only. */
  sections: { id: string; locked: boolean }[];
  /** null = turned off by the owner (left out of the table). */
  harmony: Access | null;
  cards: Access | null;
  hardItems: Access;
  tv: Access;
  bot: boolean;
}

/** One line of the table: text, or true (included) / false (not included). */
export interface CompareRow {
  label: string;
  free: string | boolean;
  paid: string | boolean;
}

const included = (a: Access) => a === 'free';

export function compareRows(t: PublicTiers): CompareRow[] {
  const rows: CompareRow[] = [
    { label: '🎲 عدد الألعاب', free: t.freeGames > 0 ? `${countLabel(t.freeGames, 'لعبة')} مجاناً` : false, paid: 'بلا حدود' },
    {
      label: '👥 اللاعبون في الغرفة',
      free: `حتى ${countLabel(Math.min(t.freeMaxPlayers, t.maxPlayers), 'لاعب')}`,
      paid: `حتى ${countLabel(t.maxPlayers, 'لاعب')}`,
    },
  ];
  for (const s of t.sections) {
    const l = SECTION_LABELS[s.id as SectionId];
    if (!l) continue;
    rows.push({ label: s.id === 'free' ? `${l.icon} ${l.title}` : `${l.icon} قسم ${l.title}`, free: !s.locked, paid: true });
  }
  if (t.harmony) rows.push({ label: '🤝 صناديق التناغم', free: included(t.harmony), paid: true });
  rows.push({ label: '🎯 تحدي الصندوق الواحد', free: true, paid: true });
  if (t.cards) rows.push({ label: '🃏 كروت القوة', free: included(t.cards), paid: true });
  rows.push({ label: '🔥 الأشياء الصعبة', free: included(t.hardItems), paid: true });
  rows.push({ label: '📺 العرض على التلفزيون', free: included(t.tv), paid: true });
  if (t.bot) rows.push({ label: '🤖 الروبوت يلعب معكم', free: true, paid: true });
  rows.push({ label: '🎉 من تدعوهم يلعبون مجاناً بدون تسجيل', free: true, paid: true });
  return rows;
}

