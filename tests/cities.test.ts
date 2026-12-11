// The cities section (the capitals of the world): the facts, the answers worked out from them, the
// built-in list, adding one from the panel, and importing a file.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import { CITY_COUNTRIES, cityHint, cityItem, cleanCityFacts, deriveCityAnswers, flagOf, type CityFacts } from '../src/shared/cities';
import type { ContentPack } from '../src/shared/content';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import { readFactsImport, sectionImportPrompt } from '../src/shared/contentImport';
import { applySuggestion, type NewItemData } from '../src/shared/contentReview';
import { upsertSectionItem } from '../src/shared/sectionAdmin';
import { FACT_SECTIONS, PLAYABLE_SECTIONS } from '../src/shared/sections';

const capitals = DEFAULT_CONTENT.items.filter((i) => i.section === 'cities');
const byName = (name: string) => capitals.find((i) => i.name === name)!;
const answer = (name: string, attr: string) => {
  const i = byName(name);
  return i.yes.includes(attr) ? 'yes' : i.sometimes.includes(attr) ? 'sometimes' : 'no';
};

describe('the built-in capitals', () => {
  it('every country has its capital, once, with well-formed facts', () => {
    expect(capitals.length).toBe(Object.keys(CITY_COUNTRIES).length);
    expect(new Set(capitals.map((i) => (i.facts as CityFacts).country)).size).toBe(capitals.length);
    for (const i of capitals) expect(cleanCityFacts(i.facts), i.name).toEqual(i.facts);
    expect(capitals.every((i) => i.yes.includes('cy_capital'))).toBe(true);
  });

  it('the section is registered and playable', () => {
    expect(PLAYABLE_SECTIONS).toContain('cities');
    expect(FACT_SECTIONS.cities.one).toBe('عاصمة');
    expect(checkContent(tidyContent(DEFAULT_CONTENT)).errors).toEqual([]);
  });

  it('works out where it is', () => {
    expect(answer('الرياض', 'cy_arab')).toBe('yes');
    expect(answer('الرياض', 'cy_reg_gulf')).toBe('yes');
    expect(answer('الرياض', 'cy_cont_as')).toBe('yes');
    expect(answer('الرياض', 'cy_cty_sa')).toBe('yes');
    expect(answer('الرياض', 'cy_lang_ar')).toBe('yes');
    expect(answer('القاهرة', 'cy_cont_af')).toBe('yes');
    expect(answer('القاهرة', 'cy_reg_gulf')).toBe('no');
    expect(answer('باريس', 'cy_eu')).toBe('yes');
    expect(answer('لندن', 'cy_eu')).toBe('no');
    expect(answer('موسكو', 'cy_cont_eu')).toBe('yes');
    expect(answer('أنقرة', 'cy_cont_as')).toBe('yes');
  });

  it('works out the geography and size', () => {
    expect(answer('الكويت', 'cy_coast')).toBe('yes');
    expect(answer('الرياض', 'cy_coast')).toBe('no');
    expect(answer('القاهرة', 'cy_river')).toBe('yes');
    expect(answer('صنعاء', 'cy_high')).toBe('yes');
    expect(answer('كانبرا', 'cy_south')).toBe('yes');
    expect(answer('كيتو', 'cy_south')).toBe('sometimes'); // on the equator
    expect(answer('كيتو', 'cy_equator')).toBe('yes');
    expect(answer('ريكيافيك', 'cy_north')).toBe('yes');
    expect(answer('طوكيو', 'cy_pop_10m')).toBe('yes');
    expect(answer('الفاتيكان', 'cy_pop_small')).toBe('yes');
    expect(answer('برن', 'cy_landlocked')).toBe('yes');
  });

  it('knows capitals named like their country', () => {
    for (const name of ['الكويت', 'جيبوتي', 'سنغافورة', 'تونس', 'الجزائر العاصمة']) expect(answer(name, 'cy_samename'), name).toBe('yes');
    expect(answer('الرياض', 'cy_samename')).toBe('no');
  });

  it('players can type the usual other names', () => {
    expect(byName('أبو ظبي').aliases).toContain('أبوظبي');
    expect(byName('الكويت').aliases).toContain('مدينة الكويت');
    expect(byName('نيودلهي').aliases).toContain('نيو دلهي');
  });
});

