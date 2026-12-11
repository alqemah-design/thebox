import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import {
  META_PART, QUESTIONS_PART, byteLength, chunkPart, itemsPart, packToParts, partVersions, partsToPack, sectionBundle, sectionVersion, type PartRow,
} from '../src/shared/contentParts';

const rowsOf = (parts: Map<string, string[]>, version = 1): PartRow[] =>
  [...parts].flatMap(([part, chunks]) => chunks.map((json, chunk) => ({ part, chunk, json, version })));

describe('content in parts', () => {
  it('splits a pack into meta, questions and one part per section, and back without losing anything', () => {
    const parts = packToParts({ ...DEFAULT_CONTENT, version: 4 });
    expect([...parts.keys()]).toEqual([META_PART, QUESTIONS_PART, itemsPart('general'), itemsPart('football'), itemsPart('artists'), itemsPart('cities'), itemsPart('cars'), itemsPart('brands')]);
    const back = partsToPack(rowsOf(parts, 4));
    expect(back).toEqual({ ...DEFAULT_CONTENT, version: 4 });
  });

  it('cuts big parts by UTF-8 bytes, between records, never inside one', () => {
    // Arabic letters are 2 bytes: a limit counted in characters would let chunks grow to twice the size.
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `x${i}`, name: 'ملعقة خشبية كبيرة جداً', n: i }));
    const max = 600;
    const chunks = chunkPart({ items }, {}, max);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) {
      expect(byteLength(c)).toBeLessThanOrEqual(max);
      expect(c.length).toBeLessThan(byteLength(c)); // more bytes than characters
      expect(() => JSON.parse(c)).not.toThrow();
    }
    expect(chunks.flatMap((c) => JSON.parse(c).items)).toEqual(items);
  });

  it('gives a record bigger than the limit a chunk of its own', () => {
    const items = [{ id: 'a' }, { id: 'b', name: 'ب'.repeat(500) }, { id: 'c' }];
    const chunks = chunkPart({ items }, {}, 200);
    expect(chunks.map((c) => JSON.parse(c).items.map((i: { id: string }) => i.id))).toEqual([['a'], ['b'], ['c']]);
  });

  it('a chunked section assembles in order', () => {
    const parts = packToParts(DEFAULT_CONTENT, 20_000);
    expect(parts.get(itemsPart('general'))!.length).toBeGreaterThan(5);
    expect(parts.get(QUESTIONS_PART)!.length).toBeGreaterThan(1);
    for (const chunks of parts.values()) for (const c of chunks) expect(byteLength(c)).toBeLessThanOrEqual(20_000);
    expect(partsToPack(rowsOf(parts, 0))).toEqual(DEFAULT_CONTENT);
  });

  it('a section\'s version is its own items, the questions and meta', () => {
    const v = partVersions([
      { part: META_PART, version: 3 }, { part: QUESTIONS_PART, version: 5 },
      { part: itemsPart('general'), version: 9 }, { part: itemsPart('football'), version: 4 },
    ]);
    expect(sectionVersion(v, 'general')).toBe(9);
    expect(sectionVersion(v, 'football')).toBe(5);
    expect(sectionVersion(v, 'meta')).toBe(5);
    expect(sectionVersion(new Map(), 'general')).toBe(0);
  });

  it('a phone gets only its section (and the avatars)', () => {
    const b = sectionBundle(DEFAULT_CONTENT, 'football', 7);
    expect(b.items.length).toBeGreaterThan(100);
    expect(b.items.every((i) => i.section === 'football')).toBe(true);
    expect(b.questions.every((q) => q.section === 'football')).toBe(true);
    expect(b.avatars).toEqual(DEFAULT_CONTENT.avatars);
    const g = sectionBundle(DEFAULT_CONTENT, 'general', 7);
    expect(g.items.some((i) => i.section)).toBe(false);
    expect(byteLength(JSON.stringify(g))).toBeLessThan(byteLength(JSON.stringify(DEFAULT_CONTENT)));
    // No answers, facts or question wordings: the server answers and matches questions.
    expect(g.items.every((i) => i.yes.length === 0 && i.sometimes.length === 0 && !i.facts)).toBe(true);
    expect(b.items.every((i) => !i.facts && i.icon)).toBe(true);
    expect(g.questions.every((q) => q.variants.length === 0 && q.text && q.attr)).toBe(true);
    const spoon = DEFAULT_CONTENT.items.find((i) => i.id === 'spoon')!;
    expect(g.items.find((i) => i.id === 'spoon')).toMatchObject({ name: spoon.name, aliases: spoon.aliases, icon: spoon.icon, category: spoon.category });
    expect(byteLength(JSON.stringify(g.items))).toBeLessThan(byteLength(JSON.stringify(DEFAULT_CONTENT.items.filter((i) => !i.section))) / 2);
    const meta = sectionBundle(DEFAULT_CONTENT, 'meta', 7);
    expect(meta.items).toEqual([]);
    expect(meta.questions).toEqual([]);
  });
});
