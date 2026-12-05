// The content tables in D1, tested on real SQLite: moving from the old single-row table, a rollback
// that saved into the old table, chunked sections that grow and shrink, saving only what changed,
// and each instance's copy (per-section versions, things kept for rounds in progress).
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTENT, useBuiltInContent } from '../src/shared/builtinContent';
import { ITEMS_BY_ID, itemOrUnknown, type ContentPack } from '../src/shared/content';
import { byteLength, itemsPart } from '../src/shared/contentParts';
import { D1Content, ensureContent, invalidateContent, knownSection, sectionBundleJson, sectionContentVersion } from '../src/worker/contentStore';
import { withMigrations } from './helpers/sqliteD1';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const fresh = () => withMigrations('0001_init.sql', '0002_content.sql', '0008_content_parts.sql');

/** What an owner had saved with the old version: an added thing, an archived one, a footballer edited. */
function ownersPack(version: number): ContentPack {
  const p = clone(DEFAULT_CONTENT) as ContentPack;
  p.version = version;
  p.items.push({ id: 'own_dallah2', name: 'دلة نحاس', aliases: ['دلة قديمة'], icon: '☕', category: 'مطبخ', yes: ['metal'], sometimes: [] });
  p.items.find((i) => i.id === 'spoon')!.disabled = true;
  const messi = p.items.find((i) => i.id === 'fb_messi')!;
  messi.aliases = [...messi.aliases, 'البرغوث'];
  messi.facts = { ...messi.facts!, checked: '2026-11' };
  p.questions[0].variants = [...p.questions[0].variants, 'صياغة المالك'];
  return p;
}

const saveOld = (db: ReturnType<typeof fresh>, pack: ContentPack, updatedAt: number) =>
  db.raw.prepare('INSERT INTO content (id, json, version, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, version = excluded.version, updated_at = excluded.updated_at')
    .run(JSON.stringify(pack), pack.version, updatedAt);

const partRows = (db: ReturnType<typeof fresh>, part: string) =>
  db.raw.prepare('SELECT chunk, version FROM content_parts WHERE part = ? ORDER BY chunk').all(part) as { chunk: number; version: number }[];

