// The Worker creates and updates its own database tables, like a CMS installer, so a fresh
// deploy works without running any command. Applied files are recorded in `d1_migrations`,
// the same table `wrangler d1 migrations apply` uses, so both ways stay in step.
// When adding a file to migrations/, add it to MIGRATIONS below too (a unit test checks this).
import m0001 from '../../migrations/0001_init.sql';
import m0002 from '../../migrations/0002_content.sql';
import m0003 from '../../migrations/0003_setup.sql';
import m0004 from '../../migrations/0004_updates.sql';
import m0005 from '../../migrations/0005_screens.sql';
import m0006 from '../../migrations/0006_stats.sql';
import m0007 from '../../migrations/0007_cards.sql';
import m0008 from '../../migrations/0008_content_parts.sql';
import m0009 from '../../migrations/0009_content_review.sql';
import m0010 from '../../migrations/0010_content_snapshots.sql';
import m0011 from '../../migrations/0011_plans.sql';
import m0012 from '../../migrations/0012_messages.sql';
import m0013 from '../../migrations/0013_events.sql';
import m0014 from '../../migrations/0014_app.sql';

export const MIGRATIONS: [name: string, sql: string][] = [
  ['0001_init.sql', m0001],
  ['0002_content.sql', m0002],
  ['0003_setup.sql', m0003],
  ['0004_updates.sql', m0004],
  ['0005_screens.sql', m0005],
  ['0006_stats.sql', m0006],
  ['0007_cards.sql', m0007],
  ['0008_content_parts.sql', m0008],
  ['0009_content_review.sql', m0009],
  ['0010_content_snapshots.sql', m0010],
  ['0011_plans.sql', m0011],
  ['0012_messages.sql', m0012],
  ['0013_events.sql', m0013],
  ['0014_app.sql', m0014],
];

/** Split a migration file into statements (drops `--` comments; statements end with `;`). */
export function statements(sql: string): string[] {
  return sql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

let ready: Promise<void> | null = null;

/** Apply missing migrations once per Worker instance. Safe to call on every request. */
export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= apply(db).catch((err) => {
    ready = null; // try again on the next request
    throw err;
  });
  return ready;
}

async function apply(db: D1Database) {
  await db
    .prepare('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)')
    .run();
  const done = new Set((await db.prepare('SELECT name FROM d1_migrations').all<{ name: string }>()).results.map((r) => r.name));
  for (const [name, sql] of MIGRATIONS) {
    if (done.has(name)) continue;
    // All statements use IF NOT EXISTS / OR IGNORE, so a half-applied file is safe to run again.
    await db.batch([...statements(sql).map((s) => db.prepare(s)), db.prepare('INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)').bind(name)]);
    console.log(`database: applied ${name}`);
  }
}
