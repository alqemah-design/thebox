// Build the cities section's built-in list (the capitals of the world) from Wikidata:
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/wikidata/cities.ts <cache-dir> [--write]
// Takes the capital of every UN member state (and of Palestine and the Vatican), with its population,
// latitude, elevation, and the seas and rivers it lies on, and the country's Arabic name, continent,
// official languages, and whether it is an island or landlocked state. Wikidata is patchy on some of
// these (a capital's coast, its Arabic aliases), so the hand corrections below were made after
// reviewing the output. --write saves content/cities/countries.json and content/cities/cities.json.
import { writeFileSync } from 'node:fs';
import { normalizeArabic } from '../../src/shared/arabicNormalize';
import { cleanCityFacts, type CityCountry, type CityFacts, type Continent, type Lang } from '../../src/shared/cities';
import { makeClient } from './wd';

const cacheDir = process.argv[2] ?? '.wikidata-cache';
const write = process.argv.includes('--write');
const wd = makeClient(cacheDir);
const log = (...a: unknown[]) => console.error(...a);

// UN members and observer states (Denmark's Wikidata item is not typed «sovereign state», so it is named).
const STATES = `{ { ?c wdt:P463 wd:Q1065 } UNION { VALUES ?c { wd:Q219060 wd:Q237 } } ?c wdt:P31 wd:Q3624078. } UNION { VALUES ?c { wd:Q35 } }`;
/** Not taken: Taiwan (not a UN member) and Israel (left out for the game's audience; the owner can add it). */
const SKIP_COUNTRIES = new Set(['TW', 'IL']);

const CONTINENT: Record<string, Continent> = { Q46: 'eu', Q48: 'as', Q15: 'af', Q49: 'na', Q18: 'sa', Q538: 'oc', Q55643: 'oc' };
const LANG: Record<string, Lang> = { Q13955: 'ar', Q1860: 'en', Q150: 'fr', Q1321: 'es', Q5146: 'pt' };
const RIVERS = new Set(['Q4022', 'Q47521', 'Q355304', 'Q573344', 'Q1140845']);
const SEAS = new Set(['Q165', 'Q9430', 'Q1322134', 'Q39594', 'Q37901', 'Q187223', 'Q47053', 'Q1973404']);

/** Arab countries and their region (as in the artists section; Mauritania counts with the Maghreb). */
const ARAB: Record<string, CityCountry['region']> = {
  sa: 'gulf', kw: 'gulf', ae: 'gulf', qa: 'gulf', bh: 'gulf', om: 'gulf',
  iq: 'iraq', sy: 'levant', lb: 'levant', jo: 'levant', ps: 'levant', eg: 'egypt',
  ly: 'maghreb', tn: 'maghreb', dz: 'maghreb', ma: 'maghreb', mr: 'maghreb',
  ye: 'other', sd: 'other', so: 'other', dj: 'other', km: 'other',
};

/** Country names as people say them (Wikidata's are sometimes the long official form). */
const COUNTRY_NAMES: Record<string, { name: string; also?: string[] }> = {
  nl: { name: 'هولندا' }, ps: { name: 'فلسطين' }, ae: { name: 'الإمارات', also: ['الامارات'] }, om: { name: 'عُمان', also: ['عمان'] },
  gb: { name: 'بريطانيا', also: ['المملكة المتحدة', 'إنجلترا', 'انجلترا'] }, us: { name: 'أمريكا', also: ['الولايات المتحدة', 'امريكا'] },
  cz: { name: 'التشيك' }, bs: { name: 'البهاما' }, cg: { name: 'الكونغو' }, cd: { name: 'الكونغو الديمقراطية' },
  cf: { name: 'أفريقيا الوسطى' }, za: { name: 'جنوب أفريقيا' }, fm: { name: 'ميكرونيسيا' }, dk: { name: 'الدنمارك' },
  er: { name: 'إريتريا' }, uy: { name: 'الأوروغواي', also: ['الاوروغواي', 'أوروغواي'] }, sz: { name: 'إسواتيني', also: ['سوازيلاند'] },
  mk: { name: 'مقدونيا الشمالية', also: ['مقدونيا'] }, ci: { name: 'ساحل العاج', also: ['كوت ديفوار'] },
};

