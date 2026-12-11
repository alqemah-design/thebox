// The admin panel's «🤖 الاقتراحات» tab: what players typed that the content does not have (things
// and questions), sorted by Claude into new ones and other names / wordings of existing ones, and
// new things and questions Claude suggests on its own. Every suggestion waits for the owner's
// approval; approving one changes the content (applySuggestion).
//
// This file holds what is asked (prompts and JSON Schemas), the cleaning of the answers (nothing
// the AI says is trusted: unknown property and thing ids are dropped, texts are cleaned) and the
// change an approved suggestion makes. The everyday section only: football has its own tools.
import { normalizeArabic } from './arabicNormalize';
import { sectionOf, type ContentPack } from './content';
import { PlayerError, upsertPlayer } from './footballAdmin';
import type { PlayerFacts } from './football';
import type { Prompt } from './footballAi';
import { SectionItemError, upsertSectionItem } from './sectionAdmin';
import { cleanText } from './sanitize';
import type { Attribute, Item, Question, SectionId } from './types';

export type SuggestionKind = 'item' | 'question';
export type SuggestionAction = 'new' | 'merge' | 'edit';
export type SuggestionOrigin = 'players' | 'generated' | 'imported';
export type SuggestionStatus = 'pending' | 'approved' | 'rejected';

/** A new thing, with its answers (property ids it is «yes» / «sometimes» for). */
export interface NewItemData {
  name: string;
  aliases: string[];
  icon: string;
  category: string;
  yes: string[];
  sometimes: string[];
  /** Answers still to be filled in by the AI (the next step). */
  pending?: boolean;
  /** Times the AI left it out (it stops trying after 2). */
  tries?: number;
  /** What players typed for it. */
  typed?: string[];
  reason?: string;
  /** The content snapshot its answers were written against (questions added after it are unknown to it). */
  ref?: number;
  /**
   * A footballer, an artist…: the section and the facts its answers are worked out from (imported
   * from a file). Its yes / sometimes are shown for review; the approved item is built from the facts.
   */
  section?: SectionId;
  facts?: object;
}
/** A new question, with the property it asks about and which things are «yes» / «sometimes». */
export interface NewQuestionData {
  text: string;
  label: string;
  variants: string[];
  yes: string[];
  sometimes: string[];
  pending?: boolean;
  tries?: number;
  typed?: string[];
  reason?: string;
  /** The content snapshot its answers were written against (things added after it are unknown to it). */
  ref?: number;
}
/** Another name for an existing thing, or another wording of an existing question. */
export interface MergeData {
  targetId: string;
  /** The name or wording to add. */
  text: string;
  typed?: string[];
  reason?: string;
}

/** Corrected answers for an existing thing (from an imported file), and other names to add. */
export interface EditData {
  targetId: string;
  /** The thing's name when the file was imported (shown in the list). */
  name: string;
  yes: string[];
  sometimes: string[];
  aliases?: string[];
  reason?: string;
  /** The content snapshot it was written against: answers to questions added after it are kept. */
  ref?: number;
}

export type SuggestionData = NewItemData | NewQuestionData | MergeData | EditData;

export interface Suggestion {
  id: number;
  kind: SuggestionKind;
  action: SuggestionAction;
  origin: SuggestionOrigin;
  key: string;
  data: SuggestionData;
  count: number;
  status: SuggestionStatus;
  createdAt: number;
}

/** A typed text waiting for review, with how many times players typed it. */
export interface Term {
  kind: SuggestionKind;
  norm: string;
  typed: string;
  count: number;
}

/** What the next step should do (one AI call each). */
export const SORT_BATCH = { item: 60, question: 40 };
export const FILL_BATCH = { item: 6, question: 1 };
export const GENERATE_COUNT = { item: 12, question: 6 };

export const NAME_MAX = 40;
export const TEXT_MAX = 120;

/* ---------------- What the AI sees of the content ---------------- */

export const generalItems = (pack: ContentPack) => pack.items.filter((i) => sectionOf(i) === 'general' && !i.disabled);
export const generalQuestions = (pack: ContentPack) => pack.questions.filter((q) => sectionOf(q) === 'general' && !q.disabled);
export const generalAttributes = (pack: ContentPack): Attribute[] => pack.attributes.filter((a) => sectionOf(a) === 'general');
export const categoriesOf = (pack: ContentPack) => [...new Set(generalItems(pack).map((i) => i.category))];

