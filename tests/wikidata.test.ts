import { describe, expect, it } from 'vitest';
import { clubName, clubOfQid, clubSpells, clubTitles, isClub, isNationalTeam, leagueOfQid, nationOfQid, qidOf, seasonYears, seniorNation, yearOf, type WdEntity } from '../src/shared/wikidata';
import { WikidataError, checkOnWikidata } from '../src/worker/wikidataCheck';

const team = (id: string, ar: string, en: string, p31: string[] = ['Q476028']): WdEntity => ({
  id, ar, en, arAliases: [], enAliases: [], claims: { P31: p31.map((v) => ({ v })) },
});
const TEAMS: Record<string, WdEntity> = {
  Q1: team('Q1', 'نادي الهلال', 'Al Hilal SFC'),
  Q2: team('Q2', 'نادي فياريال', 'Villarreal CF'),
  Q3: team('Q3', 'منتخب السعودية لكرة القدم', 'Saudi Arabia national football team', ['Q6979593']),
  Q4: team('Q4', 'منتخب السعودية تحت 20 سنة لكرة القدم', 'Saudi Arabia national under-20 football team', ['Q23847779']),
  Q5: team('Q5', 'برشلونة ب', 'FC Barcelona B'),
  Q6: team('Q6', 'نادي الشباب', 'Al-Shabab FC'),
};

describe('reading Wikidata', () => {
  it('reads years and ids', () => {
    expect(yearOf('+1991-08-19T00:00:00Z')).toBe(1991);
    expect(yearOf(undefined)).toBeUndefined();
    expect(qidOf('http://www.wikidata.org/entity/Q615')).toBe('Q615');
    expect(qidOf('Messi')).toBeNull();
    expect(nationOfQid('Q851')).toBe('sa');
    expect(nationOfQid('Q713750')).toBe('de'); // West Germany counts as Germany
    expect(clubOfQid('Q73965')).toBe('al_hilal');
    expect(leagueOfQid('Q9448')).toBe('eng');
    expect(leagueOfQid('Q19510')).toBe('eng'); // the Championship is English football too
  });

  it('tells clubs from national, youth and reserve sides («الشباب» is a club)', () => {
    expect(isClub(TEAMS.Q1)).toBe(true);
    expect(isClub(TEAMS.Q6)).toBe(true);
    expect(isNationalTeam(TEAMS.Q3)).toBe(true);
    expect(isClub(TEAMS.Q3)).toBe(false);
    expect(isClub(TEAMS.Q4)).toBe(false);
    expect(isClub(TEAMS.Q5)).toBe(false);
    expect(clubName(TEAMS.Q2)).toBe('فياريال');
  });

  it('takes the senior team they play for now as their nation, and skips teams the table lacks', () => {
    const teams: Record<string, WdEntity> = {
      ie: { ...team('ie', 'منتخب أيرلندا لكرة القدم', 'Republic of Ireland national football team', ['Q6979593']), claims: { P31: [{ v: 'Q6979593' }], P17: [{ v: 'Q27' }] } },
      en: { ...team('en', 'منتخب إنجلترا لكرة القدم', 'England national football team', ['Q6979593']), claims: { P31: [{ v: 'Q6979593' }], P17: [{ v: 'Q21' }] } },
      hu: { ...team('hu', 'منتخب المجر لكرة القدم', 'Hungary national football team', ['Q6979593']), claims: { P31: [{ v: 'Q6979593' }], P17: [{ v: 'Q28' }] } },
      es: { ...team('es', 'منتخب إسبانيا لكرة القدم', 'Spain national football team', ['Q6979593']), claims: { P31: [{ v: 'Q6979593' }], P17: [{ v: 'Q29' }] } },
    };
    const rice: WdEntity = { id: 'R', arAliases: [], enAliases: [], claims: { P54: [{ v: 'ie', start: '+2017', end: '+2018' }, { v: 'en', start: '+2019' }] } };
    expect(seniorNation(rice, teams)).toMatchObject({ nation: 'en', elsewhere: false });
    const puskas: WdEntity = { id: 'P', arAliases: [], enAliases: [], claims: { P54: [{ v: 'hu', start: '+1945', end: '+1956' }, { v: 'es', start: '+1961', end: '+1962' }] } };
    expect(seniorNation(puskas, teams).elsewhere).toBe(true);
  });

  it('finds the current club: the open spell marked preferred, else the one that started last', () => {
    const moved: WdEntity = { id: 'M', arAliases: [], enAliases: [], claims: { P54: [{ v: 'Q1', start: '+2025' }, { v: 'Q6', start: '+2024', rank: 'preferred' }] } };
    expect(clubSpells(moved, TEAMS).current).toBe('Q6');
    const player: WdEntity = {
      id: 'Q9', arAliases: [], enAliases: [], claims: {
        P54: [
          { v: 'Q1', start: '+2011-01-01T00:00:00Z' },
          { v: 'Q2', start: '+2018-01-01T00:00:00Z', end: '+2018-06-01T00:00:00Z' },
          { v: 'Q3', start: '+2012-01-01T00:00:00Z' },
        ],
      },
    };
    expect(clubSpells(player, TEAMS)).toEqual({
      spells: [{ team: 'Q1', start: 2011, end: undefined }, { team: 'Q2', start: 2018, end: 2018 }],
      current: 'Q1',
      lastEnd: 2018,
    });
  });
});

