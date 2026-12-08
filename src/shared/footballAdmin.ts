// Adding and editing footballers from the admin panel (and, later, from the AI tool): one player at
// a time, on top of the saved content.
import type { ContentPack } from './content';
import { normalizeArabic } from './arabicNormalize';
import { cleanFacts, playerItem, today, type PlayerFacts } from './football';
import { factSection } from './sections';
import type { Item } from './types';

export interface PlayerInput {
  /** Absent for a new player. */
  id?: string;
  name: string;
  aliases: string[];
  facts: PlayerFacts;
  hard?: boolean;
  disabled?: boolean;
}

export class PlayerError extends Error {}

const clean = (s: unknown, max: number) => Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

/** A new player's id: fb_ plus a short random part (names are Arabic, ids are a-z0-9_). */
export function newPlayerId(rand: () => number = Math.random): string {
  return `fb_p${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

/** "YYYY-MM" for the facts' «last checked» date. */
export const monthOf = (d: Date) => d.toISOString().slice(0, 7);

/**
 * Put one player into the content (new or replacing the one with the same id). Throws PlayerError
 * with a message for the owner when something is missing or a name is already another player's.
 */
export function upsertPlayer(pack: ContentPack, input: PlayerInput, now = today(), rand?: () => number): { pack: ContentPack; item: Item } {
  const name = clean(input.name, 40);
  if (!name) throw new PlayerError('اكتب اسم اللاعب');
  const facts = cleanFacts({ ...input.facts, checked: monthOf(now) }, now);
  if (!facts) throw new PlayerError('معلومات اللاعب ناقصة: سنة الميلاد والجنسية والمركز مطلوبة');
  const aliases = [...new Set((Array.isArray(input.aliases) ? input.aliases : []).map((a) => clean(a, 40)).filter((a) => a && a !== name))].slice(0, 20);
  const existing = input.id ? pack.items.find((i) => i.id === input.id && i.section === 'football') : undefined;
  if (input.id && !existing) throw new PlayerError('اللاعب غير موجود');
  const id = existing?.id ?? newPlayerId(rand);

  // Every name must point to one active player, or typing it would be ambiguous.
  if (!input.disabled) {
    const mine = new Set([name, ...aliases].map(normalizeArabic));
    const clash = pack.items.find(
      (i) => i.section === 'football' && !i.disabled && i.id !== id && [i.name, ...i.aliases].some((n) => mine.has(normalizeArabic(n))),
    );
    if (clash) throw new PlayerError(`الاسم مستخدم للاعب آخر: «${clash.name}». غيّر الاسم أو احذف الاسم البديل المشترك.`);
  }

  const item = playerItem({ id, name, aliases, facts, hard: !!input.hard, disabled: !!input.disabled }, now);
  const items = existing ? pack.items.map((i) => (i.id === id ? item : i)) : [...pack.items, item];
  return { pack: { ...pack, items }, item };
}

/** Archive or bring back a player (archived players stay for rounds already started). */
export function setPlayerDisabled(pack: ContentPack, id: string, disabled: boolean): ContentPack {
  const item = pack.items.find((i) => i.id === id && i.section === 'football');
  if (!item) throw new PlayerError('اللاعب غير موجود');
  return { ...pack, items: pack.items.map((i) => (i.id === id ? { ...i, disabled: disabled || undefined } : i)) };
}

/**
 * The content tab edits everyday things only: when it saves, the footballers, artists… stay as they
 * are on the server (they may have been changed in their own tab meanwhile).
 */
export function keepServerFootball(incoming: ContentPack, saved: ContentPack): ContentPack {
  const facts = (i: Item) => !!factSection(i.section);
  return { ...incoming, items: [...incoming.items.filter((i) => !facts(i)), ...saved.items.filter(facts)] };
}