const itemLines = (pack: ContentPack) => generalItems(pack).map((i) => `${i.id} | ${i.name}${i.aliases.length ? ` (${i.aliases.slice(0, 4).join('، ')})` : ''}`).join('\n');
const questionLines = (pack: ContentPack) => generalQuestions(pack).map((q) => `${q.id} | ${q.text}`).join('\n');
/** Each property as the question that asks it (clearer to judge than the short label). */
const attributeLines = (pack: ContentPack) => {
  const byAttr = new Map(generalQuestions(pack).map((q) => [q.attr, q.text]));
  return generalAttributes(pack).map((a) => `${a.id} | ${byAttr.get(a.id) ?? a.label}`).join('\n');
};

const GAME = `"الصندوق" (The Box) is an Arabic party game for families and friends, played on phones, mostly in Saudi Arabia and the Gulf.
Each player hides a common, everyday THING in their box (a spoon, a cat, a car, a mango…). The others ask yes/no questions
("هل هو معدن؟", "هل يؤكل؟") and every box answers yes / no / sometimes from the game's content. A thing must be concrete,
widely known by children and adults in the Gulf, and not a person, brand, place name or anything offensive.`;

/* ---------------- Step 1: sort what players typed ---------------- */

export const SORT_TOOL = 'save_sorting';

export function sortSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['groups'],
    properties: {
      groups: {
        type: 'array',
        description: 'Every typed text in exactly one group. Texts that mean the same thing (spellings, dialect, typos) go in the same group.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['texts', 'decision', 'target_id', 'clean', 'reason'],
          properties: {
            texts: { type: 'array', items: { type: 'integer' }, description: 'Numbers of the typed texts in this group' },
            decision: { type: 'string', enum: ['new', 'merge', 'reject'] },
            target_id: { type: 'string', description: 'merge: id of the existing entry it is another name/wording of; otherwise ""' },
            clean: { type: 'string', description: 'new: the clean standard Arabic name/question; merge: the clean form to add as another name/wording; reject: ""' },
            reason: { type: 'string', description: 'A few words in Arabic: why (shown to the owner)' },
          },
        },
      },
    },
  };
}

export function sortPrompt(kind: SuggestionKind, terms: Term[], pack: ContentPack): Prompt {
  const list = terms.map((t, n) => `${n + 1}. ${t.typed}  (×${t.count})`).join('\n');
  if (kind === 'item') {
    return {
      system: `${GAME}\nYou review THINGS that players typed while playing and that the game did not recognise. Answer only by calling ${SORT_TOOL}.`,
      user: `Existing things (id | name (other names)):\n${itemLines(pack)}\n\nTyped by players (number. text (times typed)):\n${list}\n\nFor each typed text decide:
- "merge": it is the same thing as an existing one (another name, a dialect word, a spelling or typo). target_id = that thing's id, clean = the correct spelling to add as another name.
- "new": a real, common, concrete thing the list does not have and that suits the game. clean = its standard Arabic name (short, like the existing names).
- "reject": not a thing (a sentence, a question, random letters), a person's name or anything personal, a brand, a place, offensive, too vague, or too rare.
Group texts that mean the same new thing together.`,
    };
  }
  return {
    system: `${GAME}\nYou review QUESTIONS that players typed while playing and that the game did not understand. Answer only by calling ${SORT_TOOL}.`,
    user: `Existing questions (id | question):\n${questionLines(pack)}\n\nTyped by players (number. text (times typed)):\n${list}\n\nFor each typed text decide:
- "merge": it asks the same thing as an existing question in other words. target_id = that question's id, clean = the typed wording, corrected, to add as another wording.
- "new": a sensible yes/no question about THINGS that no existing question asks, and that can be answered for every everyday thing. clean = the question in standard Arabic, like the existing ones ("هل …؟").
- "reject": not a yes/no question about the hidden thing, about a person, offensive, or too vague to answer for every thing.
Group texts that ask the same new question together.`,
  };
}

interface SortGroup { texts: number[]; decision: 'new' | 'merge' | 'reject'; target_id: string; clean: string; reason: string }

/** A sorted group, cleaned: the typed texts it covers and what to do with them. */
export interface SortedGroup {
  terms: Term[];
  decision: 'new' | 'merge' | 'reject';
  targetId: string;
  clean: string;
  reason: string;
}

