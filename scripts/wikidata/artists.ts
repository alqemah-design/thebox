// Build the artists section's built-in list from Wikidata:
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/wikidata/artists.ts <cache-dir> [--write]
// Picks the best-known singers, actors and comedians (most Wikipedia articles) of each Arab country,
// and a chosen list of international ones (WORLD_TITLES, those that have an Arabic name), then turns their Wikidata record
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
const WORLD = 120;
const BAND_TYPES = new Set(['Q215380', 'Q5741069', 'Q2088357', 'Q216337', 'Q641066', 'Q9212979', 'Q1062083']);

/**
 * Hand corrections after reviewing the output (Wikidata's first citizenship or job is not always
 * what people know them for).
 */
const FIXES: Record<string, { name?: string; country?: string; roles?: Role[] }> = {
  Q76796: { name: 'محمد عبده' },
  Q12249854: { country: 'kw' }, // هدى حسين
  Q774155: { country: 'lb', roles: ['singer'] }, // نانسي عجرم (no citizenship on Wikidata)
  Q162202: { country: 'us' }, // نيكي ميناج
  Q187844: { country: 'us' }, // بيتبول
  Q4166476: { country: 'eg', roles: ['actor', 'comedian'] },
  Q1362223: { country: 'iq', roles: ['singer', 'composer'] }, // كاظم الساهر
  Q2353139: { country: 'sy' }, // أصالة
  Q1237110: { country: 'lb', roles: ['singer'] }, // راغب علامة
  Q469901: { country: 'lb', roles: ['singer'] }, // ديانا حداد
  Q268615: { country: 'dz' }, // وردة
  Q432780: { country: 'tn' }, // هند صبري
  Q3037241: { country: 'tn' }, // درة
  Q1395632: { roles: ['singer'] }, // لطيفة
  Q4832707: { country: 'ma', roles: ['singer'] }, // عزيزة جلال
  Q5302279: { country: 'ma', roles: ['singer'] }, // دنيا بطمة
  Q12238123: { country: 'iq', roles: ['singer', 'composer'] }, // ماجد المهندس
  Q4120213: { roles: ['singer', 'actor'] }, // راشد الماجد
  Q7487681: { country: 'kw', roles: ['singer'] }, // شمس
  Q569049: { roles: ['singer'] }, // أحلام
  Q651785: { roles: ['singer', 'actor'] }, // هيفاء وهبي
  Q477461: { roles: ['singer', 'actor'] }, // عمرو دياب
  Q1118831: { roles: ['singer'] }, // إليسا
  Q1197287: { roles: ['singer'] }, // نجوى كرم
  Q3183321: { roles: ['singer'] }, // شيرين
  Q578416: { country: 'ma', roles: ['singer'] }, // سميرة سعيد
  Q1009512: { roles: ['singer'] }, // جورج وسوف
  Q9535: { roles: ['actor'] }, // شاه روخ خان
  Q39666: { roles: ['actor'] }, // بينيلوبي كروز
  Q34424: { country: 'co' }, // شاكيرا
  Q36970: { country: 'cn' }, // جاكي شان
  Q159577: { country: 'cn' }, // جت لي
  Q36844: { roles: ['singer', 'actor'] }, // ريانا
  Q40715: { roles: ['singer', 'actor'] }, // جينيفر لوبيز
  Q40912: { roles: ['singer', 'actor'] }, // فرانك سيناترا
  Q129591: { roles: ['actor', 'singer'] }, // هيو جاكمان
  Q8446: { roles: ['singer'] }, // كيرت كوبين
  Q1785: { roles: ['singer'] }, // شارل أزنافور
  Q37615: { roles: ['singer'] }, // بافاروتي
  Q1203: { roles: ['singer', 'composer'] }, // جون لينون
  Q3626966: { roles: ['singer', 'actor'] }, // هاري ستايلز
  Q882: { roles: ['actor', 'comedian'] }, // شابلن
  Q40504: { roles: ['actor', 'comedian'] }, // جيم كاري
  Q483325: { roles: ['presenter', 'comedian'] }, // إلين
  Q43416: { roles: ['actor'] }, // كيانو ريفز
  Q2808: { roles: ['singer', 'composer'] }, // إلتون جون
  Q485771: { roles: ['singer'] }, // تاركان
  Q108560: { roles: ['composer'] }, // رحمان
};
/** Not artists, or not Arab artists (found through a second citizenship). */
const EXCLUDE_NAMES = new Set<string>();
const ARTIST = (arName: string) => (EXCLUDE_NAMES.add(arName), '');
const EXCLUDE = new Set([
  'Q1045405', 'Q2311487', 'Q263324', 'Q55415', 'Q287828', 'Q257752', 'Q307996', 'Q312611', 'Q750983', 'Q285765', 'Q264358',
  'Q20685142', 'Q1276579', 'Q106508', 'Q146256', 'Q6085605', 'Q1395708', 'Q173646', 'Q236047', 'Q104816462', 'Q27978662',
  'Q16225381', 'Q41240176', 'Q375590', 'Q33080779', 'Q186329', 'Q235896', 'Q18720168', 'Q311165',
  // a playwright, a documentary director, and names not sure to be the artists people know
  ARTIST('وجدي معوض'), ARTIST('عطيات الأبنودي'), ARTIST('كليمينت رافين'), ARTIST('إيمانويل جال'), ARTIST('جمال عبد الحميد'),
]);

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
const picked = new Map<string, { links: number; country: string; must?: boolean }>();
for (const [id, n] of Object.entries(QUOTA)) {
  const c = COUNTRIES[id];
  const rows = await topOf([c.qid, ...(c.qids ?? [])], n * 3, 3);
  log(`${id}: ${rows.length} candidates`);
  for (const r of rows) if (!picked.has(r.q)) picked.set(r.q, { links: r.links, country: id });
}
// The international ones: a chosen list of English Wikipedia titles (artists Arab players know;
// ranking every country's artists by Wikipedia articles is too heavy for the query service, and
// brings up old Hollywood names few players would guess).
const WORLD_TITLES = [
  // Singers
  'Michael Jackson', 'Madonna', 'Shakira', 'Beyoncé', 'Rihanna', 'Taylor Swift', 'Adele', 'Justin Bieber', 'Ed Sheeran', 'Lady Gaga',
  'Celine Dion', 'Whitney Houston', 'Elvis Presley', 'Bob Marley', 'Freddie Mercury', 'Elton John', 'Mariah Carey', 'Britney Spears',
  'Jennifer Lopez', 'Enrique Iglesias', 'Julio Iglesias', 'Ricky Martin', 'Eminem', 'Drake (musician)', 'Bruno Mars', 'The Weeknd',
  'Ariana Grande', 'Selena Gomez', 'Katy Perry', 'Billie Eilish', 'Dua Lipa', 'Harry Styles', 'Frank Sinatra', 'John Lennon',
  'Paul McCartney', 'Tarkan (singer)', 'Sami Yusuf', 'Lata Mangeshkar', 'A. R. Rahman', 'Jungkook', 'Lisa (rapper)', 'Tupac Shakur',
  'Snoop Dogg', 'Pitbull (rapper)', 'Daddy Yankee', 'Luis Fonsi', 'Bad Bunny', 'Kylie Minogue', 'Andrea Bocelli', 'Luciano Pavarotti',
  'Charles Aznavour', 'Édith Piaf', 'Ibrahim Tatlıses', 'Akon', 'Alicia Keys', 'Chris Brown', 'Sia (musician)', 'Shawn Mendes',
  'Camila Cabello', 'Nicki Minaj', 'Kanye West', 'Jay-Z', 'Kurt Cobain', 'Jon Bon Jovi', 'Stevie Wonder',
  // Actors, comedians and presenters
  'Tom Cruise', 'Leonardo DiCaprio', 'Brad Pitt', 'Angelina Jolie', 'Johnny Depp', 'Will Smith', 'Dwayne Johnson', 'Jackie Chan',
  'Bruce Lee', 'Jet Li', 'Arnold Schwarzenegger', 'Sylvester Stallone', 'Tom Hanks', 'Morgan Freeman', 'Denzel Washington',
  'Robert De Niro', 'Al Pacino', 'Marlon Brando', 'Charlie Chaplin', 'Rowan Atkinson', 'Jim Carrey', 'Keanu Reeves',
  'Robert Downey Jr.', 'Scarlett Johansson', 'Jennifer Aniston', 'Julia Roberts', 'Meryl Streep', 'Nicole Kidman', 'Emma Watson',
  'Daniel Radcliffe', 'Vin Diesel', 'Jason Statham', 'Hugh Jackman', 'Chris Hemsworth', 'Shah Rukh Khan', 'Amitabh Bachchan',
  'Salman Khan', 'Aamir Khan', 'Aishwarya Rai Bachchan', 'Priyanka Chopra', 'Marilyn Monroe', 'Audrey Hepburn', 'Mel Gibson',
  'Anthony Quinn', 'Antonio Banderas', 'Penélope Cruz', 'Kıvanç Tatlıtuğ', 'Burak Özçivit', 'Engin Altan Düzyatan', 'Halit Ergenç',
  'Kenan İmirzalıoğlu', 'Eddie Murphy', 'Kevin Hart', 'Zendaya', 'Tom Holland', 'Margot Robbie', 'Samuel L. Jackson', 'Ryan Reynolds',
  'Benedict Cumberbatch', 'Matt Damon', 'Oprah Winfrey', 'Ellen DeGeneres', 'Lee Min-ho',
];
const quoted = (t: string) => `"${t.replace(/["\\]/g, '')}"@en`;
let worldCount = 0;
for (let i = 0; i < WORLD_TITLES.length; i += 40) {
  const rows = await wd.sparql(`
    SELECT ?p ?links WHERE {
      VALUES ?t { ${WORLD_TITLES.slice(i, i + 40).map(quoted).join(' ')} }
      ?en schema:name ?t; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?p.
      ?p wdt:P31 wd:Q5; wikibase:sitelinks ?links.
    }`);
  worldCount += rows.length;
  for (const r of rows) if (!picked.has(r.p)) picked.set(r.p, { links: Number(r.links), country: '' });
}
log(`world: ${worldCount} of ${WORLD_TITLES.length} titles found`);

