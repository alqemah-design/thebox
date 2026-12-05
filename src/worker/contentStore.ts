// Game content in D1, in parts (see src/shared/contentParts.ts): one row per part, or several for a
// big part, so the content can grow section by section past D1's ~2 MB per row.
//
// Moving from the old single-row table `content` (migrations/0002) is automatic and repeatable:
// the row part = 'legacy' records which save of the old table (its version and updated_at) was
// copied last. Whenever the old row differs from that record (first start of this version, or an
// older app version, after a rollback from the updates panel, saved into it), the old row is copied
// into the parts again with a newer version, so nothing the owner saved is lost. Saves from this
// version also write the whole pack to the old table while it still fits, so a rollback shows the
// latest content. The old table is never dropped.
import { DEFAULT_CONTENT, withBuiltInSections } from '../shared/builtinContent';
import { ATTRIBUTES, ITEMS, QUESTIONS, sectionOf, setContent, type ContentPack } from '../shared/content';
import { CHUNK_BYTES, byteLength, packToParts, samePart, partVersions, partsToPack, sectionBundle, sectionVersion, type PartRow } from '../shared/contentParts';
import { AVATARS } from '../shared/sanitize';
import { withFootballAnswers } from '../shared/football';

/** The part of D1's API this store uses (a D1Database, or a SQLite stand-in in the tests). */
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface Db {
  prepare(sql: string): Stmt;
  batch(statements: Stmt[]): Promise<unknown>;
}

export const LEGACY_PART = 'legacy';
/** The old table stops being a mirror once the pack is bigger than this (D1 row limit ~2 MB). */
export const LEGACY_MIRROR_BYTES = 1_800_000;

const isMissingTable = (err: unknown) => /no such table/i.test(String((err as Error)?.message ?? err));

export class D1Content {
  constructor(private db: Db, private chunkBytes = CHUNK_BYTES) {}