/** Check the AI's sorting against the batch and the content: unknown targets and numbers are dropped. */
export function readSorting(raw: unknown, kind: SuggestionKind, terms: Term[], pack: ContentPack): SortedGroup[] {
  const groups = ((raw as { groups?: SortGroup[] })?.groups ?? []).filter((g) => g && Array.isArray(g.texts));
  const ids = new Set(kind === 'item' ? generalItems(pack).map((i) => i.id) : generalQuestions(pack).map((q) => q.id));
  const seen = new Set<number>();
  const out: SortedGroup[] = [];
  for (const g of groups) {
    const mine = g.texts.filter((n) => Number.isInteger(n) && n >= 1 && n <= terms.length && !seen.has(n));
    mine.forEach((n) => seen.add(n));
    if (!mine.length) continue;
    const clean = cleanText(g.clean, kind === 'item' ? NAME_MAX : TEXT_MAX);
    let decision: SortedGroup['decision'] = g.decision === 'new' || g.decision === 'merge' ? g.decision : 'reject';
    if (decision === 'merge' && !ids.has(String(g.target_id))) decision = clean ? 'new' : 'reject';
    if (decision !== 'reject' && !clean) decision = 'reject';
    out.push({ terms: mine.map((n) => terms[n - 1]), decision, targetId: decision === 'merge' ? String(g.target_id) : '', clean, reason: cleanText(g.reason, 120) });
  }
  // Texts the AI left out are reviewed again next time (not marked as done).
  return out;
}

/* ---------------- Step 2: answers for a new thing / a new question ---------------- */

export const ITEMS_TOOL = 'save_things';
export const QUESTION_TOOL = 'save_question';

export function itemsSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['things'],
    properties: {
      things: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['number', 'name', 'aliases', 'icon', 'category', 'yes', 'sometimes'],
          properties: {
            number: { type: 'integer', description: 'The number of the thing in the list' },
            name: { type: 'string', description: 'Standard Arabic name' },
            aliases: { type: 'array', items: { type: 'string' }, description: 'Up to 6 other names, dialect words (Gulf) and common misspellings players type' },
            icon: { type: 'string', description: 'One emoji that shows it' },
            category: { type: 'string', description: 'One of the existing categories' },
            yes: { type: 'array', items: { type: 'string' }, description: 'Property ids whose question is clearly YES for this thing' },
            sometimes: { type: 'array', items: { type: 'string' }, description: 'Property ids whose answer depends on the kind / case (sometimes)' },
          },
        },
      },
    },
  };
}

export function itemsPrompt(names: string[], pack: ContentPack): Prompt {
  return {
    system: `${GAME}\nYou fill in the game's answers for new things, carefully and consistently with the existing content. Answer only by calling ${ITEMS_TOOL}.`,
    user: `Categories: ${categoriesOf(pack).join('، ')}\n\nProperties (id | the question that asks it):\n${attributeLines(pack)}\n\nNew things:\n${names.map((n, i) => `${i + 1}. ${n}`).join('\n')}\n\nFor each new thing give: its name, other names, an emoji, a category from the list, and the ids of the properties that are YES and SOMETIMES for it (every other property is NO). Think of the thing as most people know it. Use only ids from the list.`,
  };
}

export function questionSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['text', 'label', 'variants', 'yes', 'sometimes'],
    properties: {
      text: { type: 'string', description: 'The question in standard Arabic, "هل …؟"' },
      label: { type: 'string', description: 'A short Arabic label of the property (2-3 words, at most 30 letters), shown on answer chips' },
      variants: { type: 'array', items: { type: 'string' }, description: 'Up to 10 other ways players may type it (Gulf dialect too)' },
      yes: { type: 'array', items: { type: 'string' }, description: 'Ids of the things for which the answer is YES' },
      sometimes: { type: 'array', items: { type: 'string' }, description: 'Ids of the things for which the answer is SOMETIMES' },
    },
  };
}

