import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// src/worker/schema.ts imports SQL files (a Wrangler-only feature), so check its list as text.
const schemaSrc = readFileSync('src/worker/schema.ts', 'utf8');

describe('self-migrations', () => {
  it('lists every file in migrations/ in order', () => {
    const files = readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort();
    const listed = [...schemaSrc.matchAll(/\['(\d{4}_[a-z0-9_]+\.sql)'/g)].map((m) => m[1]);
    expect(listed).toEqual(files);
  });

  it('every statement is safe to run twice', () => {
    for (const f of readdirSync('migrations').filter((x) => x.endsWith('.sql'))) {
      const sql = readFileSync(`migrations/${f}`, 'utf8').replace(/--.*$/gm, '');
      for (const st of sql.split(';').map((x) => x.trim()).filter(Boolean)) {
        expect(st, `${f}: ${st.slice(0, 60)}`).toMatch(/IF NOT EXISTS|INSERT OR IGNORE/i);
      }
    }
  });
});
