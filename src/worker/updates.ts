// App updates from the admin panel, like a CMS "Updates" page:
// - check GitHub for code newer than the deployed build, with a list of what changed;
// - start an update now or tonight, by a Cloudflare Deploy Hook (rebuild the latest code) or by
//   moving a GitHub release branch that Cloudflare builds (update, or roll back to any version);
// - follow it until the new version is live, then optionally refresh every player's device.
// The deployed version comes from version.json (written at build time), so no Cloudflare API
// token is needed: a different version answering means the update is live.
import type { Settings } from '../server/settingsCore';

/** The deployed build, as version.json describes it (same shape as AppVersion in version.ts). */
interface Version {
  version: string;
  commit: string;
  builtAt: string;
}

/** The part of D1 this module uses (kept small so unit tests can run it on plain SQLite). */
interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface UpdateDb {
  prepare(sql: string): Stmt;
}

export class UpdateError extends Error {}

export interface Change {
  sha: string;
  title: string;
  date: string;
  url: string;
}

export interface UpdateCheck {
  /** Newest commit on the update branch. */
  latest: { sha: string; date: string; title: string } | null;
  /** Commits on the update branch that the deployed build does not have (-1 = unknown). */
  behind: number;
  changes: Change[];
  compareUrl: string;
  checkedAt: number;
  error?: string;
}

