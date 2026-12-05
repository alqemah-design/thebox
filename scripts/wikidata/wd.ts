// Small Wikidata client for the football data scripts (run on a developer machine, not in the game).
// Every answer is cached on disk, requests are paced and retried politely (Wikimedia asks clients to
// identify themselves, to send one request at a time, and to back off when told to).
// Node's fetch only uses HTTPS_PROXY with NODE_USE_ENV_PROXY=1 (Node >= 22.21).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WdClaim, WdEntity } from '../../src/shared/wikidata';
export { yearOf } from '../../src/shared/wikidata';

export const UA = 'TheBoxGame/1.0 (https://albox.fun; football content tooling)';
const SPARQL = 'https://query.wikidata.org/sparql';
const API = 'https://www.wikidata.org/w/api.php';

export function makeClient(cacheDir: string, { pauseMs = 1500, sparqlPauseMs = 5000, log = console.error } = {}) {
  mkdirSync(cacheDir, { recursive: true });
  const file = (key: string) => join(cacheDir, `${createHash('sha1').update(key).digest('hex')}.json`);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let last = 0;

  async function polite(url: string, init: RequestInit, pause: number): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const wait = last + pause - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let res: Response;
      try {
        res = await fetch(url, { ...init, headers: { 'User-Agent': UA, 'Api-User-Agent': UA, ...((init?.headers as Record<string, string>) ?? {}) } });
      } catch (err) {
        log(`  network error (${(err as Error).message}), retrying`);
        await sleep(5000 * (attempt + 1));
        continue;
      }
      const text = await res.text();
      const busy = res.status === 429 || res.status >= 500 || /too many requests|rate-limit|maxlag/i.test(text.slice(0, 400));
      if (!busy && res.ok) return text;
      const retry = Number(res.headers.get('retry-after')) || 0;
      const ms = Math.max(retry * 1000, 15000 * (attempt + 1));
      log(`  ${res.status} ${busy ? 'busy' : 'error'}: waiting ${Math.round(ms / 1000)}s`);
      if (!busy) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      await sleep(ms);
    }
    throw new Error(`gave up on ${String(url).slice(0, 120)}`);
  }

  /** SPARQL SELECT → rows of { var: value } (entity URIs shortened to Q-ids). */
  async function sparql(query: string): Promise<Record<string, string>[]> {
    const f = file(`sparql:${query}`);
    if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'));
    const text = await polite(SPARQL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
      body: new URLSearchParams({ query }).toString(),
    }, sparqlPauseMs);
    const rows = (JSON.parse(text).results.bindings as Record<string, { type: string; value: string }>[]).map((b) =>
      Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.type === 'uri' ? v.value.replace('http://www.wikidata.org/entity/', '') : v.value])));
    writeFileSync(f, JSON.stringify(rows));
    return rows;
  }

  /**
   * Entities by id (batches of 50), keeping only the given claims and the Arabic/English labels and
   * aliases: a footballer's full record can be 400 KB.
   */
  async function entities(ids: string[], { props = [] as string[], labels = true } = {}): Promise<Record<string, WdEntity | null>> {
    const out: Record<string, WdEntity | null> = {};
    const todo: string[] = [];
    for (const id of new Set(ids)) {
      const f = file(`entity:${id}:${props.join(',')}`);
      if (existsSync(f)) out[id] = JSON.parse(readFileSync(f, 'utf8'));
      else todo.push(id);
    }
    for (let i = 0; i < todo.length; i += 50) {
      const batch = todo.slice(i, i + 50);
      log(`  entities ${i + batch.length}/${todo.length}`);
      const url = `${API}?${new URLSearchParams({
        action: 'wbgetentities', ids: batch.join('|'), format: 'json', maxlag: '5',
        props: ['claims', ...(labels ? ['labels', 'aliases'] : [])].join('|'), languages: 'ar|en',
      })}`;
      const data = JSON.parse(await polite(url, {}, pauseMs));
      for (const id of batch) {
        const e = data.entities?.[id];
        const slim = slimEntity(e, props);
        out[id] = slim;
        writeFileSync(file(`entity:${id}:${props.join(',')}`), JSON.stringify(slim));
      }
    }
    return out;
  }

  return { sparql, entities };
}

/** Keep what the scripts read: labels, aliases and the asked claims (value + dates). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function slimEntity(e: any, props: string[]): WdEntity | null {
  if (!e || e.missing !== undefined) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const val = (snak: any): string | null => {
    const v = snak?.datavalue?.value;
    if (!v) return null;
    if (v.id) return v.id;
    if (v.time) return v.time;
    return typeof v === 'string' ? v : null;
  };
  const claims: Record<string, WdClaim[]> = {};
  for (const p of props) {
    const list = e.claims?.[p];
    if (!list) continue;
    claims[p] = list
      .filter((c: { rank: string }) => c.rank !== 'deprecated')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((c: any) => ({
        v: val(c.mainsnak) as string,
        rank: c.rank,
        start: val(c.qualifiers?.P580?.[0]) ?? undefined,
        end: val(c.qualifiers?.P582?.[0]) ?? undefined,
      }))
      .filter((c: WdClaim) => c.v);
  }
  return {
    id: e.id,
    ar: e.labels?.ar?.value,
    en: e.labels?.en?.value,
    arAliases: (e.aliases?.ar ?? []).map((a: { value: string }) => a.value),
    enAliases: (e.aliases?.en ?? []).map((a: { value: string }) => a.value),
    claims,
  };
}
