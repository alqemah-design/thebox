import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULTS, validate, type Settings } from '../src/server/settingsCore';
import { changesFrom, changeTitle, GitHub, UpdateError, Updates, type UpdateDb } from '../src/worker/updates';
import { fakeD1 } from './helpers/fakeD1';

const commit = (sha: string, message: string, date = '2026-11-20T10:00:00Z') => ({
  sha,
  html_url: `https://github.com/o/r/commit/${sha}`,
  commit: { message, committer: { date } },
});
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

describe('change list', () => {
  it('uses pull-request titles for merges', () => {
    expect(changeTitle('Merge pull request #4 from a/b\n\nتثبيت سهل مثل ووردبريس')).toBe('تثبيت سهل مثل ووردبريس');
    expect(changeTitle('Fix the timer\n\nmore')).toBe('Fix the timer');
    const list = changesFrom([
      commit('a1', 'Add thing'),
      commit('b2', 'Merge pull request #3 from x/y\n\nجاهزية الإطلاق'),
      commit('c3', 'Other'),
      commit('d4', 'Merge pull request #4 from x/z\n\nالتثبيت السهل'),
    ]);
    expect(list.map((c) => c.title)).toEqual(['التثبيت السهل', 'جاهزية الإطلاق']); // newest first, merges only
  });
});

describe('GitHub client', () => {
  it('reports clear errors', async () => {
    const gh = (status: number, body: unknown = {}) => new GitHub('o/r', '', vi.fn(async () => json(body, status)) as unknown as typeof fetch);
    await expect(gh(401).latest('main')).rejects.toThrow('رمز GitHub غير صالح');
    await expect(gh(403, { message: 'API rate limit exceeded' }).latest('main')).rejects.toThrow('حد طلبات GitHub');
    await expect(gh(404).latest('main')).rejects.toThrow('غير موجود');
    const offline = new GitHub('o/r', '', vi.fn(async () => { throw new TypeError('x'); }) as unknown as typeof fetch);
    await expect(offline.latest('main')).rejects.toBeInstanceOf(UpdateError);
  });

  it('moves a branch, creating it when missing', async () => {
    const calls: [string, string][] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([init?.method ?? 'GET', url]);
      if (init?.method === 'PATCH') return json({ message: 'Reference does not exist' }, 422);
      if (init?.method === 'POST') return json({ ref: 'refs/heads/release' }, 201);
      return json({}, 404);
    });
    await new GitHub('o/r', 'tok', fetcher as unknown as typeof fetch).setRef('release', 'abc1234');
    expect(calls).toEqual([
      ['PATCH', 'https://api.github.com/repos/o/r/git/refs/heads/release'],
      ['POST', 'https://api.github.com/repos/o/r/git/refs'],
    ]);
    const auth = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    expect(auth.Authorization).toBe('Bearer tok');
  });
});

describe('update settings', () => {
  it('validates the method, repo, branches and token', () => {
    const s = validate({ updateMethod: 'github', updateRepo: 'https://github.com/a/b.git', githubToken: 'github_pat_x' }, DEFAULTS);
    expect(s.updateRepo).toBe('a/b');
    expect(s.githubToken).toBe('github_pat_x');
    expect(validate({ githubToken: 'gith••••x' }, s).githubToken).toBe('github_pat_x'); // masked = keep
    expect(() => validate({ updateMethod: 'ftp' }, DEFAULTS)).toThrow();
    expect(() => validate({ updateRepo: 'no-slash' }, DEFAULTS)).toThrow();
    expect(() => validate({ releaseBranch: 'main' }, DEFAULTS)).toThrow();
    expect(() => validate({ updateBranch: 'a..b' }, DEFAULTS)).toThrow();
  });
});

