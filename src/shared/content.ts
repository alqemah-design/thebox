// Game content: properties (attributes), questions and items, plus the players' avatars.
// The JSON files are the built-in defaults. The owner can replace the content from the admin
// panel; setContent() swaps it in place, so every module that imported these arrays and maps
// sees the new content without re-importing.
import attributesJson from '../../content/attributes.json';
import itemsJson from '../../content/items.json';
import questionsJson from '../../content/questions.json';
import { normalizeArabic } from './arabicNormalize';
import { AVATARS, DEFAULT_AVATARS } from './sanitize';
import type { Answer, Attribute, Item, Question } from './types';

/** Everything the admin panel can edit, as one versioned pack. */
export interface ContentPack {
  /** Increases on every save; 0 = the built-in content. */
  version: number;
  attributes: Attribute[];
  items: Item[];
  questions: Question[];
  avatars: string[];
  /** Which revision of the built-in content this pack started from (see CONTENT_REVISION). */
  baseRevision?: number;
}

/**
 * Raised whenever the built-in answers are corrected. Content saved from the admin panel keeps the
 * revision it started from, so the panel can offer to merge newer corrections into it.
 * 2: review of all answers (bathroom items are "inside the house", glass in phones and cars, …).
 * 3: 34 new questions (texture, colours, taste, shops, who uses it, moves, wings, tail, …) answered
 *    for every built-in item; some wordings moved to the new, more precise questions.
 * 4: 66 more questions (materials, shapes, sizes, uses, animals, food, places, …): 171 in all.
 * 5: 100 more hidden items (281 in all), answered on every question; a few names moved to their own item.
 */
export const CONTENT_REVISION = 5;

/** Other names that now belong to their own built-in item (e.g. «فنجان» is no longer the cup). */
const RETIRED_ALIASES: Record<string, string[]> = {
  cup: ['فنجان'],
  kettle: ['سخان ماء'],
  abaya: ['بشت'],
  shoe: ['نعال'],
  ship: ['قارب'],
  mabkhara: ['بخور'],
};

/** Wordings that now belong to a newer, more precise question (removed from the old one on merge). */
const RETIRED_WORDINGS: Record<string, string[]> = {
  q_legs: ['يمشي', 'رجلين'],
  q_flies: ['له جناح', 'اجنحة', 'في السماء'],
  q_health: ['صيدلية'],
  q_fridge: ['بارد'],
  q_small: ['ينحط في الجيب', 'يدخل الجيب', 'في الجيب'],
  q_kids: ['يحبونه الأطفال'],
  q_dangerous: ['مفترس'],
  q_sea: ['يسبح'],
  q_liquid: ['يذوب'],
  q_electric: ['يشحن'],
  q_multi_part: ['زوج'],
  q_school: ['مكتب'],
  q_sound: ['يزعج', 'ازعاج'],
  q_sharp: ['يقطع'],
  q_opens: ['له غطاء'],
};
/** Built-in question texts that were reworded: replaced only if the owner kept the old text. */
const REWORDED: Record<string, [string, string]> = {
  q_kids: ['هل هو للأطفال؟', 'هل هو خاص بالأطفال؟'],
};

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** The built-in content shipped with the game. */
export const DEFAULT_CONTENT: ContentPack = Object.freeze({
  version: 0,
  attributes: attributesJson as Attribute[],
  items: itemsJson as Item[],
  questions: questionsJson as Question[],
  avatars: DEFAULT_AVATARS,
  baseRevision: CONTENT_REVISION,
}) as ContentPack;

/**
 * Bring the built-in corrections into content saved from the admin panel: built-in items get the
 * corrected answers; their names, icons, other names, category and deletion are kept, and so are
 * the owner's own items and the answers to questions the owner added.
 */
