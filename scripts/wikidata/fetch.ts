// Download what the football list needs from Wikidata into a cache folder (step 1 of 2; build.ts
// turns it into players). Run on a developer machine, never in the game:
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/wikidata/fetch.ts <cache-dir>
// It fetches: the best-known footballers of each group (by the number of Wikipedia languages that
// have an article on them), the Wikidata item of every player already in the game, then every
// player's facts, clubs and tournaments. Answers are cached, so a second run only fetches what is new.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import playersJson from '../../content/football/players.json';
import { LEAGUES, NATIONS } from '../../src/shared/football';
import { CLUB_COMPETITIONS } from '../../src/shared/wikidata';
import { makeClient, yearOf } from './wd';

const cacheDir = process.argv[2] ?? '.wikidata-cache';
const wd = makeClient(cacheDir);
const log = (...a: unknown[]) => console.error(...a);

const FOOTBALLER = 'Q937857';
const nationQids = (codes: string[]) => codes.flatMap((c) => [NATIONS[c].qid, ...(NATIONS[c].qids ?? [])]);
const arabCodes = Object.keys(NATIONS).filter((c) => NATIONS[c].arab && c !== 'sa');
const worldCodes = Object.keys(NATIONS).filter((c) => !NATIONS[c].arab);
// [codes, how many, fewest Wikipedia languages]: Saudi players have fewer articles abroad.
const GROUPS: Record<string, [string[], number, number]> = {
  saudi: [['sa'], 400, 3],
  arab: [arabCodes, 350, 6],
  world: [worldCodes, 900, 35],
};

interface Row { [k: string]: string }

async function candidates() {
  const out: Record<string, Row[]> = {};
  for (const [group, [codes, limit, minLinks]] of Object.entries(GROUPS)) {
    log(`candidates: ${group}`);
    // Light queries only (the service stops queries after 60 s): names and dates come later with
    // each player's record. Nations in small batches, then the best known overall.
    const rows: Row[] = [];
    const qids = nationQids(codes);
    for (let i = 0; i < qids.length; i += 6) {
      rows.push(...(await wd.sparql(`
        SELECT ?p ?links ?nat WHERE {
          VALUES ?nat { ${qids.slice(i, i + 6).map((q) => `wd:${q}`).join(' ')} }
          ?p wdt:P1532 ?nat; wikibase:sitelinks ?links.
          FILTER(?links >= ${minLinks})
          ?p wdt:P106 wd:${FOOTBALLER}.
        } ORDER BY DESC(?links) LIMIT ${limit}`)));
    }
    const best = new Map<string, Row>();
    for (const r of rows) if (!best.has(r.p) || Number(r.links) > Number(best.get(r.p)!.links)) best.set(r.p, r);
    out[group] = [...best.values()].sort((a, b) => Number(b.links) - Number(a.links)).slice(0, limit);
    log(`  ${out[group].length}`);
  }
  return out;
}

/** The Wikidata item of each player already in the game: same Arabic name (or alias) and birth year. */
async function existing() {
  const players = playersJson as { id: string; name: string; aliases: string[]; facts: { born: number } }[];
  const names = [...new Set(players.flatMap((p) => [p.name, ...p.aliases]).filter((n) => /[؀-ۿ]/.test(n)))];
  const rows: Row[] = [];
  for (let i = 0; i < names.length; i += 150) {
    log(`existing players: names ${i}…`);
    rows.push(...(await wd.sparql(`
      SELECT ?p ?name ?links ?born WHERE {
        VALUES ?name { ${names.slice(i, i + 150).map((n) => `"${n.replace(/"/g, '')}"@ar`).join(' ')} }
        { ?p rdfs:label ?name } UNION { ?p skos:altLabel ?name }
        ?p wdt:P106 wd:${FOOTBALLER}; wikibase:sitelinks ?links.
        OPTIONAL { ?p wdt:P569 ?born }
      }`)));
  }
  const found: Record<string, { qid: string; how: string }> = {};
  for (const p of players) {
    const byName = (list: string[]) =>
      rows.filter((r) => list.includes(r.name) && yearOf(r.born) === p.facts.born).sort((a, b) => Number(b.links) - Number(a.links))[0];
    const hit = byName([p.name]) ?? byName(p.aliases);
    if (hit) found[p.id] = { qid: hit.p, how: hit.name === p.name ? 'name' : `alias ${hit.name}` };
  }
  log(`  matched ${Object.keys(found).length}/${players.length}`);
  return found;
}

const PLAYER_PROPS = ['P569', 'P570', 'P1532', 'P27', 'P413', 'P552', 'P166', 'P1344', 'P54'];
const TEAM_PROPS = ['P31', 'P118', 'P17'];
const EVENT_PROPS = ['P31', 'P3450', 'P361', 'P1346'];

const cand = await candidates();
const known = await existing();
const playerIds = [...new Set([...Object.values(cand).flat().map((r) => r.p), ...Object.values(known).map((k) => k.qid)])];
log(`players: ${playerIds.length}`);
const players = await wd.entities(playerIds, { props: PLAYER_PROPS });
const teamIds = [...new Set(Object.values(players).flatMap((p) => (p?.claims.P54 ?? []).map((c) => c.v)))];
log(`teams: ${teamIds.length}`);
const teams = await wd.entities(teamIds, { props: TEAM_PROPS });
const eventIds = [...new Set(Object.values(players).flatMap((p) => (p?.claims.P1344 ?? []).map((c) => c.v)))];
log(`events: ${eventIds.length}`);
const events = await wd.entities(eventIds, { props: EVENT_PROPS });
const leagueIds = [...new Set(Object.values(teams).flatMap((t) => (t?.claims.P118 ?? []).map((c) => c.v)))];
log(`leagues: ${leagueIds.length}`);
const leagues = await wd.entities(leagueIds, { props: ['P31', 'P17'] });

// Who won each season of the club competitions and of the game's leagues (top flight), to know
// the club trophies of a player who was at the club that season (see build.ts).
log('season winners');
const seasons = await wd.sparql(`
  SELECT ?season ?comp ?winner ?start ?end ?point ?label WHERE {
    VALUES ?comp { ${[...Object.keys(CLUB_COMPETITIONS), ...Object.values(LEAGUES).map((l) => l.qids?.[0]).filter(Boolean), 'Q754839'].map((q) => `wd:${q}`).join(' ')} }
    ?season wdt:P3450 ?comp; wdt:P1346 ?winner.
    OPTIONAL { ?season wdt:P580 ?start } OPTIONAL { ?season wdt:P582 ?end } OPTIONAL { ?season wdt:P585 ?point }
    OPTIONAL { ?season rdfs:label ?label FILTER(LANG(?label) = "en") }
  }`);
log(`  ${seasons.length}`);

writeFileSync(join(cacheDir, 'raw.json'), JSON.stringify({ fetched: new Date().toISOString(), candidates: cand, existing: known, players, teams, events, leagues, seasons }));
log('done: raw.json');