const expectOwnersEdits = (pack: ContentPack) => {
  expect(pack.items.find((i) => i.id === 'own_dallah2')?.name).toBe('دلة نحاس');
  expect(pack.items.find((i) => i.id === 'spoon')?.disabled).toBe(true);
  const messi = pack.items.find((i) => i.id === 'fb_messi')!;
  expect(messi.aliases).toContain('البرغوث');
  expect(messi.facts?.checked).toBe('2026-11');
  expect(pack.questions[0].variants).toContain('صياغة المالك');
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterAll(() => useBuiltInContent());

describe('moving from the old content table', () => {
  it('nothing saved: the built-in content, nothing written', async () => {
    const db = fresh();
    const store = new D1Content(db);
    expect(await store.version()).toBe(0);
    expect(await store.get()).toBe(DEFAULT_CONTENT);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM content_parts').get().n).toBe(0);
  });

  it('copies the owner\'s saved content into parts, same version, old table untouched', async () => {
    const db = fresh();
    const old = ownersPack(7);
    saveOld(db, old, 1000);
    const store = new D1Content(db);
    expect(await store.version()).toBe(7); // phones do not reload for nothing
    const pack = await store.get();
    expectOwnersEdits(pack);
    expect(pack.items.length).toBe(old.items.length);
    expect(pack.questions.length).toBe(old.questions.length);
    for (const part of ['meta', 'questions', itemsPart('general'), itemsPart('football')]) expect(partRows(db, part)[0]?.version, part).toBe(7);
    const row = db.raw.prepare('SELECT json, version, updated_at FROM content WHERE id = 1').get();
    expect(row).toEqual({ json: JSON.stringify(old), version: 7, updated_at: 1000 });
  });

  it('two instances moving at once write the same rows once', async () => {
    const db = fresh();
    saveOld(db, ownersPack(7), 1000);
    const [a, b] = [new D1Content(db), new D1Content(db)];
    await Promise.all([a.migrate(), b.migrate()]);
    const before = db.raw.prepare('SELECT part, chunk, version, json FROM content_parts ORDER BY part, chunk').all();
    expect(await a.migrate()).toBe(false); // already copied
    expect(db.raw.prepare('SELECT part, chunk, version, json FROM content_parts ORDER BY part, chunk').all()).toEqual(before);
    expect(await b.version()).toBe(7);
  });

  it('a rollback that saved into the old table: copied again with a newer version, nothing lost', async () => {
    const db = fresh();
    saveOld(db, ownersPack(7), 1000);
    const store = new D1Content(db);
    // This version saves (v8) and keeps the old table as a mirror…
    const p8 = await store.get();
    p8.items.find((i) => i.id === 'cat')!.aliases.push('بسبوس');
    expect(await store.put(p8)).toBe(8);
    const mirror = db.raw.prepare('SELECT json, version FROM content WHERE id = 1').get();
    expect(mirror.version).toBe(8);
    expect(JSON.parse(mirror.json).items.find((i: { id: string }) => i.id === 'cat').aliases).toContain('بسبوس');
    // …the owner rolls back to an older app version and saves there (old table: v9)…
    const oldApp = JSON.parse(mirror.json) as ContentPack;
    oldApp.items.push({ id: 'own_after_rollback', name: 'مبخرة فضة', aliases: [], icon: '🪔', category: 'بيت', yes: [], sometimes: [] });
    saveOld(db, { ...oldApp, version: 9 }, Date.now() + 5000);
    // …then updates again: the old table's save is copied over, newer than anything before.
    const v = await store.version();
    expect(v).toBe(10);
    const pack = await store.get();
    expect(pack.items.some((i) => i.id === 'own_after_rollback')).toBe(true);
    expect(pack.items.find((i) => i.id === 'cat')!.aliases).toContain('بسبوس');
    expectOwnersEdits(pack);
  });

  it('copies again even when the older app saved a version that is not higher than the parts\'', async () => {
    const db = fresh();
    saveOld(db, ownersPack(7), 1000);
    const store = new D1Content(db);
    await store.version();
    const p = ownersPack(3);
    p.items.push({ id: 'own_low', name: 'سجادة صلاة صغيرة', aliases: [], icon: '🕌', category: 'بيت', yes: [], sometimes: [] });
    saveOld(db, p, 2000);
    expect(await store.version()).toBe(8);
    expect((await store.get()).items.some((i) => i.id === 'own_low')).toBe(true);
  });
});

describe('a damaged old table', () => {
  it('does not stop the game: logged, not copied, not tried again', async () => {
    const db = fresh();
    db.raw.prepare("INSERT INTO content (id, json, version, updated_at) VALUES (1, '{\"items\": [', 4, 1000)").run();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = new D1Content(db);
    expect(await store.version()).toBe(0);
    expect(await store.get()).toBe(DEFAULT_CONTENT);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await store.migrate()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('saving in parts', () => {
  it('writes only the parts that changed', async () => {
    const db = fresh();
    saveOld(db, ownersPack(7), 1000);
    const store = new D1Content(db);
    const pack = await store.get();
    pack.items.find((i) => i.id === 'cat')!.name = 'قطة البيت';
    expect(await store.put(pack)).toBe(8);
    expect(partRows(db, itemsPart('general'))[0].version).toBe(8);
    expect(partRows(db, itemsPart('football'))[0].version).toBe(7);
    expect(partRows(db, 'questions')[0].version).toBe(7);
    expect(partRows(db, 'meta')[0].version).toBe(7);
    // Nothing changed: nothing written, same version.
    expect(await store.put(await store.get())).toBe(8);
    // The same content with each record's keys in another order (as the panel's tidy-up writes it): no change.
    const reordered = await store.get();
    const flip = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).reverse()) as T;
    expect(await store.put({ ...reordered, items: reordered.items.map(flip), questions: reordered.questions.map(flip) })).toBe(8);
    expect(partRows(db, 'questions')[0].version).toBe(7);
  });

  it('a section bigger than a chunk takes several rows, and drops the extra rows when it shrinks', async () => {
    const db = fresh();
    const store = new D1Content(db, 20_000);
    const big = clone(DEFAULT_CONTENT) as ContentPack;
    expect(await store.put(big)).toBe(1);
    const many = partRows(db, itemsPart('general')).length;
    expect(many).toBeGreaterThan(5);
    for (const r of db.raw.prepare('SELECT json FROM content_parts').all() as { json: string }[]) expect(byteLength(r.json)).toBeLessThanOrEqual(20_000);
    expect((await store.get()).items.map((i) => i.id)).toEqual(DEFAULT_CONTENT.items.map((i) => i.id));
    // Keep a tenth of the everyday things: fewer chunks, and no stale rows left behind.
    const small = { ...big, items: big.items.filter((i, n) => i.section === 'football' || n % 10 === 0) };
    expect(await store.put(small)).toBe(2);
    const rows = partRows(db, itemsPart('general'));
    expect(rows.length).toBeLessThan(many);
    expect(rows.map((r) => r.chunk)).toEqual(rows.map((_, i) => i));
    expect(rows.every((r) => r.version === 2)).toBe(true);
    expect((await store.get()).items.filter((i) => !i.section).length).toBe(small.items.filter((i) => !i.section).length);
  });

  it('a failed batch leaves every part as it was', async () => {
    const db = fresh();
    const store = new D1Content(db, 20_000);
    await store.put(clone(DEFAULT_CONTENT) as ContentPack);
    const before = db.raw.prepare('SELECT part, chunk, version FROM content_parts ORDER BY part, chunk').all();
    const batch = db.batch;
    db.batch = async (list) => batch([...list, db.prepare('INSERT INTO no_such_table VALUES (1)')]);
    const p = clone(DEFAULT_CONTENT) as ContentPack;
    p.items = p.items.slice(0, 50).concat(p.items.filter((i) => i.section === 'football'));
    await expect(store.put(p)).rejects.toThrow();
    db.batch = batch;
    expect(db.raw.prepare('SELECT part, chunk, version FROM content_parts ORDER BY part, chunk').all()).toEqual(before);
  });
});

describe('each instance\'s copy', () => {
  it('per-section versions, phones\' bundles, and things kept for rounds in progress', async () => {
    const db = fresh();
    saveOld(db, ownersPack(7), 1000);
    invalidateContent();
    await ensureContent(db);
    expect(ITEMS_BY_ID.get('own_dallah2')?.name).toBe('دلة نحاس');
    expect(sectionContentVersion('general')).toBe(7);
    const g = JSON.parse(sectionBundleJson('general').json);
    expect(g.version).toBe(7);
    expect(g.items.some((i: { section?: string }) => i.section === 'football')).toBe(false);

    // A footballer is edited: football's version moves, the everyday things' does not.
    const store = new D1Content(db);
    const p = await store.get();
    p.items.find((i) => i.id === 'fb_messi')!.aliases.push('ليو');
    expect(await store.put(p)).toBe(8);
    invalidateContent();
    await ensureContent(db);
    expect(sectionContentVersion('football')).toBe(8);
    expect(sectionContentVersion('general')).toBe(7);
    expect(ITEMS_BY_ID.get('fb_messi')!.aliases).toContain('ليو');

    // A thing deleted while a round is playing with it stays in memory, archived.
    const q = await store.get();
    q.items = q.items.filter((i) => i.id !== 'own_dallah2');
    await store.put(q);
    invalidateContent();
    await ensureContent(db);
    expect(ITEMS_BY_ID.get('own_dallah2')?.disabled).toBe(true);
    expect(JSON.parse(sectionBundleJson('general').json).version).toBe(9);
  });

  it('only sections that exist are served (made-up names are not kept in memory)', async () => {
    invalidateContent();
    await ensureContent(fresh());
    expect(knownSection('general')).toBe(true);
    expect(knownSection('football')).toBe(true);
    expect(knownSection('meta')).toBe(true);
    expect(knownSection('x' + Math.random().toString(36).slice(2))).toBe(false);
  });

  it('a thing missing from memory: a stand-in answers «no», and it is logged', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const item = itemOrUnknown('ghost_item');
    expect(item.yes).toEqual([]);
    expect(item.name).toBe('؟');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ghost_item'));
  });
});