export function mergeBuiltInFixes(pack: ContentPack): {
  pack: ContentPack; changed: string[]; addedQuestions: number; addedItems: number; skippedItems: string[]; ownItems: number;
} {
  const builtIn = new Map(DEFAULT_CONTENT.items.map((i) => [i.id, i]));
  const builtInAttrs = new Set(DEFAULT_CONTENT.attributes.map((a) => a.id));
  const changed: string[] = [];
  const items = pack.items.map((item) => {
    const def = builtIn.get(item.id);
    if (!def) return item;
    const retiredNames = RETIRED_ALIASES[item.id] ?? [];
    if (item.aliases.some((a) => retiredNames.includes(a))) item = { ...item, aliases: item.aliases.filter((a) => !retiredNames.includes(a)) };
    const own = (list: string[]) => list.filter((a) => !builtInAttrs.has(a));
    const yes = [...def.yes, ...own(item.yes)];
    const sometimes = [...def.sometimes, ...own(item.sometimes)];
    const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
    if (same(yes, item.yes) && same(sometimes, item.sometimes)) return item;
    changed.push(item.name);
    return { ...item, yes, sometimes };
  });
  // Built-in questions gain the new ways of asking them (the owner's own wordings stay), lose the
  // wordings that moved to a more precise question, and new built-in questions are added.
  const builtInQuestions = new Map(DEFAULT_CONTENT.questions.map((q) => [q.id, q]));
  const questions = pack.questions.map((q) => {
    const def = builtInQuestions.get(q.id);
    if (!def) return q;
    const retired = RETIRED_WORDINGS[q.id] ?? [];
    const variants = [...q.variants.filter((v) => !retired.includes(v)), ...def.variants.filter((v) => !q.variants.includes(v))];
    const reworded = REWORDED[q.id];
    const text = reworded && q.text === reworded[0] ? reworded[1] : q.text;
    return { ...q, text, variants };
  });
  const haveQ = new Set(questions.map((q) => q.id));
  const newQuestions = DEFAULT_CONTENT.questions.filter((q) => !haveQ.has(q.id));
  const haveA = new Set(pack.attributes.map((a) => a.id));
  const attributes = [...pack.attributes, ...DEFAULT_CONTENT.attributes.filter((a) => !haveA.has(a.id))];
  // New built-in items are added, unless one of their names is already used by an item the owner
  // has (two items answering to the same name would be ambiguous).
  const taken = new Set(items.filter((i) => !i.disabled).flatMap((i) => [i.name, ...i.aliases].map(normalizeArabic)));
  const haveI = new Set(items.map((i) => i.id));
  const skippedItems: string[] = [];
  const newItems = DEFAULT_CONTENT.items.filter((i) => {
    if (haveI.has(i.id)) return false;
    if ([i.name, ...i.aliases].some((n) => taken.has(normalizeArabic(n)))) {
      skippedItems.push(i.name);
      return false;
    }
    return true;
  });
  return {
    pack: { ...pack, attributes, items: [...items, ...newItems], questions: [...questions, ...newQuestions], baseRevision: CONTENT_REVISION },
    changed,
    addedQuestions: newQuestions.length,
    addedItems: newItems.length,
    skippedItems,
    ownItems: pack.items.filter((i) => !builtIn.has(i.id)).length,
  };
}

export const ATTRIBUTES: Attribute[] = clone(DEFAULT_CONTENT.attributes);
export const ITEMS: Item[] = clone(DEFAULT_CONTENT.items);
export const QUESTIONS: Question[] = clone(DEFAULT_CONTENT.questions);

export const ITEMS_BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const QUESTIONS_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

let version = 0;
/** Version of the content currently loaded (0 = built-in). */
export const contentVersion = () => version;

/** Replace the content in place (arrays and maps keep their identity). */
export function setContent(pack: ContentPack) {
  const c = clone(pack);
  ATTRIBUTES.splice(0, ATTRIBUTES.length, ...c.attributes);
  ITEMS.splice(0, ITEMS.length, ...c.items);
  QUESTIONS.splice(0, QUESTIONS.length, ...c.questions);
  ITEMS_BY_ID.clear();
  for (const i of ITEMS) ITEMS_BY_ID.set(i.id, i);
  QUESTIONS_BY_ID.clear();
  for (const q of QUESTIONS) QUESTIONS_BY_ID.set(q.id, q);
  if (c.avatars?.length) AVATARS.splice(0, AVATARS.length, ...c.avatars);
  version = c.version;
}

/** The content currently loaded, as a pack (for the admin panel). */
export function currentContent(): ContentPack {
  return clone({ version, attributes: ATTRIBUTES, items: ITEMS, questions: QUESTIONS, avatars: AVATARS });
}

/** Items players can hide, pick or be dealt (archived items are kept only for games in progress). */
export const enabledItems = () => ITEMS.filter((i) => !i.disabled);
export const enabledQuestions = () => QUESTIONS.filter((q) => !q.disabled);

/** Short label of a property, e.g. "معدن" (used on the answer chips). */
export const attrLabel = (id: string) => ATTRIBUTES.find((a) => a.id === id)?.label ?? id;

export function answerFor(item: Item, attr: string): Answer {
  if (item.yes.includes(attr)) return 'yes';
  if (item.sometimes.includes(attr)) return 'sometimes';
  return 'no';
}
