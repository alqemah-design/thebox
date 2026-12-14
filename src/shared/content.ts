// Game content in memory: properties (attributes), questions and items, plus the players' avatars.
// It starts empty: the servers load the built-in content (builtinContent.ts) and the owner's saved
// parts; a phone loads only the section its room plays (/api/content/<section>). setContent() and
// setSectionContent() swap it in place, so every module that imported these arrays and maps sees
// the new content without re-importing. The built-in JSON is NOT imported here, so it stays out of
// the game's bundle.
import { AVATARS } from './sanitize';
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
  /**
   * The built-in characters the game had when the pack was saved. One added to the game later is
   * added to the pack when it loads; one the owner removed stays removed. Missing: the first 12.
   */
  knownAvatars?: string[];
}

/** Which section a property, item or question belongs to. */
export const sectionOf = (x: { section?: SectionId }): SectionId => x.section ?? 'general';

export const ATTRIBUTES: Attribute[] = [];
export const ITEMS: Item[] = [];
export const QUESTIONS: Question[] = [];

export const ITEMS_BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const QUESTIONS_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/**
 * How the facts sections (footballers, artists…) work out an item's answers. sections.ts registers
 * itself here when it loads, so this module does not import it: the landing page, which never needs
 * answers (phones get items without facts), then does not download every section's tables.
 */
type Derive = (item: Item, now?: Date) => { yes: string[]; sometimes: string[] } | null;
let derive: Derive = () => null;
export function setAnswerRules(fn: Derive) {
  derive = fn;
}
const derivedAnswers: Derive = (item, now) => derive(item, now);
const withDerivedAnswers = (items: Item[]) => items.map((i) => {
  const a = derive(i);
  return a ? { ...i, ...a } : i;
});

let version = 0;
/** Version of the content currently loaded (0 = built-in). */
export const contentVersion = () => version;

// Day (UTC) the facts sections' answers were last worked out with a running clock.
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
  for (const item of ITEMS) {
    const a = derivedAnswers(item, now);
    if (a) Object.assign(item, a);
  }
  answersDay = day;
}

/**
 * Replace the content in place (arrays and maps keep their identity).
 * keepMissing (servers): things and questions that are gone from the new pack stay, archived, so a
 * round already playing with them keeps working until it ends.
 */
export function setContent(pack: ContentPack, opts: { keepMissing?: boolean } = {}) {
  const c = clone(pack);
  if (opts.keepMissing) {
    const ids = new Set(c.items.map((i) => i.id));
    c.items.push(...ITEMS.filter((i) => !ids.has(i.id)).map((i) => ({ ...clone(i), disabled: true })));
    const qids = new Set(c.questions.map((q) => q.id));
    c.questions.push(...QUESTIONS.filter((q) => !qids.has(q.id)).map((q) => ({ ...clone(q), disabled: true })));
  }
  ATTRIBUTES.splice(0, ATTRIBUTES.length, ...c.attributes);
  // Footballers' answers are worked out again from their facts (the age changes every year).
  ITEMS.splice(0, ITEMS.length, ...withDerivedAnswers(c.items));
  QUESTIONS.splice(0, QUESTIONS.length, ...c.questions);
  ITEMS_BY_ID.clear();
  for (const i of ITEMS) ITEMS_BY_ID.set(i.id, i);
  QUESTIONS_BY_ID.clear();
  for (const q of QUESTIONS) QUESTIONS_BY_ID.set(q.id, q);
  if (c.avatars?.length) AVATARS.splice(0, AVATARS.length, ...c.avatars);
  version = c.version;
  sectionVersions.clear();
  answersDay = '';
  refreshDatedAnswers();
}

const sectionVersions = new Map<string, number>();
/** Version of a section a phone has loaded (undefined: not loaded yet). */
export const loadedSectionVersion = (section: string) => sectionVersions.get(section);

/**
 * A phone loads one section at a time (/api/content/<section>): its things, properties and
 * questions replace that section's, and the avatars are replaced; other sections stay as they are.
 */
export function setSectionContent(b: { section: string; version: number; avatars: string[]; attributes: Attribute[]; items: Item[]; questions: Question[] }) {
  const c = clone(b);
  const other = (x: { section?: SectionId }) => sectionOf(x) !== c.section;
  if (c.section !== 'meta') {
    ATTRIBUTES.splice(0, ATTRIBUTES.length, ...ATTRIBUTES.filter(other), ...c.attributes);
    ITEMS.splice(0, ITEMS.length, ...ITEMS.filter(other), ...withDerivedAnswers(c.items));
    QUESTIONS.splice(0, QUESTIONS.length, ...QUESTIONS.filter(other), ...c.questions);
    ITEMS_BY_ID.clear();
    for (const i of ITEMS) ITEMS_BY_ID.set(i.id, i);
    QUESTIONS_BY_ID.clear();
    for (const q of QUESTIONS) QUESTIONS_BY_ID.set(q.id, q);
    answersDay = '';
    refreshDatedAnswers();
  }
  if (c.avatars?.length) AVATARS.splice(0, AVATARS.length, ...c.avatars);
  sectionVersions.set(c.section, c.version);
  version = Math.max(version, c.version);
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

/**
 * The item with this id. A round can outlive its item (deleted from the panel and the server
 * restarted mid-round): then a stand-in answers «no» to everything, and the case is logged.
 */
export function itemOrUnknown(id: string | null | undefined): Item {
  const item = id ? ITEMS_BY_ID.get(id) : undefined;
  if (item) return item;
  console.warn(`[content] item not in memory: ${id} (answering with a stand-in)`);
  return { id: String(id ?? ''), name: '؟', aliases: [], icon: '❔', category: '', yes: [], sometimes: [], disabled: true };
}

export function answerFor(item: Item, attr: string): Answer {
  if (item.yes.includes(attr)) return 'yes';
  if (item.sometimes.includes(attr)) return 'sometimes';
  return 'no';
}