// Arab stars everyone knows, whatever the quotas (the quotas fill with classics first).
const ARAB_TITLES = [
  'Nancy Ajram', 'Mohammed Assaf', 'Wael Kfoury', 'Abadi al-Johar', 'Rabeh Saqer', 'Mohamed Ramadan (actor)', 'Ahmed Helmy', 'Ahmed Zaki (actor)',
  'Yousra', 'Mohamed Mounir', 'Hani Shaker', 'Mohamed Hamaki', 'Tamer Hosny', 'Nabil Shuail', 'Ragheb Alama', 'Assi El Helani',
  'Saber Rebaï', 'Marwan Khoury', 'Fadl Shaker', 'Duraid Lahham', 'Bassem Yakhour', 'Taim Hasan', 'Jamal Suliman', 'Yehia El-Fakharany',
  'Mona Zaki', 'Menna Shalaby', 'Karim Abdel Aziz', 'Ahmed Ezz (actor)', 'Mohamed Saad (actor)', 'Ahmed Mekky', 'Lotfi Bouchnak',
  'Cheb Mami', 'Ilham al-Madfai', 'Hussam Al-Rassam', 'Dawood Hussain', 'Kadim Al Sahir', 'Abdallah Al Rowaished', 'Mohammed Abdu',
  'Fairuz', 'Umm Kulthum', 'Abdel Halim Hafez', 'Adel Emam', 'Amr Diab', 'Elissa (singer)', 'Haifa Wehbe', 'Najwa Karam', 'Ahlam (singer)',
  'Hussain Al Jassmi', 'Balqees Fathi', 'Nawal Al Kuwaitia', 'Shamma Hamdan', 'Myriam Fares', 'Carole Samaha', 'Abadi Al Johar', 'Mohamed Henedy', 'Mohamed Ramadan', 'Nasser Al Qasabi',
];
let mustCount = 0;
for (let i = 0; i < ARAB_TITLES.length; i += 40) {
  const rows = await wd.sparql(`
    SELECT ?p ?links WHERE {
      VALUES ?t { ${ARAB_TITLES.slice(i, i + 40).map(quoted).join(' ')} }
      ?en schema:name ?t; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?p.
      ?p wdt:P31 wd:Q5; wikibase:sitelinks ?links.
    }`);
  mustCount += rows.length;
  for (const r of rows) {
    const had = picked.get(r.p);
    picked.set(r.p, { links: Number(r.links), country: had?.country || 'must', must: true });
  }
}
log(`arab must-haves: ${mustCount} of ${ARAB_TITLES.length} titles found`);

