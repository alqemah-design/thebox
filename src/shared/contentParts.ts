// How the content is stored and served in parts, so it can grow section by section:
//   meta            the avatars, the built-in revision and the order of the sections
//   questions       the properties and questions of every section (each tagged with its section)
//   items:<section> the things of one section (general, football, …)
// Each part is one row in D1, or several rows ("chunks") once it passes CHUNK_BYTES: a chunk is
// cut between two records, never inside one, and its size is counted in UTF-8 bytes (an Arabic
// letter is two). A phone downloads one section at a time (sectionBundle).
import { sectionOf, type ContentPack } from './content';
import type { Attribute, Item, Question, SectionId } from './types';

export const META_PART = 'meta';
export const QUESTIONS_PART = 'questions';
export const itemsPart = (section: string) => `items:${section}`;
export const isItemsPart = (part: string) => part.startsWith('items:');

/** Largest chunk written to one row (D1 allows about 2 MB per row: room to spare). */
export const CHUNK_BYTES = 1_000_000;

const encoder = new TextEncoder();
export const byteLength = (s: string) => encoder.encode(s).length;

export interface PartRow {
  part: string;
  chunk: number;
  json: string;
  version: number;
}

/**
 * Cut one part into chunks of at most maxBytes (UTF-8). Each chunk is a JSON object holding a
 * slice of each list (in order) plus the fixed fields (first chunk only). Assembling concatenates
 * the lists again. A single record larger than maxBytes gets a chunk of its own.
 */
export function chunkPart(lists: Record<string, unknown[]>, fixed: Record<string, unknown> = {}, maxBytes = CHUNK_BYTES): string[] {
  const keys = Object.keys(lists);
  const chunks: string[] = [];
  let cur: Record<string, unknown[]> = {};
  let first = true;
  const fresh = () => {
    cur = Object.fromEntries(keys.map((k) => [k, []]));
  };
  const text = () => JSON.stringify({ ...(first ? fixed : {}), ...cur });
  fresh();
  let size = byteLength(text());
  let count = 0;
  const flush = () => {
    chunks.push(text());
    first = false;
    fresh();
    size = byteLength(text());
    count = 0;
  };
  for (const k of keys) {
    for (const rec of lists[k]) {
      const add = byteLength(JSON.stringify(rec)) + (cur[k].length ? 1 : 0); // the comma
      if (count > 0 && size + add > maxBytes) {
        flush();
        cur[k].push(rec);
        size += byteLength(JSON.stringify(rec));
      } else {
        cur[k].push(rec);
        size += add;
      }
      count++;
    }
  }
  if (count > 0 || chunks.length === 0) chunks.push(text());
  return chunks;
}

/** The sections a pack has, in the order its items come. */
export const packSections = (pack: Pick<ContentPack, 'items'>): string[] => [...new Set(pack.items.map((i) => sectionOf(i)))];

/** A pack as parts → chunks (JSON strings), ready to be written. */
export function packToParts(pack: ContentPack, maxBytes = CHUNK_BYTES): Map<string, string[]> {
  const sections = packSections(pack);
  const parts = new Map<string, string[]>();
  parts.set(META_PART, chunkPart({}, { avatars: pack.avatars ?? [], ...(pack.knownAvatars ? { knownAvatars: pack.knownAvatars } : {}), ...(pack.baseRevision !== undefined ? { baseRevision: pack.baseRevision } : {}), sections }, maxBytes));
  parts.set(QUESTIONS_PART, chunkPart({ attributes: pack.attributes, questions: pack.questions }, {}, maxBytes));
  for (const section of sections) {
    parts.set(itemsPart(section), chunkPart({ items: pack.items.filter((i) => sectionOf(i) === section) }, {}, maxBytes));
  }
  return parts;
}

interface MetaJson {
  avatars?: string[];
  knownAvatars?: string[];
  baseRevision?: number;
  sections?: string[];
}

/** Parse the chunks of one part (in chunk order) into one object, lists concatenated. */
function readPart(rows: PartRow[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of [...rows].sort((a, b) => a.chunk - b.chunk)) {
    for (const [k, v] of Object.entries(JSON.parse(r.json) as Record<string, unknown>)) {
      out[k] = Array.isArray(v) && Array.isArray(out[k]) ? [...(out[k] as unknown[]), ...v] : v;
    }
  }
  return out;
}

/** Same keys in the same order at every level, so two saves of the same content compare equal. */
const canonical = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(canonical) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canonical((x as Record<string, unknown>)[k])])) : x;

