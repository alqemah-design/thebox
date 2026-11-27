// Exports the question log from D1 as JSONL (same format as the old data/question-log.jsonl).
// Usage: npm run export-questions -- [--remote] > question-log.jsonl
import { execFileSync } from 'node:child_process';

const where = process.argv.includes('--remote') ? '--remote' : '--local';
const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', where, '--json', '--command',
  'SELECT at, typed, question_id AS questionId FROM question_log ORDER BY id'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const rows = JSON.parse(out)[0]?.results ?? [];
for (const r of rows) process.stdout.write(JSON.stringify(r) + '\n');
console.error(`${rows.length} rows`);