export function questionPrompt(text: string, pack: ContentPack): Prompt {
  return {
    system: `${GAME}\nYou add a new question to the game: you answer it for every thing, carefully. Answer only by calling ${QUESTION_TOOL}.`,
    user: `New question: ${text}\n\nThings (id | name):\n${generalItems(pack).map((i) => `${i.id} | ${i.name}`).join('\n')}\n\nGive the question in clean standard Arabic, a short label, other wordings players may type, and the ids of the things for which the answer is YES and SOMETIMES (every other thing is NO). Use only ids from the list.`,
  };
}

const ids = (raw: unknown, allowed: Set<string>) => [...new Set((Array.isArray(raw) ? raw : []).map(String).filter((x) => allowed.has(x)))];
const texts = (raw: unknown, max: number, each: number) => [...new Set((Array.isArray(raw) ? raw : []).map((x) => cleanText(x, each)).filter(Boolean))].slice(0, max);
const ICON = /^\p{Extended_Pictographic}/u;

/** The AI's answers for a batch of new things, cleaned (index → data). A thing it left out stays pending. */
export function readItems(raw: unknown, wanted: NewItemData[], pack: ContentPack): Map<number, NewItemData> {
  const attrs = new Set(generalAttributes(pack).map((a) => a.id));
  const cats = categoriesOf(pack);
  const out = new Map<number, NewItemData>();
  for (const t of ((raw as { things?: Record<string, unknown>[] })?.things ?? [])) {
    const n = Number(t?.number) - 1;
    if (!Number.isInteger(n) || !wanted[n] || out.has(n)) continue;
    const yes = ids(t.yes, attrs);
    const sometimes = ids(t.sometimes, attrs).filter((a) => !yes.includes(a));
    const icon = cleanText(t.icon, 8);
    const category = cleanText(t.category, 30);
    out.set(n, {
      ...wanted[n],
      name: cleanText(t.name, NAME_MAX) || wanted[n].name,
      aliases: texts(t.aliases, 6, NAME_MAX).filter((a) => normalizeArabic(a) !== normalizeArabic(wanted[n].name)),
      icon: ICON.test(icon) ? icon : '📦',
      category: cats.includes(category) ? category : 'متفرقات',
      yes,
      sometimes,
      pending: false,
    });
  }
  return out;
}

/** The AI's answers for a new question, cleaned. */
export function readQuestion(raw: unknown, wanted: NewQuestionData, pack: ContentPack): NewQuestionData | null {
  const r = raw as Record<string, unknown> | null;
  if (!r) return null;
  const items = new Set(generalItems(pack).map((i) => i.id));
  const yes = ids(r.yes, items);
  const text = cleanText(r.text, TEXT_MAX) || wanted.text;
  return {
    ...wanted,
    text,
    label: cleanText(r.label, 30) || text.replace(/^هل\s+/, '').replace(/[؟?]$/, '').slice(0, 30),
    variants: texts(r.variants, 10, 80).filter((v) => normalizeArabic(v) !== normalizeArabic(text)),
    yes,
    sometimes: ids(r.sometimes, items).filter((i) => !yes.includes(i)),
    pending: false,
  };
}

/* ---------------- Generating: new things and questions the content lacks ---------------- */

export const GENERATE_TOOL = 'save_ideas';

export function generateSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['things', 'questions'],
    properties: {
      things: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'reason'],
          properties: { name: { type: 'string' }, reason: { type: 'string', description: 'A few words in Arabic: why it fits' } },
        },
      },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'reason'],
          properties: { text: { type: 'string' }, reason: { type: 'string', description: 'A few words in Arabic: what it helps tell apart' } },
        },
      },
    },
  };
}

export function generatePrompt(pack: ContentPack, avoid: string[], count = GENERATE_COUNT): Prompt {
  const byCat = new Map<string, number>();
  for (const i of generalItems(pack)) byCat.set(i.category, (byCat.get(i.category) ?? 0) + 1);
  return {
    system: `${GAME}\nYou look at the game's content, see what is missing, and suggest additions. Answer only by calling ${GENERATE_TOOL}.`,
    user: `Things per category: ${[...byCat].map(([c, n]) => `${c}: ${n}`).join('، ')}\n\nExisting things:\n${generalItems(pack).map((i) => i.name).join('، ')}\n\nExisting questions:\n${generalQuestions(pack).map((q) => q.text).join('\n')}\n\nAlready suggested (do not repeat):\n${avoid.join('، ') || '—'}\n\nSuggest:
- ${count.item} new everyday things the game lacks, common in Gulf homes and life, spread over the thinner categories (standard Arabic names).
- ${count.question} new yes/no questions that no existing question asks and that help tell existing things apart (answerable for every thing).`,
  };
}