/** Whether two lists of chunks hold the same content (key order and chunk boundaries aside). */
export const samePart = (a: string[], b: string[]) =>
  a.join('\u0000') === b.join('\u0000') ||
  JSON.stringify(canonical(readPart(a.map((json, chunk) => ({ part: '', chunk, json, version: 0 }))))) ===
    JSON.stringify(canonical(readPart(b.map((json, chunk) => ({ part: '', chunk, json, version: 0 })))));

const groupRows = (rows: PartRow[]) => {
  const by = new Map<string, PartRow[]>();
  for (const r of rows) by.set(r.part, [...(by.get(r.part) ?? []), r]);
  return by;
};

/** The whole pack from its rows (version: the newest part's). */
export function partsToPack(rows: PartRow[]): ContentPack {
  const by = groupRows(rows);
  const meta = readPart(by.get(META_PART) ?? []) as MetaJson;
  const q = readPart(by.get(QUESTIONS_PART) ?? []) as { attributes?: Attribute[]; questions?: Question[] };
  // Items in the order the sections had when saved, then any other section.
  const itemParts = [...by.keys()].filter(isItemsPart).map((p) => p.slice('items:'.length));
  const order = [...(meta.sections ?? []).filter((s) => itemParts.includes(s)), ...itemParts.filter((s) => !(meta.sections ?? []).includes(s))];
  const items = order.flatMap((s) => (readPart(by.get(itemsPart(s)) ?? []) as { items?: Item[] }).items ?? []);
  return {
    version: rows.reduce((m, r) => Math.max(m, r.version), 0),
    attributes: q.attributes ?? [],
    items,
    questions: q.questions ?? [],
    avatars: meta.avatars ?? [],
    ...(meta.knownAvatars ? { knownAvatars: meta.knownAvatars } : {}),
    ...(meta.baseRevision !== undefined ? { baseRevision: meta.baseRevision } : {}),
  };
}

/** A part's version: its chunks are always written together. */
export function partVersions(rows: Pick<PartRow, 'part' | 'version'>[]): Map<string, number> {
  const v = new Map<string, number>();
  for (const r of rows) v.set(r.part, Math.max(v.get(r.part) ?? 0, r.version));
  return v;
}

/** What a phone needs for one section: meta + questions + that section's items. */
export function sectionVersion(versions: Map<string, number>, section: string): number {
  return Math.max(versions.get(META_PART) ?? 0, versions.get(QUESTIONS_PART) ?? 0, section === META_PART ? 0 : versions.get(itemsPart(section)) ?? 0);
}

/** One section as served to phones (/api/content/<section>). «meta» is the avatars alone. */
export interface SectionBundle {
  section: string;
  version: number;
  avatars: string[];
  attributes: Attribute[];
  items: Item[];
  questions: Question[];
}

/**
 * A thing as a phone needs it: to find it while hiding (name, other names), to show it (icon,
 * category) and to offer it (hard, archived). Its answers and facts stay on the server, which
 * answers every question; the admin panel reads the whole content separately.
 */
export const phoneItem = (i: Item): Item => ({
  id: i.id,
  name: i.name,
  aliases: i.aliases,
  icon: i.icon,
  category: i.category,
  yes: [],
  sometimes: [],
  ...(i.hard ? { hard: true } : {}),
  ...(i.disabled ? { disabled: true } : {}),
  ...(i.section ? { section: i.section } : {}),
});

/** A question as a phone needs it (suggestions to ask): matching typed questions is the server's job. */
export const phoneQuestion = (q: Question): Question => ({
  id: q.id,
  text: q.text,
  attr: q.attr,
  variants: [],
  ...(q.disabled ? { disabled: true } : {}),
  ...(q.section ? { section: q.section } : {}),
});

export function sectionBundle(pack: Pick<ContentPack, 'attributes' | 'items' | 'questions' | 'avatars'>, section: string, version: number): SectionBundle {
  const mine = (x: { section?: SectionId }) => section !== META_PART && sectionOf(x) === section;
  return {
    section,
    version,
    avatars: pack.avatars,
    attributes: pack.attributes.filter(mine),
    items: pack.items.filter(mine).map(phoneItem),
    questions: pack.questions.filter(mine).map(phoneQuestion),
  };
}

/** Section names a phone may ask for. */
export const isSectionName = (s: string) => /^[a-z][a-z0-9_-]{0,30}$/.test(s);
