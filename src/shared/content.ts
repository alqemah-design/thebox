// Game content: properties (attributes), questions and items, plus the players' avatars.
// The JSON files are the built-in defaults. The owner can replace the content from the admin
// panel; setContent() swaps it in place, so every module that imported these arrays and maps
// sees the new content without re-importing.
import attributesJson from '../../content/attributes.json';
import itemsJson from '../../content/items.json';
import questionsJson from '../../content/questions.json';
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
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** The built-in content shipped with the game. */
export const DEFAULT_CONTENT: ContentPack = Object.freeze({
  version: 0,
  attributes: attributesJson as Attribute[],
  items: itemsJson as Item[],
  questions: questionsJson as Question[],
  avatars: DEFAULT_AVATARS,
}) as ContentPack;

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
