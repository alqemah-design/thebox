// Build the artists section's built-in list from Wikidata:
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/wikidata/artists.ts <cache-dir> [--write]
// Picks the best-known singers, actors and comedians (most Wikipedia articles) of each Arab country,
// and the best-known international ones that have an Arabic name, then turns their Wikidata record
// into the game's facts (artists.ts): gender, birth and death, country, professions, the year they
// started, and whether they were in a band. Prints a summary; --write saves content/artists/artists.json
// (names and professions of the best known are worth a look before shipping: Wikidata sometimes lists
// side jobs as professions).
import { writeFileSync } from 'node:fs';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { COUNTRIES, cleanArtistFacts, type ArtistFacts, type Role } from '../../src/shared/artists';
import { yearOf } from '../../src/shared/wikidata';
import { makeClient } from './wd';

const cacheDir = process.argv[2] ?? '.wikidata-cache';
const write = process.argv.includes('--write');
const wd = makeClient(cacheDir);
const log = (...a: unknown[]) => console.error(...a);

/** Wikidata professions → the game's. */
const ROLE_OF: Record<string, Role> = {
  Q177220: 'singer', Q488205: 'singer', Q2252262: 'singer', Q2643890: 'singer', Q1259917: 'singer',
  Q33999: 'actor', Q10800557: 'actor', Q10798782: 'actor', Q2259451: 'actor',
  Q245068: 'comedian', Q18545066: 'comedian',
  Q947873: 'presenter', Q13590141: 'presenter',
  Q36834: 'composer',
};
const OCCUPATIONS = ['Q177220', 'Q488205', 'Q2252262', 'Q33999', 'Q10800557', 'Q10798782', 'Q245068', 'Q18545066'];
/** How many of each Arab country (the game is played mostly in the Gulf). */
const QUOTA: Record<string, number> = {
  sa: 26, kw: 16, ae: 8, qa: 4, bh: 5, om: 3, ye: 2, iq: 12, sy: 12, lb: 16, jo: 4, ps: 3, eg: 32, sd: 2, ly: 1, tn: 5, dz: 5, ma: 8,
};
const WORLD = 100;
const BAND_TYPES = new Set(['Q215380', 'Q5741069', 'Q2088357', 'Q216337', 'Q641066', 'Q9212979', 'Q1062083']);

const values = (ids: string[]) => ids.map((q) => `wd:${q}`).join(' ');

async function topOf(countryQids: string[], limit: number, minLinks: number): Promise<{ q: string; links: number }[]> {
  const rows = await wd.sparql(`
    SELECT ?p (MAX(?l) AS ?links) WHERE {
      VALUES ?c { ${values(countryQids)} }
      VALUES ?occ { ${values(OCCUPATIONS)} }
      ?p wdt:P27 ?c; wdt:P106 ?occ; wdt:P31 wd:Q5; wikibase:sitelinks ?l.
      ?art schema:about ?p; schema:isPartOf <https://ar.wikipedia.org/>.
      FILTER(?l >= ${minLinks})
    } GROUP BY ?p ORDER BY DESC(?links) LIMIT ${limit}`);
  return rows.map((r) => ({ q: r.p, links: Number(r.links) }));
}

// 1. Candidates: per Arab country, and the world (any country in the table that is not Arab).
const picked = new Map<string, { links: number; country: string }>();
for (const [id, n] of Object.entries(QUOTA)) {
  const c = COUNTRIES[id];
  const rows = await topOf([c.qid, ...(c.qids ?? [])], n * 3, 3);
  log(`${id}: ${rows.length} candidates`);
  for (const r of rows) if (!picked.has(r.q)) picked.set(r.q, { links: r.links, country: id });
}
const worldIds = Object.entries(COUNTRIES).filter(([, c]) => !c.region);
// One query per country (one query for all of them is too heavy for the query service).
let worldCount = 0;
for (const [id, c] of worldIds) {
  const rows = await topOf([c.qid, ...(c.qids ?? [])], 30, 60);
  worldCount += rows.length;
  log(`${id}: ${rows.length} world candidates`);
  for (const r of rows) if (!picked.has(r.q)) picked.set(r.q, { links: r.links, country: '' });
}
log(`world: ${worldCount} candidates`);