/** The capital people know (its English name on Wikidata), where a country has several. */
const CAPITAL_OF: Record<string, string> = {
  za: 'Pretoria', bo: 'Sucre', ye: 'Sanaa', lk: 'Colombo', sz: 'Mbabane', ps: 'East Jerusalem',
};

/** Countries' facts Wikidata has wrong or missing (official or working languages, continent). */
const COUNTRY_FIXES: Record<string, Partial<CityCountry>> = {
  us: { langs: ['en'] }, af: { langs: [] }, ag: { langs: ['en'] }, mr: { langs: ['ar'] }, uy: { langs: ['es'] }, pw: { langs: ['en'] },
  // French stays a working language where it is no longer the official one.
  ml: { langs: ['fr'] }, bf: { langs: ['fr'] }, ne: { langs: ['fr'] },
  ge: { cont: 'as' },
  // The EU after Brexit (the Netherlands' Wikidata item is the kingdom's, not the member's).
  gb: { eu: false }, nl: { eu: true },
  cy: { island: true }, mt: { island: true }, bs: { island: true },
  ad: { landlocked: true }, li: { landlocked: true }, am: { landlocked: true }, py: { landlocked: true }, rw: { landlocked: true }, uz: { landlocked: true },
  // On the Caspian «sea»: players would not call them landlocked.
  kz: { landlocked: false }, tm: { landlocked: false },
};

/**
 * Hand corrections after reviewing the output (by country): the name people use, the city as a whole
 * where Wikidata counts only its old centre, and coasts and rivers it misses or overstates.
 */