// 2. Their records.
const people = await wd.entities([...picked.keys()], { props: ['P21', 'P569', 'P570', 'P27', 'P106', 'P2031', 'P463', 'P31'] });
const groupIds = [...new Set(Object.values(people).flatMap((p) => (p?.claims.P463 ?? []).map((c) => c.v)))];
const groups = await wd.entities(groupIds, { props: ['P31'], labels: false });
const isBand = (q: string) => (groups[q]?.claims.P31 ?? []).some((c) => BAND_TYPES.has(c.v));

const countryOf = (qid: string) => Object.entries(COUNTRIES).find(([, c]) => c.qid === qid || c.qids?.includes(qid))?.[0];

interface Built { id: string; name: string; aliases: string[]; facts: ArtistFacts; links: number; arab: boolean; must?: boolean }
const built: Built[] = [];
const skipped: string[] = [];
for (const [q, meta] of picked) {
  const p = people[q];
  if (!p?.ar) { skipped.push(`${q}: no Arabic name`); continue; }
  const name = FIXES[q]?.name ?? p.ar.replace(/\s*\(.*?\)\s*/g, '').trim();
  const gender = p.claims.P21?.[0]?.v === 'Q6581072' ? 'f' : p.claims.P21?.[0]?.v === 'Q6581097' ? 'm' : null;
  const born = yearOf(p.claims.P569?.[0]?.v);
  const died = yearOf(p.claims.P570?.[0]?.v);
  // The country: the one it was picked for, or (world) the first citizenship in the table.
  if (EXCLUDE.has(q) || EXCLUDE_NAMES.has(p.ar)) { skipped.push(`${q} ${p.ar}: excluded`); continue; }
  const preferredFirst = <T extends { rank?: string }>(xs: T[]) => [...xs.filter((c) => c.rank === 'preferred'), ...xs.filter((c) => c.rank !== 'preferred')];
  const fix = FIXES[q] ?? {};
  // Their first citizenship in the table (preferred ones first). Someone found through a second,
  // Arab citizenship whose first is not Arab is not an Arab artist.
  const first = preferredFirst(p.claims.P27 ?? []).map((c) => countryOf(c.v)).find(Boolean);
  if (meta.country === 'must') meta.country = FIXES[q]?.country ?? (first && COUNTRIES[first].region ? first : '');
  if (!fix.country && meta.country && first && !COUNTRIES[first].region) { skipped.push(`${q} ${p.ar}: ${first} first`); continue; }
  const country = fix.country ?? (meta.country ? first ?? meta.country : preferredFirst(p.claims.P27 ?? []).map((c) => countryOf(c.v)).find((c) => c && !COUNTRIES[c].region));
  // Wikidata lists every job someone ever had: keep the preferred ones, else the first three listed.
  const jobs = p.claims.P106 ?? [];
  const main = jobs.some((c) => c.rank === 'preferred') ? jobs.filter((c) => c.rank === 'preferred') : jobs.slice(0, 3);
  const mapped = (xs: typeof jobs) => [...new Set(xs.map((c) => ROLE_OF[c.v]).filter(Boolean))] as Role[];
  const roles = fix.roles ?? (mapped(main).length ? mapped(main) : mapped(jobs).slice(0, 1));
  const start = yearOf(p.claims.P2031?.[0]?.v);
  const band = (p.claims.P463 ?? []).some((c) => isBand(c.v));
  const facts = cleanArtistFacts({ born, died, gender, country, roles, start, band, qid: q });
  if (!facts) { skipped.push(`${q} ${name}: facts incomplete (${JSON.stringify({ born, gender, country, roles })})`); continue; }
  const aliases = [...new Set([...p.arAliases.filter((a) => a.length <= 40 && !/[()]/.test(a)), ...(facts.country && !COUNTRIES[facts.country].region && p.en ? [p.en] : [])])]
    .filter((a) => normalizeArabic(a) !== normalizeArabic(name)).slice(0, 6);
  built.push({ id: `art_${q.toLowerCase()}`, name, aliases, facts, links: meta.links, arab: !!COUNTRIES[facts.country].region, must: meta.must });
}

