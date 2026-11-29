// Writes client/public/version.json before each build: the app version (commit + time) that
// both the page and the Worker read, so old installed apps can tell an update is available.
// The commit must be a real SHA: the admin updates center compares it with GitHub.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const isSha = (v) => /^[0-9a-f]{7,40}$/i.test(String(v ?? '').trim());
const fromGit = () => {
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
};
// CI systems name the commit differently, and some put a branch name in these variables:
// take the first value that really is a commit hash.
const candidates = [process.env.WORKERS_CI_COMMIT_SHA, process.env.CF_PAGES_COMMIT_SHA, process.env.GITHUB_SHA, fromGit()];
const commit = (candidates.find(isSha) ?? 'local').toLowerCase();
const builtAt = new Date().toISOString();
const version = `${commit.slice(0, 7)}-${builtAt.replace(/[-:T]/g, '').slice(0, 12)}`;
writeFileSync(new URL('../client/public/version.json', import.meta.url), JSON.stringify({ version, commit, builtAt }) + '\n');
console.log(`app version ${version}`);
if (!isSha(commit)) console.log(`(no commit hash found; checked: ${candidates.map((c) => JSON.stringify(c ?? '')).join(', ')})`);
