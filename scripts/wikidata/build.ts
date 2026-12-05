// Turn the Wikidata download (fetch.ts) into the game's player facts (step 2 of 2):
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/wikidata/build.ts <cache-dir> [--tables] [--check]
// Writes client/public/football-pool.json: well-known players not in the game yet, with their facts
// in the game's terms, for the admin panel to add. --tables prints the Wikidata items matching the
// game's clubs and leagues (to keep football.ts up to date); --check compares the players already
// in the game with Wikidata.
//
// From Wikidata: Arabic name and other names, birth and death, national team, positions, stronger
// foot, clubs with dates (current club = the open spell that started last), leagues, World Cup
// appearances, national-team trophies (tournaments played × their winner), Ballon d'Or and Golden
// Shoe, and club competitions won (inferred: at the club in the season it won).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import playersJson from '../../content/football/players.json';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { CLUBS, LEAGUES, NATIONS, cleanFacts, playerGroup, type AwardId, type LeagueId, type PlayerFacts, type Pos } from '../../src/shared/football';
import { CLUB_COMPETITIONS, clubName, clubOfQid, clubSpells, clubTitles, isClub, leagueOfQid, leagueOfTeam, nationOfQid, seasonYears, seniorNation, yearOf, type SeasonWin, type WdEntity } from '../../src/shared/wikidata';
import { makeClient } from './wd';

const cacheDir = process.argv[2] ?? '.wikidata-cache';
const flags = new Set(process.argv.slice(3));
const wd = makeClient(cacheDir);
const log = (...a: unknown[]) => console.error(...a);
const raw = JSON.parse(readFileSync(join(cacheDir, 'raw.json'), 'utf8')) as {
  fetched: string;
  candidates: Record<string, { p: string; links: string }[]>;
  existing: Record<string, { qid: string; how: string }>;
  players: Record<string, WdEntity | null>;
  teams: Record<string, WdEntity | null>;
  events: Record<string, WdEntity | null>;
  leagues: Record<string, WdEntity | null>;
  seasons?: { comp: string; winner: string; start?: string; end?: string; point?: string; label?: string }[];
};
const NOW = new Date(raw.fetched);
// Season winners (club competitions and top-flight leagues), with their years.
const WINS: SeasonWin[] = (raw.seasons ?? []).flatMap((r) => {
  const y = seasonYears(r);
  return y ? [{ comp: r.comp, winner: r.winner, ...y }] : [];
});
const YEAR = NOW.getUTCFullYear();
const { players, teams, events } = raw;

/* ---------------- The game's tables ↔ Wikidata ---------------- */

