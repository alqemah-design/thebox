// Reading footballers from Wikidata: the slim records the scripts and the Worker fetch, and how
// they map onto the game's tables (clubs, leagues, nations). Shared by scripts/wikidata (the player
// list) and the admin panel's live check of one player (src/worker/wikidataCheck.ts).
import { CLUBS, LEAGUES, NATIONS, type LeagueId } from './football';

export interface WdClaim {
  v: string;
  rank?: string;
  /** "+2011-01-01T00:00:00Z" (P580 / P582 qualifiers). */
  start?: string;
  end?: string;
}

export interface WdEntity {
  id: string;
  ar?: string;
  en?: string;
  arAliases: string[];
  enAliases: string[];
  claims: Record<string, WdClaim[]>;
}

/** "+1987-06-24T00:00:00Z" → 1987. */
export const yearOf = (t?: string): number | undefined => (t ? Number(/^[+-]?(\d{1,4})/.exec(t)?.[1]) || undefined : undefined);

/** "Q1234" from a Wikidata URI or id; null when it is not one. */
export const qidOf = (s: string): string | null => /Q\d+$/.exec(s.trim())?.[0] ?? null;

const CLUB_BY_QID = new Map(Object.entries(CLUBS).flatMap(([id, c]) => (c.qid ? [[c.qid, id] as const] : [])));
const LEAGUE_BY_QID = new Map(
  (Object.entries(LEAGUES) as [LeagueId, (typeof LEAGUES)[LeagueId]][]).flatMap(([id, l]) => (l.qids ?? []).map((q) => [q, id] as const)),
);
const NATION_BY_QID = new Map(Object.entries(NATIONS).flatMap(([id, n]) => [n.qid, ...(n.qids ?? [])].map((q) => [q, id] as const)));

export const clubOfQid = (qid: string) => CLUB_BY_QID.get(qid);
export const leagueOfQid = (qid: string) => LEAGUE_BY_QID.get(qid);
export const nationOfQid = (qid: string) => NATION_BY_QID.get(qid);

// National, Olympic, youth and reserve sides are not clubs («لعب لبرشلونة» is not Barcelona B).
const NOT_CLUB_EN = /national|olympic|under-\d|\bu-?\d\d\b| B$| II$| III$|reserves?\b|youth|academy|castilla|juvenil|primavera|promesas|^jong |\bxi$/i;
const NOT_CLUB_AR = /منتخب|تحت \d|تحت ال?\d|الرديف|رديف|الأولمبي|للشباب تحت|للناشئين/;
/** Wikidata classes of national teams. */
const NATIONAL_TEAM = new Set(['Q6979593', 'Q1194951', 'Q23847779']);

export function isNationalTeam(team: WdEntity | null | undefined): boolean {
  if (!team) return false;
  return (team.claims.P31 ?? []).some((c) => NATIONAL_TEAM.has(c.v)) || /national/i.test(team.en ?? '') || /^منتخب/.test(team.ar ?? '');
}

export function isClub(team: WdEntity | null | undefined): boolean {
  if (!team) return false;
  if (isNationalTeam(team)) return false;
  return !NOT_CLUB_EN.test(team.en ?? '') && !NOT_CLUB_AR.test(team.ar ?? '');
}

/** The club's name as players say it: «نادي الهلال» → «الهلال». */
export function clubName(team: WdEntity): string {
  const ar = (team.ar ?? '').replace(/^(نادي|فريق)\s+/, '').replace(/\s+لكرة القدم$/, '').trim();
  return ar || team.en || team.id;
}

export interface Spell {
  team: string;
  start?: number;
  end?: number;
  /** Wikidata's «preferred» rank: editors mark the current club this way. */
  preferred?: boolean;
}

/**
 * A player's club spells (national and youth sides left out), oldest first, and the current club:
 * the open-ended spell that started last. Wikidata often has only years.
 */
export function clubSpells(player: WdEntity, teams: Record<string, WdEntity | null>): { spells: Spell[]; current?: string; lastEnd?: number } {
  const spells: Spell[] = (player.claims.P54 ?? [])
    .filter((c) => isClub(teams[c.v]))
    .map((c) => ({ team: c.v, start: yearOf(c.start), end: yearOf(c.end), ...(c.rank === 'preferred' ? { preferred: true } : {}) }))
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  // The current club: an open spell marked preferred, else the open spell that started last.
  const open = spells.filter((s) => s.end === undefined);
  const current = open.length ? [...open].sort((a, b) => Number(!!b.preferred) - Number(!!a.preferred) || (b.start ?? 0) - (a.start ?? 0))[0].team : undefined;
  const ends = spells.map((s) => s.end).filter((e): e is number => e !== undefined);
  return { spells, current, lastEnd: ends.length ? Math.max(...ends) : undefined };
}

