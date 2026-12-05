// The admin panel's «check on Wikidata» for one player: their clubs (with dates) and date of
// death, read live, so the owner can update a player after a transfer window. A few small requests
// (statements of one property each), not the player's whole record: a star's record is ~400 KB,
// too much for the Worker's CPU budget.
import { CLUBS } from '../shared/football';
import { clubName, clubOfQid, clubSpells, isClub, leagueOfTeam, yearOf, type WdClaim, type WdEntity, type WikidataCheck } from '../shared/wikidata';

export type { WikidataCheck };

export class WikidataError extends Error {}

const API = 'https://www.wikidata.org/w/api.php';
const UA = 'TheBoxGame/1.0 (https://albox.fun; football content tooling)';

export async function checkOnWikidata(qid: string, o: { fetch?: typeof fetch; apiBase?: string } = {}): Promise<WikidataCheck> {
  if (!/^Q\d{1,12}$/.test(qid)) throw new WikidataError('رقم Wikidata غير صالح');
  const get = async (params: Record<string, string>) => {
    let res: Response;
    try {
      res = await (o.fetch ?? fetch)(`${o.apiBase ?? API}?${new URLSearchParams({ ...params, format: 'json', maxlag: '5' })}`, {
        headers: { 'User-Agent': UA, 'Api-User-Agent': UA },
      });
    } catch {
      throw new WikidataError('تعذّر الوصول إلى Wikidata: حاول بعد قليل');
    }
    if (res.status === 429 || res.status >= 500) throw new WikidataError('Wikidata مشغول الآن: حاول بعد دقيقة');
    if (!res.ok) throw new WikidataError(`Wikidata رد بخطأ (${res.status})`);
    return res.json() as Promise<Record<string, unknown>>;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const claimsOf = (data: any, prop: string): WdClaim[] =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (data?.claims?.[prop] ?? []).filter((c: any) => c.rank !== 'deprecated').map((c: any) => ({
      v: c.mainsnak?.datavalue?.value?.id ?? c.mainsnak?.datavalue?.value?.time,
      start: c.qualifiers?.P580?.[0]?.datavalue?.value?.time,
      end: c.qualifiers?.P582?.[0]?.datavalue?.value?.time,
    })).filter((c: WdClaim) => c.v);

  const [teamClaims, deathClaims] = await Promise.all([
    get({ action: 'wbgetclaims', entity: qid, property: 'P54' }),
    get({ action: 'wbgetclaims', entity: qid, property: 'P570' }),
  ]);
  const p54 = claimsOf(teamClaims, 'P54');
  if (!p54.length) throw new WikidataError('لا توجد أندية لهذا اللاعب في Wikidata');
  const teamIds = [...new Set(p54.map((c) => c.v))].slice(0, 50);
  // Team names (small: labels only), then the league of the clubs that are not in the game's list.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const labels = (await get({ action: 'wbgetentities', ids: teamIds.join('|'), props: 'labels', languages: 'ar|en' })) as any;
  const teams: Record<string, WdEntity> = {};
  for (const id of teamIds) {
    const e = labels.entities?.[id];
    teams[id] = { id, ar: e?.labels?.ar?.value, en: e?.labels?.en?.value, arAliases: [], enAliases: [], claims: {} };
  }
  const player: WdEntity = { id: qid, arAliases: [], enAliases: [], claims: { P54: p54 } };
  const { spells, current, lastEnd } = clubSpells(player, teams);
  if (current && !clubOfQid(current) && isClub(teams[current])) {
    teams[current].claims.P118 = claimsOf(await get({ action: 'wbgetclaims', entity: current, property: 'P118' }), 'P118');
  }
  const name = (t: string) => clubOfQid(t) ?? clubName(teams[t]);
  const clubs = [...new Set(spells.map((s) => name(s.team)))];
  const died = yearOf(claimsOf(deathClaims, 'P570')[0]?.v);
  const club = current ? name(current) : undefined;
  return {
    qid,
    clubs,
    ...(club ? { club, clubLabel: CLUBS[club]?.name ?? club, since: spells.find((s) => s.team === current)?.start } : {}),
    ...(current && !clubOfQid(current) ? { league: leagueOfTeam(teams[current]) } : {}),
    ...(!current && lastEnd ? { lastEnd } : {}),
    ...(died ? { died } : {}),
  };
}