// 2. Their records.
const people = await wd.entities([...picked.keys()], { props: ['P21', 'P569', 'P570', 'P27', 'P106', 'P2031', 'P463', 'P31'] });
const groupIds = [...new Set(Object.values(people).flatMap((p) => (p?.claims.P463 ?? []).map((c) => c.v)))];
const groups = await wd.entities(groupIds, { props: ['P31'], labels: false });
const isBand = (q: string) => (groups[q]?.claims.P31 ?? []).some((c) => BAND_TYPES.has(c.v));

const countryOf = (qid: string) => Object.entries(COUNTRIES).find(([, c]) => c.qid === qid || c.qids?.includes(qid))?.[0];

interface Built { id: string; name: string; aliases: string[]; facts: ArtistFacts; links: number; arab: boolean }
const built: Built[] = [];
const skipped: string[] = [];
for (const [q, meta] of picked) {
  const p = people[q];
  if (!p?.ar) { skipped.push(`${q}: no Arabic name`); continue; }
  const name = p.ar.replace(/\s*\(.*?\)\s*/g, '').trim();
  const gender = p.claims.P21?.[0]?.v === 'Q6581072' ? 'f' : p.claims.P21?.[0]?.v === 'Q6581097' ? 'm' : null;
  const born = yearOf(p.claims.P569?.[0]?.v);
  const died = yearOf(p.claims.P570?.[0]?.v);
  // The country: the one it was picked for, or (world) the first citizenship in the table.
  const country = meta.country || (p.claims.P27 ?? []).map((c) => countryOf(c.v)).find((c) => c && !COUNTRIES[c].region);
  const roles = [...new Set((p.claims.P106 ?? []).map((c) => ROLE_OF[c.v]).filter(Boolean))] as Role[];
  const start = yearOf(p.claims.P2031?.[0]?.v);
  const band = (p.claims.P463 ?? []).some((c) => isBand(c.v));
  const facts = cleanArtistFacts({ born, died, gender, country, roles, start, band, qid: q });
  if (!facts) { skipped.push(`${q} ${name}: facts incomplete (${JSON.stringify({ born, gender, country, roles })})`); continue; }
  const aliases = [...new Set([...p.arAliases.filter((a) => a.length <= 40 && !/[()]/.test(a)), ...(facts.country && !COUNTRIES[facts.country].region && p.en ? [p.en] : [])])]
    .filter((a) => normalizeArabic(a) !== normalizeArabic(name)).slice(0, 6);
  built.push({ id: `art_${q.toLowerCase()}`, name, aliases, facts, links: meta.links, arab: !!COUNTRIES[facts.country].region });
}

// 3. Quotas, best known first; a name used twice keeps the better known.
built.sort((a, b) => b.links - a.links);
const taken = new Set<string>();
const perCountry = new Map<string, number>();
let world = 0;
const out: Built[] = [];
for (const b of built) {
  const names = [b.name, ...b.aliases].map(normalizeArabic);
  if (names.some((n) => taken.has(n))) { skipped.push(`${b.name}: name already used`); continue; }
  if (b.arab) {
    const have = perCountry.get(b.facts.country) ?? 0;
    if (have >= (QUOTA[b.facts.country] ?? 0)) continue;
    perCountry.set(b.facts.country, have + 1);
  } else {
    if (world >= WORLD) continue;
    world++;
  }
  // Aliases that are another artist's name are dropped, not the artist.
  b.aliases = b.aliases.filter((a) => !taken.has(normalizeArabic(a)));
  for (const n of [b.name, ...b.aliases]) taken.add(normalizeArabic(n));
  out.push(b);
}

log(`\n${out.length} artists (${out.filter((b) => b.arab).length} Arab, ${world} international); skipped ${skipped.length}`);
log([...perCountry].map(([c, n]) => `${c}:${n}`).join(' '));
const roleCount: Record<string, number> = {};
for (const b of out) for (const r of b.facts.roles) roleCount[r] = (roleCount[r] ?? 0) + 1;
log('roles', roleCount, 'women', out.filter((b) => b.facts.gender === 'f').length, 'dead', out.filter((b) => b.facts.died).length);
for (const b of out.slice(0, 40)) log(`  ${b.name} (${b.facts.country}, ${b.facts.born}${b.facts.died ? `–${b.facts.died}` : ''}) ${b.facts.roles.join('/')}${b.facts.start ? ` from ${b.facts.start}` : ''}${b.facts.band ? ' band' : ''}`);
if (write) {
  const rows = out.map(({ id, name, aliases, facts }) => ({ id, name, aliases, facts }));
  writeFileSync('content/artists/artists.json', `${JSON.stringify(rows, null, 1)}\n`);
  log('wrote content/artists/artists.json');
}