const FIXES: Record<string, Partial<CityFacts> & { name?: string; aliases?: string[] }> = {
  mt: { name: 'فاليتا', aliases: ['فاليتّا', 'البلد'] },
  dz: { samename: true, aliases: ['الجزائر', 'مدينة الجزائر'] },
  ps: { name: 'القدس', aliases: ['بيت المقدس', 'القدس الشريف', 'القدس الشرقية'], pop: 980_000 },
  kw: { name: 'الكويت', aliases: ['مدينة الكويت', 'الكويت العاصمة', 'كويت'], samename: true },
  be: { name: 'بروكسل', aliases: ['بروكسيل', 'مدينة بروكسل'], pop: 1_250_000, river: false },
  pa: { samename: true, aliases: ['بنما', 'بنما سيتي'] },
  sm: { name: 'سان مارينو', aliases: ['مدينة سان مارينو'], samename: true },
  lu: { name: 'لوكسمبورغ', aliases: ['لوكسمبورج', 'مدينة لوكسمبورغ', 'لوكسمبورغ العاصمة'], samename: true },
  mx: { aliases: ['مكسيكو', 'مكسيكو سيتي', 'ميكسيكو سيتي', 'مدينة المكسيك'] },
  gt: { samename: true, aliases: ['غواتيمالا', 'جواتيمالا', 'مدينة غواتيمالا'] },
  nr: { name: 'يارين', aliases: ['ضاحية يارين'] },
  ki: { name: 'تاراوا', aliases: ['جنوب تاراوا'] },
  gq: { name: 'مالابو', aliases: [], pop: 297_000, lat: 3.8, elev: 40, coast: true, river: false },
  in: { name: 'نيودلهي', aliases: ['نيو دلهي', 'دلهي', 'دلهي الجديدة'], pop: 16_800_000 },
  us: { name: 'واشنطن', aliases: ['واشنطن العاصمة', 'واشنطن دي سي'] },
  kr: { name: 'سيول', aliases: ['سول', 'سيئول'] },
  np: { name: 'كاتماندو', aliases: ['كتمندو'] },
  mk: { name: 'سكوبيه', aliases: ['إسكوبية', 'سكوبي'] },
  si: { name: 'ليوبليانا', aliases: ['لبلانة'] },
  li: { name: 'فادوز', aliases: ['فادوتس'] },
  jo: { name: 'عمّان', aliases: ['مدينة عمّان'] },
  cf: { name: 'بانغي', aliases: ['بنغي', 'بانجي'] },
  mg: { name: 'أنتاناناريفو', aliases: ['أنتانانريفو', 'تاناناريف'] },
  td: { name: 'إنجامينا', aliases: ['انجمينا', 'نجامينا'] },
  my: { pop: 2_000_000, aliases: ['كوالا لمبور', 'كوالالامبور'] },
  th: { pop: 10_500_000, aliases: ['بنكوك'] },
  cy: { pop: 330_000, river: false },
  ve: { name: 'كاراكاس', aliases: ['كراكاس'] },
  uy: { name: 'مونتيفيديو', aliases: ['مونتفيدو'] },
  sn: { name: 'داكار', aliases: ['دكار'] },
  bd: { aliases: ['داكا', 'ضاكا'] },
  pw: { name: 'نجيرولمود', aliases: ['نغيرولمود', 'ملكيوك'], pop: 400, lat: 7.5, elev: 60, coast: false, river: false },
  ni: { pop: 1_055_000, lat: 12.1, elev: 83, coast: false, river: false },
  // Coasts and rivers: what people know (Athens and Lisbon are on the sea, Rome is not).
  gr: { coast: true }, pt: { coast: true }, it: { coast: false }, pe: { coast: true }, bj: { coast: true }, gw: { coast: true },
  jp: { river: true }, cn: { river: false, aliases: ['بيجين', 'بيجينغ'] }, cu: { river: false }, bo: { river: false }, br: { river: false },
  fi: { river: false }, va: { river: false },
  // More of the names people type.
  ru: { aliases: ['موسكوا'] }, ua: { aliases: ['كيف', 'كييڤ'] }, pl: { aliases: ['وارشو', 'وارشفا'] }, cz: { aliases: ['براها'] },
  dk: { aliases: ['كوبنهاجن', 'كوبنهاقن'] }, is: { aliases: ['ريكجافيك', 'ريجيافيك'] }, nl: { aliases: ['امستردام', 'أمستردم'] },
  ar: { aliases: ['بوينس ايرس', 'بيونس آيرس', 'بوينس أيرس'] }, cl: { aliases: ['سانتياجو', 'سنتياغو'] }, co: { aliases: ['بوجوتا', 'بوقوتا'] },
  ng: { aliases: ['ابوجا'] }, gh: { aliases: ['اكرا'] }, ke: { aliases: ['نايروبي'] }, et: { aliases: ['اديس ابابا'] },
  kp: { aliases: ['بيونغ يانغ', 'بيونج يانج'] }, tj: { aliases: ['دوشانبي', 'دوشنبه'] }, am: { aliases: ['يريڤان'] },
  pk: { aliases: ['اسلام اباد', 'إسلام اباد'] }, ca: { aliases: ['اوتاوا'] }, es: { aliases: ['مدريت'] }
};

/**
 * Capitals few people know (small and far away): «🔥 صعب», offered in «تبي تصعّبها؟». Small capitals
 * everyone knows are left easy.
 */
