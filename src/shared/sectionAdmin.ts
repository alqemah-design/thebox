// Adding and editing the items of a facts section (artists…) from the admin panel: one at a time, on
// top of the saved content. Football has its own (footballAdmin.ts), with the same rules.
import { normalizeArabic } from './arabicNormalize';
import type { ContentPack } from './content';
import { factSection } from './sections';
import type { Item, SectionId } from './types';

export interface SectionItemInput {
  /** Absent for a new one. */
  id?: string;
  name: string;
  aliases: string[];
  facts: Record<string, unknown>;
  hard?: boolean;
  disabled?: boolean;
}

export class SectionItemError extends Error {}

const clean = (s: unknown, max: number) => Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');
const PREFIX: Partial<Record<SectionId, string>> = { artists: 'art_', cars: 'ca_', brands: 'br_' };

/** A new item's id: the section's prefix plus a short random part (names are Arabic, ids are a-z0-9_). */
export function newSectionItemId(section: SectionId, rand: () => number = Math.random): string {
  return `${PREFIX[section] ?? `${section.slice(0, 3)}_`}n${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

/**
 * Put one item into its section (new, or replacing the one with the same id). Throws
 * SectionItemError with a message for the owner when something is missing or a name is taken.
 */
export function upsertSectionItem(pack: ContentPack, section: SectionId, input: SectionItemInput, now = new Date(), rand?: () => number): { pack: ContentPack; item: Item } {
  const def = factSection(section);
  if (!def || section === 'football') throw new SectionItemError('قسم غير معروف');
  const name = clean(input?.name, 40);
  if (!name) throw new SectionItemError(`اكتب اسم ال${def.one}`);
  const facts = def.clean({ ...(input.facts ?? {}), checked: now.toISOString().slice(0, 7) });
  if (!facts) throw new SectionItemError(`معلومات ال${def.one} ناقصة أو غير صحيحة`);
  const aliases = [...new Set((Array.isArray(input.aliases) ? input.aliases : []).map((a) => clean(a, 40)).filter((a) => a && a !== name))].slice(0, 20);
  const existing = input.id ? pack.items.find((i) => i.id === input.id && i.section === section) : undefined;
  if (input.id && !existing) throw new SectionItemError(`ال${def.one} غير موجود`);
  const id = existing?.id ?? newSectionItemId(section, rand);
  if (!input.disabled) {
    const mine = new Set([name, ...aliases].map(normalizeArabic));
    const clash = pack.items.find((i) => i.section === section && !i.disabled && i.id !== id && [i.name, ...i.aliases].some((n) => mine.has(normalizeArabic(n))));
    if (clash) throw new SectionItemError(`الاسم مستخدم لـ«${clash.name}». غيّر الاسم أو احذف الاسم البديل المشترك.`);
  }
  const item = def.item({ id, name, aliases, facts, hard: !!input.hard, disabled: !!input.disabled });
  const items = existing ? pack.items.map((i) => (i.id === id ? item : i)) : [...pack.items, item];
  return { pack: { ...pack, items }, item };
}

/** Archive or bring back an item (archived ones stay for rounds already started). */
export function setSectionItemDisabled(pack: ContentPack, section: SectionId, id: string, disabled: boolean): ContentPack {
  if (!pack.items.some((i) => i.id === id && i.section === section)) throw new SectionItemError('غير موجود');
  return { ...pack, items: pack.items.map((i) => (i.id === id ? { ...i, disabled: disabled || undefined } : i)) };
}