if (flags.has('--tables')) {
  // Clubs: Wikidata teams whose Arabic or English name is the club's name or nickname.
  const norm = (s: string) => normalizeArabic(s.replace(/^(نادي|فريق)\s+/, ''));
  const byName = new Map<string, WdEntity[]>();
  for (const t of Object.values(teams)) {
    if (!t || !isClub(t)) continue;
    for (const n of [t.ar, t.en, ...t.arAliases].filter(Boolean) as string[]) {
      const k = norm(n);
      byName.set(k, [...(byName.get(k) ?? []), t]);
    }
  }
  const memberCount = new Map<string, number>();
  for (const p of Object.values(players)) for (const c of p?.claims.P54 ?? []) memberCount.set(c.v, (memberCount.get(c.v) ?? 0) + 1);
  for (const [id, c] of Object.entries(CLUBS)) {
    const hits = [...new Set([c.name, ...(c.also ?? [])].flatMap((n) => byName.get(norm(n)) ?? []))]
      .sort((a, b) => (memberCount.get(b.id) ?? 0) - (memberCount.get(a.id) ?? 0));
    console.log(`club ${id} (${c.name}) ${c.qid ?? '-'}: ${hits.slice(0, 3).map((t) => `${t.id} ${t.ar ?? ''}/${t.en ?? ''} [${memberCount.get(t.id) ?? 0}] lg=${(t.claims.P118 ?? []).map((x) => x.v).join(',')}`).join(' | ')}`);
  }
  // Leagues: the «league» statements of each league's clubs.
  for (const [lid, l] of Object.entries(LEAGUES)) {
    const count = new Map<string, number>();
    for (const [cid, c] of Object.entries(CLUBS)) {
      if (c.league !== lid || !c.qid) continue;
      for (const s of teams[c.qid]?.claims.P118 ?? []) count.set(s.v, (count.get(s.v) ?? 0) + 1);
      void cid;
    }
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    console.log(`league ${lid} (${l.name}) ${JSON.stringify(l.qids ?? [])}: ${top.map(([q, n]) => `${q} ${raw.leagues[q]?.ar ?? ''}/${raw.leagues[q]?.en ?? ''} x${n}`).join(' | ')}`);
  }
  // Leagues of the clubs players were at that are not in the table, by number of players.
  const missing = new Map<string, number>();
  for (const p of Object.values(players)) {
    for (const c of p?.claims.P54 ?? []) {
      const t = teams[c.v];
      if (!isClub(t) || leagueOfTeam(t)) continue;
      for (const s of t!.claims.P118 ?? []) missing.set(s.v, (missing.get(s.v) ?? 0) + 1);
    }
  }
  console.log('leagues not in the table:');
  for (const [q, n] of [...missing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${q} ${raw.leagues[q]?.ar ?? ''}/${raw.leagues[q]?.en ?? ''} x${n}`);
  process.exit(0);
}

/* ---------------- Labels of positions, feet, awards and competitions ---------------- */

const ids = (prop: string) => [...new Set(Object.values(players).flatMap((p) => (p?.claims[prop] ?? []).map((c) => c.v)))];
const posLabels = await wd.entities(ids('P413'), { props: [] });
const footLabels = await wd.entities(ids('P552'), { props: [] });
const awardLabels = await wd.entities(ids('P166'), { props: [] });
const competitionIds = [...new Set(Object.values(events).flatMap((e) => [...(e?.claims.P3450 ?? []), ...(e?.claims.P31 ?? [])].map((c) => c.v)))];
const competitions = await wd.entities(competitionIds, { props: [] });
// Occupations (football manager → «became a coach»), fetched on their own: the download kept only
// the claims listed in fetch.ts.
const MANAGER = new Set(['Q628099', 'Q41583']);
const occupations = await wd.entities(Object.keys(players), { props: ['P106'], labels: false });

function positionOf(qid: string): Pos | undefined {
  const l = (posLabels[qid]?.en ?? '').toLowerCase();
  if (!l) return undefined;
  if (/goalkeeper/.test(l)) return 'gk';
  if (/wing-?back|full-?back|centre-?back|center-?back|defender|sweeper|libero|stopper|\bback\b/.test(l)) return 'def';
  if (/winger|wide midfielder|wing forward|outside (left|right|forward)/.test(l)) return 'wing';
  if (/midfield|playmaker|half|regista|mezzala/.test(l)) return 'mid';
  if (/forward|striker|attacker|centre-forward|inside (left|right)|false nine/.test(l)) return 'fw';
  return undefined;
}

const AWARD_BY_LABEL: [RegExp, AwardId][] = [
  [/^ballon d'or( \d{4})?$/i, 'ballon_dor'],
  [/^european golden shoe$/i, 'golden_shoe'],
];

/** The game's trophy for a competition (by its English name). */
const COMPETITION: [RegExp, AwardId | 'wc'][] = [
  [/^fifa world cup$/i, 'world_cup'],
  [/^uefa european (football )?championship$/i, 'euro'],
  [/^copa am[eé]rica$/i, 'copa'],
  [/^africa(n)? cup of nations$/i, 'afcon'],
  [/^afc asian cup$/i, 'asian_cup'],
  [/^(arabian )?gulf cup( of nations)?$/i, 'gulf_cup'],
  [/^fifa club world cup$/i, 'club_wc'],
  [/^uefa champions league$/i, 'ucl'],
  [/^afc champions league( elite)?$/i, 'acl'],
  [/^caf champions league$/i, 'caf_cl'],
];
const competitionOfEvent = (ev: WdEntity | null | undefined): AwardId | undefined => {
  for (const c of [...(ev?.claims.P3450 ?? []), ...(ev?.claims.P31 ?? [])]) {
    const en = competitions[c.v]?.en ?? '';
    const hit = COMPETITION.find(([re]) => re.test(en));
    if (hit) return hit[1] as AwardId;
  }
  return undefined;
};

/* ---------------- One player → facts ---------------- */

interface Built {
  qid: string;
  name: string;
  aliases: string[];
  en?: string;
  facts: PlayerFacts;
  notes: string[];
}

function build(qid: string): Built | null {
  const p = players[qid];
  if (!p?.ar) return null;
  const notes: string[] = [];
  const birth = p.claims.P569 ?? [];
  const born = yearOf((birth.find((c) => c.rank === 'preferred') ?? birth[0])?.v);
  const died = yearOf(p.claims.P570?.[0]?.v);
  if (!born) return null;

  // Nationality: the senior national team they play for, else «country for sport» (preferred
  // first), else citizenship.
  const senior = seniorNation(p, teams);
  // Their national team is not in the game's table: another country they also played for would
  // be misleading (Puskás was Hungarian, not Spanish).
  if (senior.elsewhere) return null;
  const bySport = [...(p.claims.P1532 ?? [])].sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'));
  const nation =
    senior.nation ??
    bySport.map((c) => nationOfQid(c.v)).find(Boolean) ??
    (p.claims.P27 ?? []).map((c) => nationOfQid(c.v)).find(Boolean);
  if (!nation) return null;

  const pos = [...new Set((p.claims.P413 ?? []).map((c) => positionOf(c.v)).filter((x): x is Pos => !!x))];
  if (!pos.length) return null;
  const foot = (p.claims.P552 ?? []).map((c) => (footLabels[c.v]?.en ?? '').toLowerCase()).find((l) => /left|right/.test(l));

  const { spells, current, lastEnd } = clubSpells(p, teams);
  if (!spells.length) return null;
  const clubs: string[] = [];
  const leagues = new Set<LeagueId>();
  for (const s of spells) {
    const t = teams[s.team]!;
    const id = clubOfQid(s.team) ?? clubName(t);
    if (!clubs.includes(id)) clubs.push(id);
    if (!clubOfQid(s.team)) {
      const l = leagueOfTeam(t);
      if (l) leagues.add(l);
    }
  }

  // Retired: died, or every club spell ended (a year ago or more) when they were 33 or older. A
  // young player with no open spell is a gap in Wikidata (Kanno, Rúben Neves), not a retirement;
  // a very old open spell is a gap too, not a 45-year-old still playing.
  // A player who died stopped playing when their last club spell ended (Di Stéfano: 1966, died 2014).
  let retired: number | undefined = died ? (!current && lastEnd && lastEnd <= died ? lastEnd : died) : undefined;
  if (!retired && !current && lastEnd && lastEnd < YEAR && lastEnd - born >= 33) retired = lastEnd;
  // Thirty or more and without a club for two years: retired (Hazard).
  if (!retired && !current && lastEnd && lastEnd <= YEAR - 2 && lastEnd - born >= 30) {
    retired = lastEnd;
    notes.push('سنة الاعتزال تقديرية: راجعها');
  }
  if (!retired && current && YEAR - born >= 42) {
    retired = Math.max(...spells.map((s) => s.end ?? s.start ?? born + 30));
    notes.push('سنة الاعتزال تقديرية: راجعها');
  }
  if (!retired && !current) notes.push('النادي الحالي غير مسجّل في Wikidata: أضفه بنفسك');
  const currentId = !retired && current ? clubOfQid(current) ?? clubName(teams[current]!) : undefined;
  const currentLeague = currentId && !CLUBS[currentId] ? leagueOfTeam(teams[current!]) : undefined;
  if (currentLeague) leagues.delete(currentLeague);

  // Trophies: individual awards, national-team tournaments (played × won by their team), club
  // competitions (played the edition with the winning club).
  const awards = new Set<AwardId>();
  for (const c of p.claims.P166 ?? []) {
    const hit = AWARD_BY_LABEL.find(([re]) => re.test(awardLabels[c.v]?.en ?? ''));
    if (hit) awards.add(hit[1]);
  }
  // A national-team trophy counts when the winner is the team of the nation they play for (not a
  // youth side of another country they once played for); a club one when the winner is one of
  // their clubs.
  const myNationalTeams = new Set(
    (p.claims.P54 ?? []).filter((c) => (teams[c.v]?.claims.P17 ?? []).some((x) => nationOfQid(x.v) === nation) && !isClub(teams[c.v])).map((c) => c.v),
  );
  const myClubs = new Set(spells.map((s) => s.team));
  // Club titles from the seasons their club won while they were there (inferred from the dates).
  const before = awards.size;
  for (const comp of clubTitles(spells, WINS, YEAR)) {
    const award = CLUB_COMPETITIONS[comp] ?? (leagueOfQid(comp) || comp === 'Q754839' ? 'league' : undefined);
    if (award) awards.add(award);
  }
  if (awards.size > before) notes.push('بطولات الأندية مستنتجة من مواسم فوز أنديته: راجعها');
  let wc = false;
  for (const c of p.claims.P1344 ?? []) {
    const ev = events[c.v];
    const comp = competitionOfEvent(ev);
    if (!comp) continue;
    if (comp === 'world_cup') wc = true;
    const club = comp === 'club_wc' || comp === 'ucl' || comp === 'acl' || comp === 'caf_cl';
    if ((ev?.claims.P1346 ?? []).some((w) => (club ? myClubs : myNationalTeams).has(w.v))) awards.add(comp);
  }

  const aliases = [...new Set([...p.arAliases.filter((a) => a.split(/\s+/).length <= 3 && /[؀-ۿ]/.test(a)), ...(p.en ? [p.en] : [])])]
    .filter((a) => normalizeArabic(a) !== normalizeArabic(p.ar!))
    .slice(0, 6);
  const facts = cleanFacts(
    {
      born, nation, pos, foot: foot?.includes('left') ? 'L' : foot?.includes('right') ? 'R' : undefined,
      club: currentId, league: currentLeague, clubs, leagues: [...leagues], awards: [...awards], wc,
      retired, died, qid, coach: (occupations[qid]?.claims.P106 ?? []).some((c) => MANAGER.has(c.v)),
    },
    NOW,
  );
  if (!facts) return null;
  return { qid, name: p.ar, aliases, en: p.en, facts, notes };
}

/* ---------------- The players already in the game, compared with Wikidata ---------------- */

const existing = raw.existing;
if (flags.has('--check')) {
  const ours = playersJson as { id: string; name: string; facts: PlayerFacts }[];
  const label = (c: string) => CLUBS[c]?.name ?? c;
  for (const o of ours) {
    const hit = existing[o.id];
    if (!hit) {
      console.log(`? ${o.name} (${o.id}): not found on Wikidata by Arabic name + birth year`);
      continue;
    }
    const b = build(hit.qid);
    if (!b) {
      console.log(`? ${o.name} (${o.id}) ${hit.qid}: Wikidata record incomplete`);
      continue;
    }
    const diff: string[] = [];
    const f = o.facts, w = b.facts;
    if (f.born !== w.born) diff.push(`born ${f.born}→${w.born}`);
    if (f.nation !== w.nation) diff.push(`nation ${f.nation}→${w.nation}`);
    if (!!f.retired !== !!w.retired) diff.push(`retired ${f.retired ?? 'no'}→${w.retired ?? 'no'}`);
    if (!f.retired && !w.retired && f.club !== w.club) diff.push(`club ${label(f.club ?? '-')}→${label(w.club ?? '-')}`);
    if ((f.died ?? 0) !== (w.died ?? 0)) diff.push(`died ${f.died ?? '-'}→${w.died ?? '-'}`);
    const known = (list: string[]) => list.filter((c) => CLUBS[c]);
    const missingClubs = known(w.clubs).filter((c) => !f.clubs.includes(c));
    const extraClubs = known(f.clubs).filter((c) => !w.clubs.includes(c));
    if (missingClubs.length) diff.push(`+clubs ${missingClubs.map(label).join('،')}`);
    if (extraClubs.length) diff.push(`-clubs ${extraClubs.map(label).join('،')}`);
    for (const a of ['world_cup', 'euro', 'copa', 'afcon', 'asian_cup', 'ballon_dor'] as AwardId[]) {
      if (w.awards?.includes(a) && !f.awards?.includes(a)) diff.push(`+${a}`);
    }
    if (!!w.wc && !f.wc && !f.awards?.includes('world_cup')) diff.push('+wc');
    console.log(`${diff.length ? '≠' : '='} ${o.name} (${o.id}) ${hit.qid}${diff.length ? ': ' + diff.join(' · ') : ''}`);
  }
  process.exit(0);
}

/* ---------------- The list for the admin panel ---------------- */

const inGame = new Set([
  ...Object.values(existing).map((e) => e.qid),
  ...(playersJson as { facts: { qid?: string } }[]).map((p) => p.facts.qid).filter(Boolean),
]);
const linksOf = new Map<string, number>();
for (const rows of Object.values(raw.candidates)) for (const r of rows) linksOf.set(r.p, Math.max(linksOf.get(r.p) ?? 0, Number(r.links)));
const pool: (Built & { links: number; group: string })[] = [];
let skipped = 0;
for (const qid of linksOf.keys()) {
  if (inGame.has(qid)) continue;
  const b = build(qid);
  if (!b) {
    skipped++;
    continue;
  }
  pool.push({ ...b, links: linksOf.get(qid)!, group: playerGroup(b.facts) });
}
pool.sort((a, b) => b.links - a.links);
const count = (g: string) => pool.filter((p) => p.group === g).length;
writeFileSync('client/public/football-pool.json', JSON.stringify({ fetched: raw.fetched.slice(0, 10), source: 'Wikidata (CC0)', players: pool }));
log(`pool: ${pool.length} players (world ${count('world')}, saudi ${count('saudi')}, arab ${count('arab')}), ${skipped} skipped (no Arabic name, position, nation or clubs)`);
void NATIONS;