/** The AI's ideas, cleaned: names and questions not already in the content (or in avoid). */
export function readIdeas(raw: unknown, pack: ContentPack, avoid: string[]): { items: { name: string; reason: string }[]; questions: { text: string; reason: string }[] } {
  const r = (raw ?? {}) as { things?: { name?: unknown; reason?: unknown }[]; questions?: { text?: unknown; reason?: unknown }[] };
  const known = new Set([...generalItems(pack).flatMap((i) => [i.name, ...i.aliases]), ...avoid].map(normalizeArabic));
  const knownQ = new Set([...generalQuestions(pack).flatMap((q) => [q.text, ...q.variants]), ...avoid].map(normalizeArabic));
  const items: { name: string; reason: string }[] = [];
  for (const t of r.things ?? []) {
    const name = cleanText(t?.name, NAME_MAX);
    if (name && !known.has(normalizeArabic(name))) {
      known.add(normalizeArabic(name));
      items.push({ name, reason: cleanText(t?.reason, 120) });
    }
  }
  const questions: { text: string; reason: string }[] = [];
  for (const q of r.questions ?? []) {
    const text = cleanText(q?.text, TEXT_MAX);
    if (text && !knownQ.has(normalizeArabic(text))) {
      knownQ.add(normalizeArabic(text));
      questions.push({ text, reason: cleanText(q?.reason, 120) });
    }
  }
  return { items, questions };
}

/* ---------------- Keys: one suggestion per new thing / question / added name ---------------- */

export function suggestionKey(kind: SuggestionKind, action: SuggestionAction, data: SuggestionData): string {
  if (action === 'merge') return `${(data as MergeData).targetId}:${normalizeArabic((data as MergeData).text)}`;
  if (action === 'edit') {
    // The same corrections again are one suggestion; different ones are another.
    const d = data as EditData;
    return `${d.targetId}:${[...d.yes].sort().join(',')}|${[...d.sometimes].sort().join(',')}|${(d.aliases ?? []).map(normalizeArabic).sort().join(',')}`;
  }
  if (kind === 'item' && (data as NewItemData).section) return `${(data as NewItemData).section}:${normalizeArabic((data as NewItemData).name)}`;
  return normalizeArabic(kind === 'item' ? (data as NewItemData).name : (data as NewQuestionData).text);
}

/* ---------------- Approving: the change to the content ---------------- */

export class ApplyError extends Error {}

const slug = (n: number) => n.toString(36);
/** An id not used yet (new things: ai_…, new questions: q_ai_…, their property: ai_…). */
function freshId(prefix: string, used: Set<string>, seed: number) {
  let n = seed;
  while (used.has(`${prefix}${slug(n)}`)) n++;
  return `${prefix}${slug(n)}`;
}

/* ---------------- Snapshots: what a suggestion's answers knew ---------------- */

/** The everyday properties and things that existed when a suggestion's answers were written. */
export interface Snapshot { attrs: string[]; items: string[] }
export type Answer = 'yes' | 'sometimes' | 'no';

export const snapshotOf = (pack: ContentPack): Snapshot => ({ attrs: generalAttributes(pack).map((a) => a.id), items: generalItems(pack).map((i) => i.id) });

/**
 * What a new thing / question could not answer, because it was written before: the properties
 * (questions) added since, for a thing; the things added since, for a question. The owner answers
 * them before approving, so none is a silent «لا».
 */
export function missingAnswers(pack: ContentPack, s: Pick<Suggestion, 'kind' | 'action'> & { data?: SuggestionData }, known: Snapshot | null | undefined): string[] {
  if (!known || s.action !== 'new') return [];
  // Footballers, artists…: their answers are worked out from their facts, for every question.
  if ((s.data as NewItemData | undefined)?.section) return [];
  if (s.kind === 'item') {
    const had = new Set(known.attrs);
    return generalAttributes(pack).map((a) => a.id).filter((id) => !had.has(id));
  }
  const had = new Set(known.items);
  return generalItems(pack).map((i) => i.id).filter((id) => !had.has(id));
}

