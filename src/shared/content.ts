// Game content: properties (attributes), questions and items, plus the players' avatars.
// The JSON files are the built-in defaults. The owner can replace the content from the admin
// panel; setContent() swaps it in place, so every module that imported these arrays and maps
// sees the new content without re-importing.
import attributesJson from '../../content/attributes.json';
import itemsJson from '../../content/items.json';
import questionsJson from '../../content/questions.json';
import playersJson from '../../content/football/players.json';
import { normalizeArabic } from './arabicNormalize';
import { deriveAnswers, footballContent, playerItem, withFootballAnswers, type PlayerFacts } from './football';
import { AVATARS, DEFAULT_AVATARS } from './sanitize';
import type { Answer, Attribute, Item, Question, SectionId } from './types';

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
 * 6: the football section: footballers, and questions about nationality, clubs, leagues, position,
 *    age and trophies.
 */
export const CONTENT_REVISION = 8;

/** Other names that now belong to their own built-in item (e.g. «فنجان» is no longer the cup). */
const RETIRED_ALIASES: Record<string, string[]> = {
  cup: ['فنجان'],
  kettle: ['سخان ماء'],
  abaya: ['بشت'],
  shoe: ['نعال'],
  ship: ['قارب'],
  mabkhara: ['بخور'],
  // «طاقية» became its own thing (taqiyah).
  cap: ['طاقية'],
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

const FOOTBALL_CONTENT = footballContent();
type PlayerJson = { id: string; name: string; aliases: string[]; facts: PlayerFacts; hard?: boolean };

/** The built-in content shipped with the game: everyday things, and the football section. */
export const DEFAULT_CONTENT: ContentPack = Object.freeze({
  version: 0,
  attributes: [...(attributesJson as Attribute[]), ...FOOTBALL_CONTENT.attributes],
  items: [...(itemsJson as Item[]), ...(playersJson as PlayerJson[]).map((p) => playerItem(p))],
  questions: [...(questionsJson as Question[]), ...FOOTBALL_CONTENT.questions],
  avatars: DEFAULT_AVATARS,
  baseRevision: CONTENT_REVISION,
}) as ContentPack;

/** Which section a property, item or question belongs to. */
export const sectionOf = (x: { section?: SectionId }): SectionId => x.section ?? 'general';

/**
 * Content saved from the admin panel before the football section existed has none of it: it gets
 * the built-in section as it is (nothing of the owner's is changed). Packs that have it are returned
 * unchanged, so the owner's own football edits are kept.
 */
export function withBuiltInSections(pack: ContentPack): ContentPack {
  const isFootball = (x: { section?: SectionId }) => x.section === 'football';
  const builtIn = <T extends { section?: SectionId }>(list: T[]) => list.filter(isFootball);
  // The football properties and questions are generated from the code's tables (the owner does not
  // edit them): always the code's, with wordings added from the panel kept.
  const saved = new Map(pack.questions.filter(isFootball).map((q) => [q.id, q]));
  const questions = builtIn(DEFAULT_CONTENT.questions).map((q) => {
    const s = saved.get(q.id);
    return s ? { ...q, variants: [...new Set([...q.variants, ...s.variants])], ...(s.disabled ? { disabled: true } : {}) } : q;
  });
  // Players: the saved ones (the owner's), or the built-in list in content saved before the section.
  // A built-in player the owner never checked or edited takes the code's corrections.
  const code = new Map(builtIn(DEFAULT_CONTENT.items).map((i) => [i.id, i]));
  const items = pack.items.some(isFootball)
    ? pack.items.map((i) => {
        const def = i.facts && !i.facts.checked ? code.get(i.id) : undefined;
        return def ? { ...def, ...(i.disabled ? { disabled: true } : {}) } : i;
      })
    : [...pack.items, ...builtIn(DEFAULT_CONTENT.items)];
  return {
    ...pack,
    attributes: [...pack.attributes.filter((a) => !isFootball(a)), ...builtIn(DEFAULT_CONTENT.attributes)],
    items,
    questions: [...pack.questions.filter((q) => !isFootball(q)), ...questions],
  };
}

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
    // Footballers: their answers come from their facts, which the owner keeps up to date.
    if (!def || item.facts) return item;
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
  // has in the same section (two items answering to the same name would be ambiguous).
  const nameKey = (i: Item, n: string) => `${sectionOf(i)}|${normalizeArabic(n)}`;
  const taken = new Set(items.filter((i) => !i.disabled).flatMap((i) => [i.name, ...i.aliases].map((n) => nameKey(i, n))));
  const haveI = new Set(items.map((i) => i.id));
  const skippedItems: string[] = [];
  const newItems = DEFAULT_CONTENT.items.filter((i) => {
    if (haveI.has(i.id)) return false;
    if ([i.name, ...i.aliases].some((n) => taken.has(nameKey(i, n)))) {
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

// Day (UTC) the footballers' answers were last worked out with a running clock.
let answersDay = '';

/**
 * Work the footballers' answers out again for today (their age changes), at most once a day.
 * Call it while handling a request: a Worker's clock is not running while its code loads, so the
 * answers computed then must not stay (they made every player «under 25»). Items change in place.
 */
export function refreshDatedAnswers(now = new Date()) {
  if (now.getUTCFullYear() < 2020) return; // the clock is not running yet
  const day = now.toISOString().slice(0, 10);
  if (day === answersDay) return;
  for (const item of ITEMS) if (item.facts) Object.assign(item, deriveAnswers(item.facts, now));
  answersDay = day;
}

/** Replace the content in place (arrays and maps keep their identity). */
export function setContent(pack: ContentPack) {
  const c = clone(pack);
  ATTRIBUTES.splice(0, ATTRIBUTES.length, ...c.attributes);
  // Footballers' answers are worked out again from their facts (the age changes every year).
  ITEMS.splice(0, ITEMS.length, ...withFootballAnswers(c.items));
  QUESTIONS.splice(0, QUESTIONS.length, ...c.questions);
  ITEMS_BY_ID.clear();
  for (const i of ITEMS) ITEMS_BY_ID.set(i.id, i);
  QUESTIONS_BY_ID.clear();
  for (const q of QUESTIONS) QUESTIONS_BY_ID.set(q.id, q);
  if (c.avatars?.length) AVATARS.splice(0, AVATARS.length, ...c.avatars);
  version = c.version;
  answersDay = '';
  refreshDatedAnswers();
}

/** The content currently loaded, as a pack (for the admin panel). */
export function currentContent(): ContentPack {
  return clone({ version, attributes: ATTRIBUTES, items: ITEMS, questions: QUESTIONS, avatars: AVATARS });
}

/** Items players can hide, pick or be dealt in a section (archived items stay for games in progress). */
export const enabledItems = (section: SectionId = 'general') => ITEMS.filter((i) => !i.disabled && sectionOf(i) === section);
/** Questions that can be asked in a section. */
export const enabledQuestions = (section: SectionId = 'general') => QUESTIONS.filter((q) => !q.disabled && sectionOf(q) === section);

/** A section can be played once it has enough items and questions. */
export const MIN_SECTION_ITEMS = 6;
export const MIN_SECTION_QUESTIONS = 5;
export const sectionPlayable = (section: SectionId) =>
  enabledItems(section).length >= MIN_SECTION_ITEMS && enabledQuestions(section).length >= MIN_SECTION_QUESTIONS;

/** Short label of a property, e.g. "معدن" (used on the answer chips). */
export const attrLabel = (id: string) => ATTRIBUTES.find((a) => a.id === id)?.label ?? id;

export function answerFor(item: Item, attr: string): Answer {
  if (item.yes.includes(attr)) return 'yes';
  if (item.sometimes.includes(attr)) return 'sometimes';
  return 'no';
}