describe('a city\'s facts', () => {
  const riyadh: CityFacts = { country: 'sa', capital: true, pop: 7_000_000, lat: 24.6, elev: 612 };

  it('keeps only well-formed facts', () => {
    expect(cleanCityFacts({ ...riyadh, extra: 1, coast: 'yes' })).toEqual(riyadh);
    expect(cleanCityFacts({ ...riyadh, country: 'xx' })).toBeNull();
    expect(cleanCityFacts({ ...riyadh, pop: 0 })).toBeNull();
    expect(cleanCityFacts({ country: 'sa', pop: 1000 })).toBeNull(); // no latitude
  });

  it('a city that is not a capital (for later, when the section holds all cities)', () => {
    const jeddah = deriveCityAnswers({ country: 'sa', pop: 3_750_000, lat: 21.5, coast: true });
    expect(jeddah.yes).not.toContain('cy_capital');
    expect(jeddah.yes).toEqual(expect.arrayContaining(['cy_cty_sa', 'cy_coast', 'cy_reg_gulf', 'cy_pop_1m']));
    expect(cityHint({ country: 'sa', pop: 3_750_000, lat: 21.5 }, () => 0)).toBe('مدينة عربية');
  });

  it('figures near a threshold answer «أحياناً»', () => {
    const near = deriveCityAnswers({ ...riyadh, pop: 1_050_000, elev: 1480 });
    expect(near.sometimes).toEqual(expect.arrayContaining(['cy_pop_1m', 'cy_high']));
  });

  it('the item has the flag and the continent', () => {
    const item = cityItem({ id: 'x', name: 'الرياض', aliases: [], facts: riyadh });
    expect(item.icon).toBe(flagOf('sa'));
    expect(item.icon).toBe('🇸🇦');
    expect(item.category).toBe('آسيا');
    expect(cityHint(riyadh, () => 0)).toBe('عاصمة عربية');
  });
});

describe('adding and importing cities', () => {
  const pack = (): ContentPack => JSON.parse(JSON.stringify(DEFAULT_CONTENT));

  it('the panel adds a city, and refuses a name already used', () => {
    const { pack: next, item } = upsertSectionItem(pack(), 'cities', { name: 'جدة', aliases: ['جده'], facts: { country: 'sa', pop: 3_750_000, lat: 21.5, coast: true } });
    expect(item.section).toBe('cities');
    expect(checkContent(tidyContent(next)).errors).toEqual([]);
    expect(() => upsertSectionItem(next, 'cities', { name: 'جده', aliases: [], facts: { country: 'sa', pop: 1000, lat: 21 } })).toThrow(/مستخدم/);
  });

  it('a file of cities becomes suggestions, approved into the section', () => {
    const p = pack();
    expect(sectionImportPrompt('cities', p)).toContain('sa | السعودية');
    const { suggestions, skipped } = readFactsImport({ section: 'cities', items: [
      { name: 'جدة', aliases: ['جده'], country: 'sa', pop: 3_750_000, lat: 21.5, coast: true },
      { name: 'الرياض', country: 'sa', pop: 7_000_000, lat: 24.6 },
      { name: 'مدينة بلا دولة', pop: 1000, lat: 10 },
    ] }, p, 'cities');
    expect(suggestions).toHaveLength(1);
    expect(skipped.map((x) => x.reason)).toEqual([expect.stringContaining('موجود'), expect.stringContaining('الدولة')]);
    expect((suggestions[0].data as NewItemData).yes).toContain('cy_coast');
    const next = applySuggestion(p, suggestions[0]);
    expect(next.items.find((i) => i.name === 'جدة')?.section).toBe('cities');
  });
});

describe('the country groups (religion, sub-regions, developed…)', () => {
  it('every group lists real countries, each once', async () => {
    const tags = (await import('../content/cities/country-tags.json')).default as unknown as Record<string, { yes: string[]; sometimes: string[] }>;
    for (const [tag, l] of Object.entries(tags)) {
      if (tag.startsWith('_')) continue;
      for (const iso of [...l.yes, ...l.sometimes]) expect(CITY_COUNTRIES[iso], `${tag}: ${iso}`).toBeDefined();
      expect(l.yes.filter((x) => l.sometimes.includes(x)), tag).toEqual([]);
    }
  });

  it('answers the new questions', () => {
    expect(answer('الرياض', 'cy_t_rel_muslim')).toBe('yes');
    expect(answer('روما', 'cy_t_rel_christian')).toBe('yes');
    expect(answer('بانكوك', 'cy_t_rel_buddhist')).toBe('yes');
    expect(answer('نيودلهي', 'cy_t_rel_hindu')).toBe('yes');
    expect(answer('وارسو', 'cy_t_eu_east')).toBe('yes');
    expect(answer('باريس', 'cy_t_eu_west')).toBe('yes');
    expect(answer('ستوكهولم', 'cy_t_eu_north')).toBe('yes');
    expect(answer('مدريد', 'cy_t_eu_south')).toBe('yes');
    expect(answer('طوكيو', 'cy_t_as_east')).toBe('yes');
    expect(answer('القاهرة', 'cy_t_af_north')).toBe('yes');
    expect(answer('برلين', 'cy_t_developed')).toBe('yes');
    expect(answer('القاهرة', 'cy_t_developed')).toBe('no');
    expect(answer('كييف', 'cy_t_war')).toBe('yes');
    expect(answer('عمّان', 'cy_t_monarchy')).toBe('yes');
    expect(answer('لندن', 'cy_t_left_drive')).toBe('yes');
    expect(answer('روما', 'cy_t_euro')).toBe('yes');
    expect(answer('لندن', 'cy_t_euro')).toBe('no');
    expect(answer('الرياض', 'cy_t_middle_east')).toBe('yes');
  });
});