describe('club titles from the seasons their club won', () => {
  it('reads a season\'s years from its dates or its name', () => {
    expect(seasonYears({ start: '+2014-08-01T00:00:00Z', end: '+2015-05-30T00:00:00Z' })).toEqual({ from: 2014, to: 2015 });
    expect(seasonYears({ label: '1999–2000 UEFA Champions League' })).toEqual({ from: 1999, to: 2000 });
    expect(seasonYears({ label: '2019 Campeonato Brasileiro Série A' })).toEqual({ from: 2019, to: 2019 });
    expect(seasonYears({ label: 'no year' })).toBeNull();
  });

  it('counts a title only when the spell covers the whole season', () => {
    const wins = [
      { comp: 'Q18756', winner: 'Q1', from: 2014, to: 2015 }, // a two-year season
      { comp: 'Q255633', winner: 'Q1', from: 2019, to: 2019 }, // a one-year season
    ];
    expect([...clubTitles([{ team: 'Q1', start: 2013, end: 2016 }], wins, 2026)]).toEqual(['Q18756']);
    expect([...clubTitles([{ team: 'Q1', start: 2015, end: 2017 }], wins, 2026)]).toEqual([]); // joined after it
    expect([...clubTitles([{ team: 'Q1', start: 2012, end: 2014 }], wins, 2026)]).toEqual([]); // left before it
    expect([...clubTitles([{ team: 'Q1', start: 2018 }], wins, 2026)]).toEqual(['Q255633']); // still there
    expect([...clubTitles([{ team: 'Q1', start: 2019, end: 2019 }], wins, 2026)]).toEqual([]); // there only that year: unsure
    expect([...clubTitles([{ team: 'Q2', start: 2010 }], wins, 2026)]).toEqual([]); // another club
    expect([...clubTitles([{ team: 'Q1' }], wins, 2026)]).toEqual([]); // no dates
  });
});

describe('checking one player live', () => {
  /** A stand-in for the Wikidata API: answers by action and property. */
  function fakeApi(handlers: Record<string, unknown>, status = 200) {
    const calls: URL[] = [];
    const fetch = (async (url: RequestInfo | URL) => {
      const u = new URL(String(url));
      calls.push(u);
      const key = u.searchParams.get('action') === 'wbgetentities' ? 'labels' : `${u.searchParams.get('entity')}:${u.searchParams.get('property')}`;
      return new Response(JSON.stringify(handlers[key] ?? { claims: {} }), { status, headers: { 'content-type': 'application/json' } });
    }) as typeof globalThis.fetch;
    return { fetch, calls };
  }
  const claim = (id: string, start?: string, end?: string) => ({
    rank: 'normal',
    mainsnak: { datavalue: { value: { id } } },
    qualifiers: {
      ...(start ? { P580: [{ datavalue: { value: { time: start } } }] } : {}),
      ...(end ? { P582: [{ datavalue: { value: { time: end } } }] } : {}),
    },
  });
  const labels = (ids: Record<string, [string, string]>) => ({
    entities: Object.fromEntries(Object.entries(ids).map(([id, [ar, en]]) => [id, { labels: { ar: { value: ar }, en: { value: en } } }])),
  });

  it('reports the current club in the game\'s terms, with the league of a club not in the list', async () => {
    const api = fakeApi({
      'Q100:P54': { claims: { P54: [claim('Q73965', '+2011-01-01T00:00:00Z', '+2025-07-01T00:00:00Z'), claim('Q555', '+2025-07-01T00:00:00Z'), claim('Q189723', '+2012-01-01T00:00:00Z')] } },
      'Q100:P570': { claims: {} },
      labels: labels({ Q73965: ['نادي الهلال', 'Al Hilal SFC'], Q555: ['نادي الفيحاء', 'Al-Fayha FC'], Q189723: ['منتخب السعودية لكرة القدم', 'Saudi Arabia national football team'] }),
      'Q555:P118': { claims: { P118: [claim('Q255633')] } }, // Saudi Pro League
    });
    const r = await checkOnWikidata('Q100', { fetch: api.fetch, apiBase: 'https://wd.test/w/api.php' });
    expect(r.club).toBe('الفيحاء');
    expect(r.league).toBe('sau');
    expect(r.since).toBe(2025);
    expect(r.clubs).toEqual(['al_hilal', 'الفيحاء']); // Al-Hilal is one of the game's clubs (by its Wikidata item)
    expect(api.calls.every((u) => u.searchParams.get('format') === 'json' && u.searchParams.get('maxlag') === '5')).toBe(true);
    expect(api.calls.some((u) => u.searchParams.get('props') === 'labels')).toBe(true);
  });

  it('reports retirement and death', async () => {
    const api = fakeApi({
      'Q7:P54': { claims: { P54: [claim('Q2', '+2001-01-01T00:00:00Z', '+2014-06-01T00:00:00Z')] } },
      'Q7:P570': { claims: { P570: [{ rank: 'normal', mainsnak: { datavalue: { value: { time: '+2020-11-25T00:00:00Z' } } } }] } },
      labels: labels({ Q2: ['نادي فياريال', 'Villarreal CF'] }),
    });
    const r = await checkOnWikidata('Q7', { fetch: api.fetch });
    expect(r).toMatchObject({ clubs: ['فياريال'], lastEnd: 2014, died: 2020 });
    expect(r.club).toBeUndefined();
  });

  it('explains what went wrong', async () => {
    await expect(checkOnWikidata('Messi')).rejects.toThrow(WikidataError);
    await expect(checkOnWikidata('Q1', { fetch: fakeApi({}, 429).fetch })).rejects.toThrow('مشغول');
    await expect(checkOnWikidata('Q1', { fetch: fakeApi({ 'Q1:P54': { claims: {} } }).fetch })).rejects.toThrow('لا توجد أندية');
    const offline = (async () => { throw new TypeError('network'); }) as typeof fetch;
    await expect(checkOnWikidata('Q1', { fetch: offline })).rejects.toThrow('تعذّر الوصول');
  });
});