// 3. Quotas, best known first; a name used twice keeps the better known.
built.sort((a, b) => Number(!!b.must) - Number(!!a.must) || b.links - a.links);
const taken = new Set<string>();
const perCountry = new Map<string, number>();
let world = 0;
const out: Built[] = [];
for (const b of built) {
  const names = [b.name, ...b.aliases].map(normalizeArabic);
  if (names.some((n) => taken.has(n))) { skipped.push(`${b.name}: name already used`); continue; }
  if (b.arab) {
    const have = perCountry.get(b.facts.country) ?? 0;
    if (!b.must && have >= (QUOTA[b.facts.country] ?? 0)) continue;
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

if (process.argv.includes('--all')) log(skipped.join('\n'));
log(`\n${out.length} artists (${out.filter((b) => b.arab).length} Arab, ${world} international); skipped ${skipped.length}`);
log([...perCountry].map(([c, n]) => `${c}:${n}`).join(' '));
const roleCount: Record<string, number> = {};
for (const b of out) for (const r of b.facts.roles) roleCount[r] = (roleCount[r] ?? 0) + 1;
log('roles', roleCount, 'women', out.filter((b) => b.facts.gender === 'f').length, 'dead', out.filter((b) => b.facts.died).length);
for (const b of process.argv.includes('--all') ? out : out.slice(0, 40)) log(`${b.id} `+`  ${b.name} (${b.facts.country}, ${b.facts.born}${b.facts.died ? `–${b.facts.died}` : ''}) ${b.facts.roles.join('/')}${b.facts.start ? ` from ${b.facts.start}` : ''}${b.facts.band ? ' band' : ''}`);
if (write) {
  const rows = out.map(({ id, name, aliases, facts }) => ({ id, name, aliases, facts }));
  writeFileSync('content/artists/artists.json', `${JSON.stringify(rows, null, 1)}\n`);
  log('wrote content/artists/artists.json');
}