export interface UpdateRow {
  id: number;
  kind: 'update' | 'rollback' | 'redeploy';
  status: 'scheduled' | 'building' | 'done' | 'failed' | 'timeout' | 'cancelled';
  method: string;
  from_version: string;
  from_commit: string;
  target_commit: string;
  to_version: string;
  title: string;
  force_devices: number;
  note: string;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

/** A build that has not shown up after this long is reported as timed out. */
export const BUILD_TIMEOUT_MS = 30 * 60_000;
const CHECK_CACHE_MS = 10 * 60_000;
const SHA_RE = /^[0-9a-f]{7,40}$/i;

/* ---------------- GitHub ---------------- */

interface GhCommit {
  sha: string;
  html_url: string;
  commit: { message: string; committer?: { date?: string }; author?: { date?: string } };
  parents?: unknown[];
}

export class GitHub {
  constructor(
    private repo: string,
    private token: string,
    private fetcher: typeof fetch = fetch,
    private apiBase = 'https://api.github.com',
  ) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<{ status: number; data: T | null }> {
    let res: Response;
    try {
      res = await this.fetcher(`${this.apiBase}/repos/${this.repo}${path}`, {
        ...init,
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'albox-updater',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new UpdateError('تعذّر الوصول إلى GitHub، حاول بعد قليل');
    }
    const data = (await res.json().catch(() => null)) as T | null;
    if (res.ok || res.status === 404 || res.status === 422) return { status: res.status, data };
    if (res.status === 401) throw new UpdateError('رمز GitHub غير صالح أو منتهي، أنشئ رمزاً جديداً');
    if (res.status === 403 || res.status === 429) {
      const msg = String((data as { message?: string } | null)?.message ?? '');
      if (/rate limit/i.test(msg)) throw new UpdateError('تجاوزت حد طلبات GitHub المجاني، حاول بعد ساعة أو أضف رمز GitHub');
      throw new UpdateError('رمز GitHub لا يملك الصلاحية المطلوبة (Contents: Read and write على المستودع)');
    }
    throw new UpdateError(`ردّ GitHub بخطأ (${res.status})`);
  }

  private notFound(): never {
    throw new UpdateError('المستودع أو الفرع غير موجود (وإن كان المستودع خاصاً فأضف رمز GitHub)');
  }

  async latest(branch: string): Promise<{ sha: string; date: string; title: string }> {
    const r = await this.req<GhCommit>(`/commits/${encodeURIComponent(branch)}`);
    if (r.status !== 200 || !r.data) this.notFound();
    return { sha: r.data.sha, date: commitDate(r.data), title: changeTitle(r.data.commit.message) };
  }

  /** Commits in `head` that `base` lacks (oldest first, as GitHub returns them). */
  async compare(base: string, head: string): Promise<{ aheadBy: number; commits: GhCommit[]; url: string } | null> {
    const r = await this.req<{ ahead_by: number; commits: GhCommit[]; html_url: string }>(`/compare/${base}...${encodeURIComponent(head)}`);
    if (r.status === 404) return null; // base commit unknown to this repository
    if (r.status !== 200 || !r.data) this.notFound();
    return { aheadBy: r.data.ahead_by, commits: r.data.commits ?? [], url: r.data.html_url };
  }

  async getRef(branch: string): Promise<string | null> {
    const r = await this.req<{ object: { sha: string } }>(`/git/ref/heads/${encodeURIComponent(branch)}`);
    return r.status === 200 && r.data ? r.data.object.sha : null;
  }

  /** Point `branch` at `sha` (creating the branch if needed). Force, so rolling back works. */
  async setRef(branch: string, sha: string): Promise<void> {
    const upd = await this.req(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha, force: true }) });
    if (upd.status === 200) return;
    const created = await this.req(`/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }) });
    if (created.status !== 201 && created.status !== 200) {
      throw new UpdateError(`تعذّر تحديث الفرع ${branch} على GitHub (${created.status})`);
    }
  }
}

const commitDate = (c: GhCommit) => c.commit.committer?.date ?? c.commit.author?.date ?? '';

/** A readable line for a commit: the pull-request title for merges, else the first line. */
export function changeTitle(message: string): string {
  const lines = message.split('\n').map((l) => l.trim());
  if (/^Merge pull request #\d+/.test(lines[0])) return lines.find((l, i) => i > 0 && l) ?? lines[0];
  return lines[0];
}

/** What changed, newest first: pull-request titles when there are merges, else every commit. */
export function changesFrom(commits: GhCommit[]): Change[] {
  const merges = commits.filter((c) => /^Merge pull request #\d+/.test(c.commit.message));
  const pick = merges.length ? merges : commits.filter((c) => !/^Merge (branch|remote)/.test(c.commit.message));
  return pick
    .map((c) => ({ sha: c.sha, title: changeTitle(c.commit.message).slice(0, 200), date: commitDate(c), url: c.html_url }))
    .reverse()
    .slice(0, 30);
}

/* ---------------- The update service ---------------- */

interface Deps {
  db: UpdateDb;
  settings: { get(): Promise<Settings>; update(p: Record<string, unknown>): Promise<Settings> };
  current: () => Promise<Version>;
  fetcher?: typeof fetch;
  /** Tests only: a stand-in for api.github.com. */
  githubApiBase?: string;
  now?: () => number;
}

let checkCache: { key: string; at: number; value: UpdateCheck } | null = null;
let lastSettle = 0;

export class Updates {
  private fetcher: typeof fetch;
  private now: () => number;
  constructor(private d: Deps) {
    this.fetcher = d.fetcher ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    this.now = d.now ?? Date.now;
  }

  private github(s: Settings) {
    return new GitHub(s.updateRepo, s.githubToken, this.fetcher, this.d.githubApiBase);
  }

  /** Is newer code waiting on GitHub? Cached for 10 minutes. */
  async check(force = false): Promise<UpdateCheck> {
    const [s, cur] = await Promise.all([this.d.settings.get(), this.d.current()]);
    const key = `${s.updateRepo}|${s.updateBranch}|${cur.commit}|${s.githubToken ? 1 : 0}`;
    if (!force && checkCache && checkCache.key === key && this.now() - checkCache.at < CHECK_CACHE_MS) return checkCache.value;
    const repoUrl = `https://github.com/${s.updateRepo}`;
    let value: UpdateCheck;
    try {
      const gh = this.github(s);
      const latest = await gh.latest(s.updateBranch);
      let behind = -1;
      let changes: Change[] = [];
      let compareUrl = `${repoUrl}/commits/${s.updateBranch}`;
      if (SHA_RE.test(cur.commit)) {
        if (latest.sha.startsWith(cur.commit) || cur.commit.startsWith(latest.sha)) behind = 0;
        else {
          const cmp = await gh.compare(cur.commit, s.updateBranch);
          if (cmp) {
            behind = cmp.aheadBy;
            changes = changesFrom(cmp.commits);
            if (/^https:\/\/github\.com\//.test(cmp.url ?? '')) compareUrl = cmp.url;
          }
        }
      }
      value = { latest, behind, changes, compareUrl, checkedAt: this.now() };
    } catch (err) {
      if (!(err instanceof UpdateError)) throw err;
      value = { latest: null, behind: -1, changes: [], compareUrl: repoUrl, checkedAt: this.now(), error: err.message };
    }
    checkCache = { key, at: this.now(), value };
    return value;
  }

  history(limit = 15) {
    return this.d.db.prepare('SELECT * FROM update_log ORDER BY id DESC LIMIT ?').bind(limit).all<UpdateRow>().then((r: { results: UpdateRow[] }) => r.results);
  }

  active() {
    return this.d.db.prepare("SELECT * FROM update_log WHERE status IN ('building', 'scheduled') ORDER BY id DESC LIMIT 1").first<UpdateRow>();
  }

  /** Start (or schedule) an update, a roll-back to `target`, or a rebuild of the current code. */
  async start(o: { kind: UpdateRow['kind']; when: 'now' | 'tonight'; forceDevices: boolean; target?: string }): Promise<UpdateRow> {
    await this.settle(true);
    if (await this.active()) throw new UpdateError('يوجد تحديث جارٍ أو مجدول. انتظر انتهاءه أو ألغِ المجدول');
    const [s, cur] = await Promise.all([this.d.settings.get(), this.d.current()]);
    let target = '';
    let title = '';
    if (s.updateMethod === 'github') {
      if (!s.githubToken) throw new UpdateError('أضف رمز GitHub أولاً من «طريقة التحديث»');
      if (o.kind === 'update') {
        const latest = await this.github(s).latest(s.updateBranch);
        target = latest.sha;
        title = latest.title;
      } else if (o.kind === 'rollback') {
        if (!o.target || !SHA_RE.test(o.target)) throw new UpdateError('اختر النسخة التي تريد الرجوع إليها');
        target = o.target;
        title = 'رجوع لنسخة سابقة';
      } else {
        if (!s.deployHookUrl) throw new UpdateError('إعادة البناء تحتاج رابط Deploy Hook');
      }
    } else {
      if (!s.deployHookUrl) throw new UpdateError('أضف رابط Deploy Hook أولاً من «طريقة التحديث»');
      if (o.kind === 'rollback') throw new UpdateError('الرجوع لنسخة سابقة يحتاج طريقة «فرع النشر على GitHub»، أو من لوحة Cloudflare ← Deployments');
    }
    const res = await this.d.db
      .prepare(
        `INSERT INTO update_log (kind, status, method, from_version, from_commit, target_commit, title, force_devices, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(o.kind, o.when === 'tonight' ? 'scheduled' : 'building', target ? 'github' : 'hook', cur.version, cur.commit, target, title, o.forceDevices ? 1 : 0, this.now())
      .first<UpdateRow>();
    if (!res) throw new UpdateError('تعذّر حفظ طلب التحديث');
    if (o.when === 'now') await this.execute(res, s);
    return (await this.d.db.prepare('SELECT * FROM update_log WHERE id = ?').bind(res.id).first<UpdateRow>()) ?? res;
  }

  /** Ask Cloudflare (hook) or GitHub (release branch) to build. Marks the row building or failed. */
  private async execute(row: UpdateRow, s: Settings): Promise<void> {
    try {
      if (row.method === 'github') {
        const gh = this.github(s);
        const release = await gh.getRef(s.releaseBranch);
        if (release && release.startsWith(row.target_commit)) {
          // Already pointing there: a push would not happen, so rebuild with the hook if there is one.
          if (!s.deployHookUrl) throw new UpdateError(`الفرع ${s.releaseBranch} على هذه النسخة مسبقاً. أضف Deploy Hook لإعادة البناء`);
          await this.hook(s.deployHookUrl);
        } else {
          await gh.setRef(s.releaseBranch, row.target_commit);
        }
      } else {
        await this.hook(s.deployHookUrl);
      }
      await this.d.db.prepare("UPDATE update_log SET status = 'building', started_at = ? WHERE id = ?").bind(this.now(), row.id).run();
    } catch (err) {
      const note = err instanceof UpdateError ? err.message : 'خطأ غير متوقع أثناء بدء التحديث';
      if (!(err instanceof UpdateError)) console.error('update start failed', err);
      await this.d.db.prepare("UPDATE update_log SET status = 'failed', note = ?, finished_at = ? WHERE id = ?").bind(note, this.now(), row.id).run();
      throw new UpdateError(note);
    }
  }

  private async hook(url: string) {
    let res: Response;
    try {
      res = await this.fetcher(url, { method: 'POST' });
    } catch {
      throw new UpdateError('تعذّر الوصول لرابط Deploy Hook');
    }
    if (!res.ok) throw new UpdateError(`رفض Cloudflare طلب البناء (${res.status}). تأكد من رابط Deploy Hook`);
  }

  /** GitHub method, first time: create the release branch on the deployed commit (no build expected). */
  async initRelease(): Promise<{ branch: string; sha: string; existed: boolean }> {
    const [s, cur] = await Promise.all([this.d.settings.get(), this.d.current()]);
    if (!s.githubToken) throw new UpdateError('أضف رمز GitHub أولاً');
    const gh = this.github(s);
    const existing = await gh.getRef(s.releaseBranch);
    if (existing) return { branch: s.releaseBranch, sha: existing, existed: true };
    const sha = SHA_RE.test(cur.commit) ? cur.commit : (await gh.latest(s.updateBranch)).sha;
    await gh.setRef(s.releaseBranch, sha);
    return { branch: s.releaseBranch, sha, existed: false };
  }

  async cancelScheduled(): Promise<boolean> {
    const r = await this.d.db.prepare("UPDATE update_log SET status = 'cancelled', finished_at = ? WHERE status = 'scheduled'").bind(this.now()).run();
    return r.meta.changes > 0;
  }

  /**
   * Finish builds whose new version is live (and refresh devices if asked), or time them out.
   * Cheap and throttled: called from the admin panel, from players' periodic config check and from cron.
   */
  async settle(force = false): Promise<void> {
    if (!force && this.now() - lastSettle < 20_000) return;
    lastSettle = this.now();
    const row = await this.d.db.prepare("SELECT * FROM update_log WHERE status = 'building' ORDER BY id DESC LIMIT 1").first<UpdateRow>();
    if (!row) return;
    const cur = await this.d.current();
    if (cur.version !== 'dev' && cur.version !== row.from_version) {
      await this.d.db
        .prepare("UPDATE update_log SET status = 'done', to_version = ?, finished_at = ? WHERE id = ? AND status = 'building'")
        .bind(cur.version, this.now(), row.id)
        .run();
      if (row.force_devices) await this.d.settings.update({ forceUpdateVersion: cur.version });
      checkCache = null;
      return;
    }
    if (row.started_at && this.now() - row.started_at > BUILD_TIMEOUT_MS) {
      await this.d.db
        .prepare("UPDATE update_log SET status = 'timeout', note = ?, finished_at = ? WHERE id = ? AND status = 'building'")
        .bind('لم تظهر النسخة الجديدة خلال ٣٠ دقيقة. افحص سجل البناء في Cloudflare (Workers ← thebox ← Deployments)', this.now(), row.id)
        .run();
    }
  }

  /** Cron: start an update scheduled for tonight (3 AM Riyadh = 00:xx UTC). */
  async runScheduled(utcHour: number): Promise<void> {
    await this.settle(true);
    if (utcHour !== 0) return;
    const row = await this.d.db.prepare("SELECT * FROM update_log WHERE status = 'scheduled' ORDER BY id DESC LIMIT 1").first<UpdateRow>();
    if (!row) return;
    const s = await this.d.settings.get();
    // A scheduled update takes the newest code at run time, not at the time it was scheduled.
    if (row.kind === 'update' && row.method === 'github') {
      try {
        const latest = await this.github(s).latest(s.updateBranch);
        await this.d.db.prepare('UPDATE update_log SET target_commit = ?, title = ? WHERE id = ?').bind(latest.sha, latest.title, row.id).run();
        row.target_commit = latest.sha;
      } catch (err) {
        console.error('scheduled update: could not read the latest commit', err);
      }
    }
    await this.execute(row, s).catch((err) => console.error('scheduled update failed', err instanceof Error ? err.message : err));
  }
}
