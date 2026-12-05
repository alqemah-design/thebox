// A small stand-in for Cloudflare D1 over Node's built-in SQLite, for testing the stores with real
// SQL. Like D1, a statement is only checked when it runs, and batch() is one transaction.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Db, Stmt } from '../../src/worker/contentStore';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

export function sqliteD1(): Db & { exec(sql: string): void; raw: any } {
  const raw = new DatabaseSync(':memory:');
  const stmt = (sql: string, params: unknown[] = []): Stmt & { exec(): unknown } => ({
    bind: (...values: unknown[]) => stmt(sql, values),
    first: async <T>() => (raw.prepare(sql).get(...params) ?? null) as T | null,
    all: async <T>() => ({ results: raw.prepare(sql).all(...params) as T[] }),
    run: async () => raw.prepare(sql).run(...params),
    exec: () => raw.prepare(sql).run(...params),
  });
  return {
    raw,
    exec: (sql: string) => raw.exec(sql),
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Stmt[]) => {
      raw.exec('BEGIN');
      try {
        for (const s of list) (s as ReturnType<typeof stmt>).exec();
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
      return [];
    },
  };
}

/** A database with the given migrations applied (file names in migrations/). */
export function withMigrations(...files: string[]) {
  const db = sqliteD1();
  for (const f of files) db.exec(readFileSync(`migrations/${f}`, 'utf8'));
  return db;
}
