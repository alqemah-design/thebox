// Writes client/public/version.json before each build: the app version (commit + time) that
// both the page and the Worker read, so old installed apps can tell an update is available.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

let commit = process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || '';
if (!commit) {
  try {
    commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    commit = 'local';
  }
}
const builtAt = new Date().toISOString();
const version = `${commit.slice(0, 7)}-${builtAt.replace(/[-:T]/g, '').slice(0, 12)}`;
writeFileSync(new URL('../client/public/version.json', import.meta.url), JSON.stringify({ version, commit, builtAt }) + '\n');
console.log(`app version ${version}`);
