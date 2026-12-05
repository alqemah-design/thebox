// SQL that puts content saved by an older app version (the single-row `content` table) into a
// local D1, for tests/e2e-content-parts.mjs: an added thing, an archived one, a footballer edited.
//   npx tsx tests/helpers/seed-old-content.ts > seed.sql
//   npx wrangler d1 execute DB --local --persist-to <dir> --file seed.sql
import { DEFAULT_CONTENT } from '../../src/shared/builtinContent';
import type { ContentPack } from '../../src/shared/content';

const p = JSON.parse(JSON.stringify(DEFAULT_CONTENT)) as ContentPack;
p.version = 7;
p.items.push({ id: 'own_dallah2', name: 'دلة نحاس', aliases: ['دلة قديمة'], icon: '☕', category: 'أشياء المالك', yes: ['metal'], sometimes: [] });
p.items.find((i) => i.id === 'spoon')!.disabled = true;
const messi = p.items.find((i) => i.id === 'fb_messi')!;
messi.aliases = [...messi.aliases, 'ليونيل المالك'];
messi.facts = { ...messi.facts!, checked: '2026-11' };
// Local D1 refuses statements over 100 KB: the JSON goes in pieces.
const json = JSON.stringify(p);
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const PIECE = 20_000; // characters (Arabic: about 2 bytes each)
console.log(`INSERT INTO content (id, json, version, updated_at) VALUES (1, ${q(json.slice(0, PIECE))}, 7, 1700000000000);`);
for (let i = PIECE; i < json.length; i += PIECE) console.log(`UPDATE content SET json = json || ${q(json.slice(i, i + PIECE))} WHERE id = 1;`);