/**
 * The senior national team a player represents now (an open spell first, else the latest), and
 * the nation it plays for: «country for sport» can list a youth side's country (Declan Rice).
 */
export function seniorNation(player: WdEntity, teams: Record<string, WdEntity | null>): { team?: string; nation?: string; elsewhere?: boolean } {
  const senior = (player.claims.P54 ?? [])
    .filter((c) => isNationalTeam(teams[c.v]) && !/under|olympic|\bu-?\d\d\b|youth|amateur|B team/i.test(teams[c.v]?.en ?? '') && !/تحت|الأولمبي|الرديف/.test(teams[c.v]?.ar ?? ''))
    .sort((a, b) => Number(!a.end) - Number(!b.end) || (yearOf(a.start) ?? 0) - (yearOf(b.start) ?? 0));
  // Played for a senior national team the game's table does not have (Puskás: Hungary).
  const elsewhere = senior.some((c) => (teams[c.v]?.claims.P17 ?? []).length > 0 && !(teams[c.v]?.claims.P17 ?? []).some((x) => nationOfQid(x.v)));
  for (const c of [...senior].reverse()) {
    const nation = (teams[c.v]?.claims.P17 ?? []).map((x) => nationOfQid(x.v)).find(Boolean);
    if (nation) return { team: c.v, nation, elsewhere };
  }
  return { elsewhere };
}

/** Wikidata items of the club competitions the game asks about. */
export const CLUB_COMPETITIONS: Record<string, 'ucl' | 'acl' | 'caf_cl' | 'club_wc'> = {
  Q18756: 'ucl', // UEFA Champions League (and the European Cup before it)
  Q193041: 'acl', // AFC Champions League (Elite)
  Q219261: 'caf_cl', // CAF Champions League
  Q223366: 'club_wc', // FIFA Club World Cup
};

export interface SeasonWin {
  comp: string;
  winner: string;
  /** First and last calendar year of the season (2014–15 → 2014, 2015; 2019 → 2019, 2019). */
  from: number;
  to: number;
}

/** A season's years from its dates, or from its name («2014–15 UEFA Champions League»). */
export function seasonYears(r: { start?: string; end?: string; point?: string; label?: string }): { from: number; to: number } | null {
  const from = yearOf(r.start) ?? yearOf(r.point);
  const to = yearOf(r.end);
  if (from) return { from, to: to ?? from };
  const m = /(\d{4})(?:\s*[–-]\s*(\d{2,4}))?/.exec(r.label ?? '');
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] ? (m[2].length === 2 ? Math.floor(a / 100) * 100 + Number(m[2]) : Number(m[2])) : a;
  return { from: a, to: b < a ? b + 100 : b };
}

/**
 * The club titles a player shares: their club won a season they spent at the club from its start
 * to its end (Wikidata's spells are often only years, so a spell must cover the whole season).
 */
export function clubTitles(spells: Spell[], wins: SeasonWin[], year: number): Set<string> {
  const titles = new Set<string>();
  for (const w of wins) {
    for (const s of spells) {
      if (s.team !== w.winner || s.start === undefined) continue;
      const end = s.end ?? year;
      const covers = w.from === w.to ? s.start <= w.from && end >= w.to && (s.start < w.from || end > w.to) : s.start <= w.from && end >= w.to;
      if (covers) titles.add(w.comp);
    }
  }
  return titles;
}

/** The league a club plays in (by its Wikidata «league» statements), when it is one of ours. */
export function leagueOfTeam(team: WdEntity | null | undefined): LeagueId | undefined {
  for (const c of team?.claims.P118 ?? []) {
    const l = leagueOfQid(c.v);
    if (l) return l;
  }
  return undefined;
}

/** What the admin panel's live check of one player found on Wikidata. */
export interface WikidataCheck {
  qid: string;
  /** The current club in the game's terms (a CLUBS id or the club's name), with its league. */
  club?: string;
  league?: LeagueId;
  clubLabel?: string;
  /** Since when, when Wikidata has it. */
  since?: number;
  /** Every club in their career (CLUBS ids or names), oldest first. */
  clubs: string[];
  /** No open club spell: the year the last one ended. */
  lastEnd?: number;
  died?: number;
}