describe('update service', () => {
  let db: ReturnType<typeof fakeD1>;
  let settings: Settings;
  let version: { version: string; commit: string; builtAt: string };
  let clock: number;
  let hookCalls: number;
  let refs: Record<string, string>;

  const OLD = 'a'.repeat(40);
  const NEW = 'b'.repeat(40);

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://hook')) { hookCalls++; return json({ success: true, result: { build_uuid: 'u' } }); }
    const path = url.replace('https://api.github.com/repos/o/r', '');
    if (path === '/commits/main') return json(commit(NEW, 'Merge pull request #9 from o/x\n\nميزة جديدة'));
    if (path.startsWith('/compare/')) return json({ ahead_by: 2, html_url: 'https://github.com/o/r/compare', commits: [commit('c1', 'Merge pull request #8 from o/y\n\nإصلاح'), commit(NEW, 'Merge pull request #9 from o/x\n\nميزة جديدة')] });
    const ref = path.match(/^\/git\/refs?\/heads\/(.+)$/);
    if (ref && (!init?.method || init.method === 'GET')) return refs[ref[1]] ? json({ object: { sha: refs[ref[1]] } }) : json({}, 404);
    if (ref && init?.method === 'PATCH') {
      if (!refs[ref[1]]) return json({}, 422);
      refs[ref[1]] = JSON.parse(String(init.body)).sha;
      return json({});
    }
    if (path === '/git/refs' && init?.method === 'POST') {
      const b = JSON.parse(String(init.body));
      refs[b.ref.replace('refs/heads/', '')] = b.sha;
      return json({}, 201);
    }
    return json({}, 404);
  });

  const service = () =>
    new Updates({
      db: db as unknown as UpdateDb,
      settings: { get: async () => settings, update: async (p) => (settings = validate(p, settings)) },
      current: async () => version,
      fetcher: fetcher as unknown as typeof fetch,
      now: () => clock,
    });

  beforeEach(() => {
    db = fakeD1();
    db.exec(readFileSync('migrations/0004_updates.sql', 'utf8'));
    settings = validate({ updateRepo: 'o/r', deployHookUrl: 'https://hook.example/x' }, DEFAULTS);
    version = { version: 'aaaaaaa-1', commit: OLD, builtAt: '' };
    clock = 1_000_000;
    hookCalls = 0;
    refs = {};
  });

  it('finds what changed since the deployed build', async () => {
    const c = await service().check(true);
    expect(c.behind).toBe(2);
    expect(c.changes.map((x) => x.title)).toEqual(['ميزة جديدة', 'إصلاح']);
  });

  it('hook method: start, follow until the new version answers, refresh devices', async () => {
    const u = service();
    const row = await u.start({ kind: 'update', when: 'now', forceDevices: true });
    expect(row.status).toBe('building');
    expect(hookCalls).toBe(1);
    await expect(u.start({ kind: 'update', when: 'now', forceDevices: true })).rejects.toThrow('تحديث جارٍ');
    await u.settle(true);
    expect((await u.active())?.status).toBe('building'); // same version still answering
    version = { version: 'bbbbbbb-2', commit: NEW, builtAt: '' };
    await u.settle(true);
    const [done] = await u.history();
    expect(done.status).toBe('done');
    expect(done.to_version).toBe('bbbbbbb-2');
    expect(settings.forceUpdateVersion).toBe('bbbbbbb-2');
    await expect(u.start({ kind: 'rollback', when: 'now', forceDevices: false, target: OLD })).rejects.toThrow('فرع النشر');
  });

  it('times out a build that never shows up', async () => {
    const u = service();
    await u.start({ kind: 'redeploy', when: 'now', forceDevices: false });
    clock += 31 * 60_000;
    await u.settle(true);
    expect((await u.history())[0].status).toBe('timeout');
  });

  it('github method: create the release branch, update, roll back', async () => {
    settings = validate({ updateMethod: 'github', githubToken: 'tok' }, settings);
    const u = service();
    const init = await u.initRelease();
    expect(init).toMatchObject({ branch: 'release', sha: OLD, existed: false });
    await u.start({ kind: 'update', when: 'now', forceDevices: false });
    expect(refs.release).toBe(NEW);
    version = { version: 'bbbbbbb-2', commit: NEW, builtAt: '' };
    await u.settle(true);
    expect(settings.forceUpdateVersion).toBe('');
    await u.start({ kind: 'rollback', when: 'now', forceDevices: false, target: OLD });
    expect(refs.release).toBe(OLD);
  });

  it('schedules for tonight and runs at 00:xx UTC only', async () => {
    const u = service();
    const row = await u.start({ kind: 'update', when: 'tonight', forceDevices: true });
    expect(row.status).toBe('scheduled');
    await u.runScheduled(14);
    expect(hookCalls).toBe(0);
    await u.runScheduled(0);
    expect(hookCalls).toBe(1);
    expect((await u.active())?.status).toBe('building');
  });

  it('a failed trigger is recorded with the reason', async () => {
    settings = validate({ deployHookUrl: 'https://nope.example/x' }, settings);
    const bad = vi.fn(async () => json({}, 403));
    const u = new Updates({
      db: db as unknown as UpdateDb,
      settings: { get: async () => settings, update: async (p) => (settings = validate(p, settings)) },
      current: async () => version,
      fetcher: bad as unknown as typeof fetch,
      now: () => clock,
    });
    await expect(u.start({ kind: 'redeploy', when: 'now', forceDevices: false })).rejects.toThrow('رفض Cloudflare');
    const [row] = await u.history();
    expect(row.status).toBe('failed');
    expect(await u.active()).toBeNull();
  });
});
