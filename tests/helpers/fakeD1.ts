// A tiny stand-in for Cloudflare D1 on Node's built-in SQLite, for unit tests of Worker code.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => any };

export function fakeD1(): D1Like {
  const db = new DatabaseSync(':memory:');
  const statement = (sql: string, params: unknown[] = []) => ({
    bind: (...p: unknown[]) => statement(sql, p),
    async first<T>() {
      return (db.prepare(sql).get(...params) ?? null) as T | null;
    },
    async all<T>() {
      return { results: db.prepare(sql).all(...params) as T[] };
    },
    async run() {
      const r = db.prepare(sql).run(...params);
      return { meta: { changes: Number(r.changes) } };
    },
  });
  return {
    prepare: (sql: string) => statement(sql),
    exec: (sql: string) => db.exec(sql),
  };
}

export interface D1Like {
  prepare(sql: string): {
    bind(...p: unknown[]): ReturnType<D1Like['prepare']>;
    first<T>(): Promise<T | null>;
    all<T>(): Promise<{ results: T[] }>;
    run(): Promise<{ meta: { changes: number } }>;
  };
  exec(sql: string): void;
}