  /** False until migrations/0008_content_parts.sql has been applied. */
  async hasTable(): Promise<boolean> {
    return !!(await this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'content_parts'").first());
  }

  /** Each part's version (cheap: no JSON read), after copying the old table if it changed. */
  async versions(): Promise<Map<string, number>> {
    await this.migrate();
    return partVersions(await this.partRows(false));
  }

  /** Newest version of the content (0 = the built-in content: nothing saved). */
  async version(): Promise<number> {
    return Math.max(0, ...(await this.versions()).values());
  }

  /** Rows of some parts (all parts when not given), with their JSON. */
  async rows(parts?: string[]): Promise<PartRow[]> {
    await this.migrate();
    if (parts && !parts.length) return [];
    const where = parts ? ` AND part IN (${parts.map(() => '?').join(',')})` : '';
    const r = await this.db
      .prepare(`SELECT part, chunk, json, version FROM content_parts WHERE part <> '${LEGACY_PART}'${where}`)
      .bind(...(parts ?? []))
      .all<PartRow>();
    return r.results;
  }

  /** The saved pack, or the built-in content (version 0) when nothing was saved. */
  async get(): Promise<ContentPack> {
    const rows = await this.rows();
    if (!rows.length) return DEFAULT_CONTENT;
    const pack = withBuiltInSections(partsToPack(rows));
    // Footballers' answers for today (worked out from their facts).
    return { ...pack, items: withFootballAnswers(pack.items) };
  }

  /**
   * Save a pack: only the parts that changed are written (with one new version), in one batch, so a
   * part is never half written; a part that now needs fewer chunks loses the extra rows in the same
   * batch. Returns the content's version (unchanged when nothing changed).
   */
  async put(pack: ContentPack): Promise<number> {
    await this.migrate();
    const existing = await this.rows();
    const current = Math.max(0, ...existing.map((r) => r.version));
    const want = packToParts(pack, this.chunkBytes);
    const have = new Map<string, string[]>();
    for (const r of [...existing].sort((a, b) => a.chunk - b.chunk)) have.set(r.part, [...(have.get(r.part) ?? []), r.json]);
    // Same content saved again (keys in another order, say): not a change, the part keeps its version.
    const changed = [...want].filter(([part, chunks]) => !have.has(part) || !samePart(have.get(part)!, chunks));
    const removed = [...have.keys()].filter((p) => !want.has(p));
    if (!changed.length && !removed.length) return current;
    const next = current + 1;
    const now = Date.now();
    const stmts: Stmt[] = [];
    for (const [part, chunks] of changed) stmts.push(...this.writePart(part, chunks, next, now));
    for (const part of removed) stmts.push(this.db.prepare('DELETE FROM content_parts WHERE part = ?').bind(part));
    stmts.push(...(await this.mirror({ ...pack, version: next }, now)));
    await this.db.batch(stmts);
    return next;
  }

  /** Upsert a part's chunks and delete the chunks it no longer has (same batch). */
  private writePart(part: string, chunks: string[], version: number, now: number): Stmt[] {
    return [
      ...chunks.map((json, chunk) =>
        this.db
          .prepare('INSERT INTO content_parts (part, chunk, json, version, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(part, chunk) DO UPDATE SET json = excluded.json, version = excluded.version, updated_at = excluded.updated_at')
          .bind(part, chunk, json, version, now),
      ),
      this.db.prepare('DELETE FROM content_parts WHERE part = ? AND chunk >= ?').bind(part, chunks.length),
    ];
  }

  /**
   * Keep the old table up to date while the pack fits in one row (an older app version, after a
   * rollback, reads it), and record that save as copied. Nothing when the old table is gone.
   */
  private async mirror(pack: ContentPack, now: number): Promise<Stmt[]> {
    const old = await this.legacyRow();
    if (old === undefined) return [];
    const json = JSON.stringify(pack);
    if (byteLength(json) > LEGACY_MIRROR_BYTES) return [];
    return [
      this.db
        .prepare('INSERT INTO content (id, json, version, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, version = excluded.version, updated_at = excluded.updated_at')
        .bind(json, pack.version, now),
      this.markStmt(pack.version, now),
    ];
  }

  private markStmt(version: number, updatedAt: number): Stmt {
    return this.db
      .prepare(`INSERT INTO content_parts (part, chunk, json, version, updated_at) VALUES ('${LEGACY_PART}', 0, '{}', ?, ?) ON CONFLICT(part, chunk) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at`)
      .bind(version, updatedAt);
  }

  /** The old table's row (version and time only); null when empty, undefined when the table is gone. */
  private async legacyRow(): Promise<{ version: number; updated_at: number } | null | undefined> {
    try {
      return await this.db.prepare('SELECT version, updated_at FROM content WHERE id = 1').first<{ version: number; updated_at: number }>();
    } catch (err) {
      if (isMissingTable(err)) return undefined;
      throw err;
    }
  }

  private async partRows(withJson: boolean): Promise<PartRow[]> {
    const r = await this.db.prepare(`SELECT part, chunk, ${withJson ? 'json' : "'' AS json"}, version, updated_at FROM content_parts`).all<PartRow & { updated_at: number }>();
    return r.results.filter((x) => x.part !== LEGACY_PART);
  }

  /**
   * Copy the old single-row table into the parts when it holds a save not copied yet: on the first
   * start of this version (same version, so phones do not reload), or after an older app version
   * saved into it (a newer version than any part, so every phone and room reloads).
   * Two instances doing this at once write the same rows: harmless.
   */
  async migrate(): Promise<boolean> {
    const old = await this.legacyRow();
    if (!old) return false;
    const mark = await this.db.prepare(`SELECT version, updated_at FROM content_parts WHERE part = '${LEGACY_PART}' AND chunk = 0`).first<{ version: number; updated_at: number }>();
    if (mark && mark.version === old.version && mark.updated_at === old.updated_at) return false;
    const full = await this.db.prepare('SELECT json FROM content WHERE id = 1').first<{ json: string }>();
    if (!full) return false;
    let pack: ContentPack;
    try {
      pack = JSON.parse(full.json) as ContentPack;
      if (!pack || !Array.isArray(pack.items) || !Array.isArray(pack.questions)) throw new Error('not a content pack');
    } catch (err) {
      // A damaged old row must not stop the game: keep the parts as they are and do not try again.
      console.warn(`content: the old content table (version ${old.version}) could not be read, not copied: ${(err as Error).message}`);
      await this.markStmt(old.version, old.updated_at).run();
      return false;
    }
    const parts = await this.partRows(false);
    const max = Math.max(0, ...parts.map((r) => r.version));
    const version = parts.length ? Math.max(old.version, max) + 1 : old.version;
    const now = Date.now();
    const want = packToParts({ ...pack, version }, this.chunkBytes);
    const stmts: Stmt[] = [];
    for (const [part, chunks] of want) stmts.push(...this.writePart(part, chunks, version, now));
    for (const part of new Set(parts.map((r) => r.part))) if (!want.has(part)) stmts.push(this.db.prepare('DELETE FROM content_parts WHERE part = ?').bind(part));
    stmts.push(this.markStmt(old.version, old.updated_at));
    await this.db.batch(stmts);
    console.log(`content: copied the old content table (version ${old.version}) into content_parts as version ${version}`);
    return true;
  }
}

/* ---------------- This instance's copy (Worker isolate or room) ---------------- */

/** How often each Worker/room instance checks whether the content changed. */
const CONTENT_CHECK_MS = 5_000;
let checkedAt = 0;
/** Part versions loaded in memory (null: nothing loaded yet, not even the built-in content). */
let loaded: Map<string, number> | null = null;
/** Rows of each part as last read, so a change re-reads only the parts that changed. */
const cache = new Map<string, PartRow[]>();
/** Phones' section downloads, ready to send: "<section>@<version>" → JSON. */
const bundles = new Map<string, string>();

const sameVersions = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

/**
 * Make sure this instance uses the latest saved content: a cheap version check every few seconds,
 * then only the parts that changed are read. Things and questions removed meanwhile stay in memory,
 * archived, so rounds already playing with them keep working.
 */
export async function ensureContent(db: Db) {
  if (loaded && Date.now() - checkedAt < CONTENT_CHECK_MS) return;
  checkedAt = Date.now();
  const store = new D1Content(db);
  let versions: Map<string, number>;
  try {
    versions = await store.versions();
  } catch (err) {
    // Tables not created yet: play with the built-in content.
    if (!isMissingTable(err)) throw err;
    versions = new Map();
  }
  if (loaded && sameVersions(versions, loaded)) return;
  if (!versions.size) {
    setContent(DEFAULT_CONTENT, { keepMissing: !!loaded });
    cache.clear();
  } else {
    const changed = [...versions].filter(([p, v]) => cache.get(p)?.[0]?.version !== v).map(([p]) => p);
    for (const p of [...cache.keys()]) if (!versions.has(p)) cache.delete(p);
    const fresh = await store.rows(changed);
    for (const p of changed) cache.set(p, fresh.filter((r) => r.part === p));
    setContent(withBuiltInSections(partsToPack([...cache.values()].flat())), { keepMissing: !!loaded });
  }
  loaded = versions;
  bundles.clear();
  sections = null;
}

/** Force the next ensureContent() to check again (after the admin saved new content). */
export function invalidateContent() {
  checkedAt = 0;
}

/** Version of what a phone needs for this section (meta + questions + its things); 0 = built-in. */
export const sectionContentVersion = (section: string) => (loaded ? sectionVersion(loaded, section) : 0);

/** Sections this instance's copy has things for, plus «meta» (null: work it out again). */
let sections: Set<string> | null = null;

/** Whether a phone may ask for this section (anything else is a 404, never cached in memory). */
export function knownSection(section: string): boolean {
  if (!sections) sections = new Set(['meta', ...ITEMS.map((i) => sectionOf(i))]);
  return sections.has(section);
}

/** A section as JSON for phones, from this instance's copy (call ensureContent first and check knownSection). */
export function sectionBundleJson(section: string): { version: number; json: string } {
  const version = sectionContentVersion(section);
  const key = `${section}@${version}`;
  let json = bundles.get(key);
  if (!json) {
    json = JSON.stringify(sectionBundle({ attributes: ATTRIBUTES, items: ITEMS, questions: QUESTIONS, avatars: AVATARS }, section, version));
    bundles.set(key, json);
  }
  return { version, json };
}