export interface ApplyOptions {
  /** The snapshot the suggestion was written against (missing answers, kept answers). */
  known?: Snapshot | null;
  /** The owner's answers to what the suggestion could not know (property or thing id → answer). */
  answers?: Record<string, Answer>;
}

/**
 * The content with one approved suggestion applied. Checks it still makes sense against the content
 * as it is now (the target may have been deleted, the name added meanwhile).
 */
export function applySuggestion(pack: ContentPack, s: Pick<Suggestion, 'kind' | 'action' | 'data'>, seed = Date.now(), opts: ApplyOptions = {}): ContentPack {
  // Copy on write: the lists are new, and a thing or question is copied only when it changes, so the
  // rest stay the very same objects (the save then only tidies and compares what changed).
  const next: ContentPack = { ...pack, attributes: [...pack.attributes], items: [...pack.items], questions: [...pack.questions] };
  const own = <T extends object>(list: T[], x: T): T => {
    const copy = { ...x };
    list[list.indexOf(x)] = copy;
    return copy;
  };
  const missing = missingAnswers(pack, s, opts.known);
  const unanswered = missing.filter((id) => !['yes', 'sometimes', 'no'].includes(opts.answers?.[id] ?? ''));
  if (unanswered.length) throw new ApplyError(`أجب أولاً عن ${unanswered.length} ${s.kind === 'item' ? 'سؤالاً أُضيف' : 'شيئاً أُضيف'} بعد كتابة هذا الاقتراح`);
  const answer = (id: string) => opts.answers?.[id];
  if (s.action === 'merge') {
    const d = s.data as MergeData;
    const text = cleanText(d.text, s.kind === 'item' ? NAME_MAX : 80);
    if (!text) throw new ApplyError('النص فارغ');
    if (s.kind === 'item') {
      const item = next.items.find((i) => i.id === d.targetId);
      if (!item) throw new ApplyError('الشيء لم يعد موجوداً');
      const other = next.items.find((i) => i !== item && sectionOf(i) === sectionOf(item) && [i.name, ...i.aliases].some((n) => normalizeArabic(n) === normalizeArabic(text)));
      if (other) throw new ApplyError(`«${text}» اسم لشيء آخر: ${other.name}`);
      if (![item.name, ...item.aliases].some((n) => normalizeArabic(n) === normalizeArabic(text))) own(next.items, item).aliases = [...item.aliases, text].slice(0, 20);
    } else {
      const q = next.questions.find((x) => x.id === d.targetId);
      if (!q) throw new ApplyError('السؤال لم يعد موجوداً');
      if (![q.text, ...q.variants].some((n) => normalizeArabic(n) === normalizeArabic(text))) own(next.questions, q).variants = [...q.variants, text].slice(0, 60);
    }
    return next;
  }
  if (s.action === 'edit') {
    const d = s.data as EditData;
    const found = next.items.find((i) => i.id === d.targetId && sectionOf(i) === 'general');
    if (!found) throw new ApplyError('الشيء لم يعد موجوداً');
    const item = own(next.items, found);
    const attrs = new Set(generalAttributes(next).map((a) => a.id));
    // Questions added after the correction was written: it could not answer them, so their answers stay.
    const had = opts.known ? new Set(opts.known.attrs) : null;
    const newer = (a: string) => had !== null && !had.has(a);
    const yes = [...new Set([...d.yes.filter((a) => !newer(a)), ...item.yes.filter(newer)])].filter((a) => attrs.has(a));
    const sometimes = [...new Set([...d.sometimes.filter((a) => !newer(a)), ...item.sometimes.filter(newer)])].filter((a) => attrs.has(a) && !yes.includes(a));
    item.yes = yes;
    item.sometimes = sometimes;
    for (const alias of d.aliases ?? []) {
      const text = cleanText(alias, NAME_MAX);
      if (!text) continue;
      const taken = next.items.some((i) => sectionOf(i) === 'general' && [i.name, ...i.aliases].some((n) => normalizeArabic(n) === normalizeArabic(text)));
      if (!taken) item.aliases = [...item.aliases, text].slice(0, 20);
    }
    return next;
  }
  if (s.kind === 'item' && (s.data as NewItemData).section) return applySectionItem(next, s.data as NewItemData);
  if (s.kind === 'item') {
    const d = s.data as NewItemData;
    if (d.pending) throw new ApplyError('إجابات هذا الشيء لم تكتمل بعد');
    const name = cleanText(d.name, NAME_MAX);
    if (!name) throw new ApplyError('الاسم فارغ');
    const general = next.items.filter((i) => sectionOf(i) === 'general');
    const same = general.find((i) => [i.name, ...i.aliases].some((n) => normalizeArabic(n) === normalizeArabic(name)));
    if (same) throw new ApplyError(`«${name}» موجود: ${same.name}`);
    const attrs = new Set(generalAttributes(next).map((a) => a.id));
    const yes = [...d.yes, ...missing.filter((a) => answer(a) === 'yes')].filter((a) => attrs.has(a));
    const sometimesAll = [...d.sometimes, ...missing.filter((a) => answer(a) === 'sometimes')];
    const item: Item = {
      id: freshId('ai_', new Set(next.items.map((i) => i.id)), seed),
      name,
      aliases: d.aliases.map((a) => cleanText(a, NAME_MAX)).filter(Boolean).slice(0, 20),
      icon: d.icon || '📦',
      category: d.category || 'متفرقات',
      yes,
      sometimes: sometimesAll.filter((a) => attrs.has(a) && !yes.includes(a)),
    };
    // After the other general things (before the football ones), like a thing added from the panel.
    const at = next.items.findIndex((i) => sectionOf(i) !== 'general');
    next.items.splice(at < 0 ? next.items.length : at, 0, item);
    return next;
  }
  const d = s.data as NewQuestionData;
  if (d.pending) throw new ApplyError('إجابات هذا السؤال لم تكتمل بعد');
  const text = cleanText(d.text, TEXT_MAX);
  if (!text) throw new ApplyError('السؤال فارغ');
  const same = generalQuestions(next).find((q) => [q.text, ...q.variants].some((n) => normalizeArabic(n) === normalizeArabic(text)));
  if (same) throw new ApplyError(`السؤال موجود: ${same.text}`);
  const attrId = freshId('ai_', new Set([...next.attributes.map((a) => a.id), ...next.items.map((i) => i.id)]), seed);
  const attr: Attribute = { id: attrId, label: cleanText(d.label, 30) || text.slice(0, 30) };
  const question: Question = {
    id: freshId('q_ai_', new Set(next.questions.map((q) => q.id)), seed),
    text,
    attr: attrId,
    variants: d.variants.map((v) => cleanText(v, 80)).filter(Boolean).slice(0, 60),
  };
  const yes = new Set([...d.yes, ...missing.filter((i) => answer(i) === 'yes')]);
  const sometimes = new Set([...d.sometimes, ...missing.filter((i) => answer(i) === 'sometimes')].filter((i) => !yes.has(i)));
  for (const item of [...next.items]) {
    if (sectionOf(item) !== 'general') continue;
    if (yes.has(item.id)) own(next.items, item).yes = [...item.yes, attrId];
    else if (sometimes.has(item.id)) own(next.items, item).sometimes = [...item.sometimes, attrId];
  }
  const atA = next.attributes.findIndex((a) => sectionOf(a) !== 'general');
  next.attributes.splice(atA < 0 ? next.attributes.length : atA, 0, attr);
  const atQ = next.questions.findIndex((q) => sectionOf(q) !== 'general');
  next.questions.splice(atQ < 0 ? next.questions.length : atQ, 0, question);
  return next;
}

/**
 * An imported footballer / artist, added like one added from its tab (the name must be free in its
 * section). Its facts came from an AI, so they are not marked as checked: the football tab lists the
 * player under «يحتاج تحقق».
 */
function applySectionItem(pack: ContentPack, d: NewItemData): ContentPack {
  const input = { name: d.name, aliases: d.aliases, facts: (d.facts ?? {}) as Record<string, unknown> };
  try {
    const { pack: next, item } = d.section === 'football'
      ? upsertPlayer(pack, { ...input, facts: input.facts as unknown as PlayerFacts })
      : upsertSectionItem(pack, d.section!, input);
    const facts = { ...(item.facts as unknown as Record<string, unknown>) };
    delete facts.checked;
    return { ...next, items: next.items.map((i) => (i.id === item.id ? { ...i, facts: facts as unknown as Item['facts'] } : i)) };
  } catch (err) {
    if (err instanceof PlayerError || err instanceof SectionItemError) throw new ApplyError(err.message);
    throw err;
  }
}