const KNOWN_SMALL = new Set(['ch', 'is', 'mt', 'mc', 'va', 'lu', 'nz', 'au', 'ad', 'sm', 'li', 'bs', 'cy', 'mv', 'bn', 'tn', 'bh', 'dj', 'km', 'ps', 'ca', 'jm', 'ie', 'ee', 'si', 'me', 'ba', 'no', 'fi', 'dk', 'lt', 'lv', 'sk', 'al', 'pt', 'gr', 'nl']);
const HARD_ANYWAY = new Set(['mm', 'bi', 'ci', 'bj', 'tz', 'kz', 'lk', 'pw', 'fm', 'nr', 'ki', 'tv', 'mh', 'sb', 'vu', 'to', 'ws', 'gq', 'st', 'cv', 'gw', 'sz', 'ls', 'bt', 'tl', 'sr', 'gy', 'bz', 'kn', 'lc', 'vc', 'gd', 'ag', 'dm', 'bb', 'tt']);

const num = (s?: string) => (s === undefined ? undefined : Number(s));
const isArabic = (s: string) => /^[؀-ۿ\s\-ـ']+$/.test(s);

async function main() {
  const countries = await wd.sparql(`SELECT ?c ?iso ?cAr ?lang ?type ?cont ?eu ?cap ?capEn WHERE { ${STATES} ?c wdt:P297 ?iso.
    OPTIONAL { ?c rdfs:label ?cAr FILTER(lang(?cAr)='ar') } OPTIONAL { ?c wdt:P37 ?lang }
    OPTIONAL { ?c wdt:P31 ?type FILTER(?type IN (wd:Q123480, wd:Q112099)) } OPTIONAL { ?c wdt:P30 ?cont }
    OPTIONAL { ?c wdt:P463 ?eu FILTER(?eu = wd:Q458) } OPTIONAL { ?c wdt:P36 ?cap. OPTIONAL { ?cap rdfs:label ?capEn FILTER(lang(?capEn)='en') } } }`);
  const table: Record<string, CityCountry> = {};
  const capitalOf: Record<string, string> = {};
  for (const r of countries) {
    const iso = r.iso.toLowerCase();
    if (!r.iso) continue;
    if (SKIP_COUNTRIES.has(r.iso)) continue;
    const c = (table[iso] ??= { name: COUNTRY_NAMES[iso]?.name ?? r.cAr ?? iso, cont: 'as', langs: [], ...(COUNTRY_NAMES[iso]?.also ? { also: COUNTRY_NAMES[iso].also } : {}), ...(ARAB[iso] ? { region: ARAB[iso] } : {}) } as CityCountry & { conts?: Set<Continent> });
    const cc = c as CityCountry & { conts?: Set<Continent> };
    if (r.lang && LANG[r.lang] && !c.langs.includes(LANG[r.lang])) c.langs.push(LANG[r.lang]);
    if (r.type === 'Q123480') c.landlocked = true;
    if (r.type === 'Q112099') c.island = true;
    if (r.eu) c.eu = true;
    if (r.cont && CONTINENT[r.cont]) (cc.conts ??= new Set()).add(CONTINENT[r.cont]);
    if (r.cap && (!capitalOf[iso] || CAPITAL_OF[iso] === r.capEn)) capitalOf[iso] = r.cap;
  }
  const capIds = Object.values(capitalOf);
  const values = `VALUES ?cap { ${capIds.map((q) => `wd:${q}`).join(' ')} }`;
  const labels = await wd.sparql(`SELECT ?cap ?ar ?en ?coord ?elev ?cont WHERE { ${values}
    OPTIONAL { ?cap rdfs:label ?ar FILTER(lang(?ar)='ar') } OPTIONAL { ?cap rdfs:label ?en FILTER(lang(?en)='en') }
    OPTIONAL { ?cap wdt:P625 ?coord } OPTIONAL { ?cap wdt:P2044 ?elev } OPTIONAL { ?cap wdt:P30 ?cont } }`);
  const pops = await wd.sparql(`SELECT ?cap ?pop ?date WHERE { ${values} ?cap p:P1082 ?s. ?s ps:P1082 ?pop. OPTIONAL { ?s pq:P585 ?date } }`);
  const water = await wd.sparql(`SELECT ?cap ?w ?cls WHERE { ${values} ?cap wdt:P206 ?w. ?w wdt:P31 ?cls. }`);
  const alts = await wd.sparql(`SELECT ?cap ?alt WHERE { ${values} ?cap skos:altLabel ?alt FILTER(lang(?alt)='ar') }`);

  for (const [iso, fix] of Object.entries(COUNTRY_FIXES)) if (table[iso]) Object.assign(table[iso], fix);
  const out: { id: string; name: string; aliases: string[]; facts: CityFacts; hard?: boolean }[] = [];
  for (const [iso, qid] of Object.entries(capitalOf)) {
    const c = table[iso] as CityCountry & { conts?: Set<Continent> };
    const rows = labels.filter((r) => r.cap === qid);
    const first = rows[0] ?? {};
    // The capital's own continent decides for countries on two (Moscow in Europe, Ankara in Asia).
    const own = rows.map((r) => CONTINENT[r.cont]).find(Boolean);
    c.cont = COUNTRY_FIXES[iso]?.cont ?? own ?? [...(c.conts ?? [])][0] ?? 'as';
    const coord = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(first.coord ?? '');
    const lat = coord ? Math.round(Number(coord[2]) * 10) / 10 : 0;
    const p = pops.filter((r) => r.cap === qid).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || Number(b.pop) - Number(a.pop))[0];
    const ws = water.filter((r) => r.cap === qid);
    const { name: fixedName, aliases: moreAliases, ...fixedFacts } = FIXES[iso] ?? {};
    const name = fixedName ?? first.ar ?? first.en;
    // A renamed city's Wikidata aliases may name its old centre: only the corrections' are kept then.
    const wdAliases = fixedName ? [] : alts.filter((r) => r.cap === qid).map((r) => r.alt);
    const aliases = [...new Set([...(moreAliases ?? []), ...wdAliases])]
      .filter((a) => isArabic(a) && !a.includes('،') && a.length <= 25 && normalizeArabic(a) !== normalizeArabic(name))
      .filter((a, i, all) => all.findIndex((b) => normalizeArabic(b) === normalizeArabic(a)) === i)
      .slice(0, 8);
    const facts = cleanCityFacts({
      country: iso,
      capital: true,
      pop: Math.round(num(p?.pop) ?? 0),
      lat,
      ...(first.elev ? { elev: Math.round(Number(first.elev)) } : {}),
      ...(ws.some((w) => SEAS.has(w.cls)) ? { coast: true } : {}),
      ...(ws.some((w) => RIVERS.has(w.cls)) ? { river: true } : {}),
      ...(normalizeArabic(name) === normalizeArabic(c.name) ? { samename: true } : {}),
      qid,
      ...fixedFacts,
    }, table);
    if (!facts) { log(`  skipped ${name} (${iso}): facts`); continue; }
    const hard = HARD_ANYWAY.has(iso) || (!c.region && facts.pop < 300_000 && !KNOWN_SMALL.has(iso));
    out.push({ id: `cy_${iso}`, name, aliases, facts, ...(hard ? { hard: true } : {}) });
  }
  for (const c of Object.values(table) as unknown as Record<string, unknown>[]) {
    delete c.conts;
    for (const k of ['eu', 'island', 'landlocked']) if (!c[k]) delete c[k];
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  for (const x of out) {
    const f = x.facts;
    console.log([x.hard ? '🔥' : '', x.name, table[f.country].name, table[f.country].cont, f.pop, f.lat, f.elev ?? '-', f.coast ? 'بحر' : '', f.river ? 'نهر' : '', f.samename ? '=' : '', table[f.country].langs.join(','), x.aliases.join('،')].join(' | '));
  }
  log(`${out.length} capitals`);
  if (write) {
    const sorted = Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync('content/cities/countries.json', JSON.stringify(sorted, null, 1) + '\n');
    writeFileSync('content/cities/cities.json', JSON.stringify(out, null, 1) + '\n');
    log('written content/cities/');
  }
}

main();
