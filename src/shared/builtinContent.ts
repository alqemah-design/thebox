// The built-in content shipped with the game (content/*.json and the football tables), and how
// content saved from the admin panel is brought up to date with it. Imported by the servers, the
// scripts, the tests and the admin panel (a separate chunk): never by the game's own pages, so the
// game's first download does not grow with every section.
import attributesJson from '../../content/attributes.json';
import itemsJson from '../../content/items.json';
import questionsJson from '../../content/questions.json';
import playersJson from '../../content/football/players.json';
import artistsJson from '../../content/artists/artists.json';
import citiesJson from '../../content/cities/cities.json';
import carsJson from '../../content/cars/cars.json';
import brandsJson from '../../content/brands/brands.json';
import addedAliasesJson from '../../content/added-aliases.json';
import { artistItem, artistsContent, type ArtistFacts } from './artists';
import { cityItem, citiesContent, type CityFacts } from './cities';
import { carItem, carsContent, type CarFacts } from './cars';
import { brandItem, brandsContent, type BrandFacts } from './brands';
import { FACT_SECTION_IDS } from './sections';
import { normalizeArabic } from './arabicNormalize';
import { sectionOf, setContent, type ContentPack } from './content';
import { footballContent, playerItem, type PlayerFacts } from './football';
import { DEFAULT_AVATARS } from './sanitize';
import type { Attribute, Item, Question, SectionId } from './types';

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
 * 9: «مغرفة» is no longer another name for the spoon (the ladle is its own thing).
 * 10: other names (dialect words, misspellings) for 102 everyday things (content/added-aliases.json).
 */
export const CONTENT_REVISION = 10;

/** Other names added to built-in items, by revision: added to saved content by «apply the fixes». */
const ADDED_ALIASES: Record<string, string[]> = Object.assign({}, ...Object.entries(addedAliasesJson).filter(([k]) => /^\d+$/.test(k)).map(([, v]) => v));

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
  // A ladle is not a spoon; «مغرفة» is left free for its own item.
  spoon: ['مغرفة', 'مغرفه'],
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


const FOOTBALL_CONTENT = footballContent();
const ARTISTS_CONTENT = artistsContent();
const CITIES_CONTENT = citiesContent();
const CARS_CONTENT = carsContent();
const BRANDS_CONTENT = brandsContent();
type PlayerJson = { id: string; name: string; aliases: string[]; facts: PlayerFacts; hard?: boolean };
type ArtistJson = { id: string; name: string; aliases: string[]; facts: ArtistFacts; hard?: boolean };
type CityJson = { id: string; name: string; aliases: string[]; facts: CityFacts; hard?: boolean };
type CarJson = { id: string; name: string; aliases: string[]; facts: CarFacts; hard?: boolean };
type BrandJson = { id: string; name: string; aliases: string[]; facts: BrandFacts; hard?: boolean };

/** The built-in content shipped with the game: everyday things, and the football, artists, cities, cars and brands sections. */
export const DEFAULT_CONTENT: ContentPack = Object.freeze({
  version: 0,
  attributes: [...(attributesJson as Attribute[]), ...FOOTBALL_CONTENT.attributes, ...ARTISTS_CONTENT.attributes, ...CITIES_CONTENT.attributes, ...CARS_CONTENT.attributes, ...BRANDS_CONTENT.attributes],
  items: [...(itemsJson as Item[]), ...(playersJson as PlayerJson[]).map((p) => playerItem(p)), ...(artistsJson as ArtistJson[]).map((p) => artistItem(p)), ...(citiesJson as CityJson[]).map((p) => cityItem(p)), ...(carsJson as CarJson[]).map((p) => carItem(p)), ...(brandsJson as BrandJson[]).map((p) => brandItem(p))],
  questions: [...(questionsJson as Question[]), ...FOOTBALL_CONTENT.questions, ...ARTISTS_CONTENT.questions, ...CITIES_CONTENT.questions, ...CARS_CONTENT.questions, ...BRANDS_CONTENT.questions],
  avatars: DEFAULT_AVATARS,
  knownAvatars: DEFAULT_AVATARS,
  baseRevision: CONTENT_REVISION,
}) as ContentPack;


/**
 * Content saved from the admin panel before a facts section (football, artists…) existed has none of
 * it: it gets the built-in section as it is (nothing of the owner's is changed). Packs that have it
 * keep the owner's own edits.
 */
export function withBuiltInSections(pack: ContentPack): ContentPack {
  return FACT_SECTION_IDS.reduce((p, id) => withBuiltInSection(p, id), withNewAvatars(pack));
}

/** The characters every pack saved before `knownAvatars` existed had. */
const FIRST_AVATARS = ['box01', 'box02', 'box03', 'box04', 'box05', 'box06', 'box07', 'box08', 'box09', 'box10', 'box11', 'box12'];

/**
 * Characters added to the game after the pack was saved join it, in the game's order (men and
 * women in turn), with the owner's own emoji avatars after them. Ones the owner removed stay out.
 */
export function withNewAvatars(pack: ContentPack): ContentPack {
  const known = new Set(pack.knownAvatars ?? FIRST_AVATARS);
  const added = DEFAULT_AVATARS.filter((a) => !known.has(a) && !pack.avatars.includes(a));
  if (!added.length) return pack;
  const keep = new Set([...pack.avatars, ...added]);
  return {
    ...pack,
    avatars: [...DEFAULT_AVATARS.filter((a) => keep.has(a)), ...pack.avatars.filter((a) => !DEFAULT_AVATARS.includes(a))],
    knownAvatars: [...new Set([...known, ...DEFAULT_AVATARS])],
  };
}

function withBuiltInSection(pack: ContentPack, id: SectionId): ContentPack {
  const isFootball = (x: { section?: SectionId }) => x.section === id;
  const builtIn = <T extends { section?: SectionId }>(list: T[]) => list.filter(isFootball);
  // The section's properties and questions are generated from the code's tables (the owner does not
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
  // Every name in use, to add a built-in other name only where it points to one thing.
  const nameOwners = new Map<string, Set<string>>();
  for (const i of pack.items) {
    for (const n of [i.name, ...i.aliases]) {
      const k = `${sectionOf(i)}|${normalizeArabic(n)}`;
      nameOwners.set(k, (nameOwners.get(k) ?? new Set()).add(i.id));
    }
  }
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
    // New built-in other names (dialect words, common misspellings) join the owner's.
    const free = (n: string) => [...(nameOwners.get(`${sectionOf(item)}|${normalizeArabic(n)}`) ?? [])].every((id) => id === item.id);
    const have = new Set([item.name, ...item.aliases].map(normalizeArabic));
    const newNames = (ADDED_ALIASES[item.id] ?? []).filter((a) => def.aliases.includes(a) && !have.has(normalizeArabic(a)) && free(a));
    if (same(yes, item.yes) && same(sometimes, item.sometimes) && !newNames.length) return item;
    changed.push(item.name);
    return { ...item, aliases: [...item.aliases, ...newNames], yes, sometimes };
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


/** Load the built-in content into memory (servers at start-up, scripts, tests). */
export function useBuiltInContent() {
  setContent(DEFAULT_CONTENT);
}
