// The cars and brands sections: the facts, the answers worked out from them, the built-in lists, the
// questions, adding one from the panel, and importing a file.
import { describe, expect, it } from 'vitest';
import { BRAND_TAGS, brandGroup, brandHint, cleanBrandFacts, deriveBrandAnswers, FIELDS, type BrandFacts } from '../src/shared/brands';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import { CAR_TAGS, carGroup, carHint, carItem, cleanCarFacts, deriveCarAnswers, MAKES, type CarFacts } from '../src/shared/cars';
import type { ContentPack } from '../src/shared/content';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import { isFactImportSection, readFactsImport, sectionImportPrompt } from '../src/shared/contentImport';
import { applySuggestion, type NewItemData } from '../src/shared/contentReview';
import { upsertSectionItem } from '../src/shared/sectionAdmin';
import { CONTENT_SECTIONS, FACT_SECTIONS, PLAYABLE_SECTIONS } from '../src/shared/sections';
import { normalizeArabic } from '../src/shared/arabicNormalize';

const of = (section: string) => DEFAULT_CONTENT.items.filter((i) => i.section === section);
const answer = (section: string, name: string) => (attr: string) => {
  const i = of(section).find((x) => x.name === name);
  if (!i) throw new Error(`no ${name}`);
  return i.yes.includes(attr) ? 'yes' : i.sometimes.includes(attr) ? 'sometimes' : 'no';
};

describe('the sections are registered', () => {
  it('both are facts sections, playable, with their questions', () => {
    for (const id of ['cars', 'brands'] as const) {
      expect(PLAYABLE_SECTIONS).toContain(id);
      expect(CONTENT_SECTIONS).toContain(id);
      expect(isFactImportSection(id)).toBe(true);
      expect(DEFAULT_CONTENT.questions.filter((q) => q.section === id).length).toBeGreaterThan(50);
    }
    expect(FACT_SECTIONS.cars.one).toBe('سيارة');
    expect(FACT_SECTIONS.brands.one).toBe('براند');
    expect(checkContent(tidyContent(DEFAULT_CONTENT)).errors).toEqual([]);
  });

  it('every question asks about a property of its own section, and every id is unique', () => {
    const attrs = new Map(DEFAULT_CONTENT.attributes.map((a) => [a.id, a]));
    for (const q of DEFAULT_CONTENT.questions.filter((x) => x.section === 'cars' || x.section === 'brands')) {
      expect(attrs.get(q.attr)?.section, q.id).toBe(q.section);
    }
    const ids = DEFAULT_CONTENT.items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('no wording leads to two questions, and none is a model\'s or a brand\'s own name', () => {
    for (const section of ['cars', 'brands']) {
      const qs = DEFAULT_CONTENT.questions.filter((q) => q.section === section);
      const owner = new Map<string, string>();
      for (const q of qs) for (const v of new Set(q.variants.map(normalizeArabic))) {
        expect(owner.get(v), `${section}: «${v}» in ${q.id}`).toBeUndefined();
        owner.set(v, q.id);
      }
      // A maker's name may match its own question (همر, ميني); a brand's name never asks about a field.
      const makerQuestion = (id: string) => id.startsWith('caq_m_');
      for (const i of of(section)) for (const n of [i.name, ...i.aliases].map(normalizeArabic)) {
        const q = owner.get(n);
        if (q) expect(makerQuestion(q) && i.yes.includes(q.replace('caq_', 'ca_')), `${section}: «${n}» (${i.name}) is a wording of ${q}`).toBe(true);
      }
    }
  });

  it('no two models or brands share a name players type', () => {
    for (const section of ['cars', 'brands']) {
      const seen = new Map<string, string>();
      for (const i of of(section)) {
        for (const n of new Set([i.name, ...i.aliases].map(normalizeArabic))) {
          expect(seen.get(n), `${section}: «${n}» in ${i.name}`).toBeUndefined();
          seen.set(n, i.name);
        }
      }
    }
  });
});

describe('the built-in cars', () => {
  const cars = of('cars');
  const a = (name: string) => answer('cars', name);

  it('a long Gulf-focused list with well-formed facts', () => {
    expect(cars.length).toBeGreaterThanOrEqual(120);
    for (const i of cars) expect(cleanCarFacts(i.facts), i.name).toEqual(i.facts);
    const gulf = cars.filter((i) => (i.facts as CarFacts).tags.includes('gulf'));
    expect(gulf.length).toBeGreaterThan(25);
  });

  it('works out the maker and its country', () => {
    expect(a('لاندكروزر')('ca_m_toyota')).toBe('yes');
    expect(a('لاندكروزر')('ca_c_jp')).toBe('yes');
    expect(a('لاندكروزر')('ca_asia')).toBe('yes');
    expect(a('جي كلاس')('ca_c_de')).toBe('yes');
    expect(a('جي كلاس')('ca_europe')).toBe('yes');
    expect(a('تاهو')('ca_c_us')).toBe('yes');
    expect(a('تاهو')('ca_europe')).toBe('no');
    expect(a('رانجلر')('ca_m_jeep')).toBe('yes');
  });

  it('works out the body, class, engine and history', () => {
    expect(a('شاص')('ca_b_pickup')).toBe('yes');
    expect(a('كامري')('ca_b_sedan')).toBe('yes');
    expect(a('كامري')('ca_hybrid')).toBe('sometimes');
    expect(a('تسلا موديل 3')('ca_ev')).toBe('yes');
    expect(a('شيرون')('ca_super')).toBe('yes');
    expect(a('شيرون')('ca_t_fast')).toBe('yes'); // a super car is fast
    expect(a('موستنج')('ca_t_twodoor')).toBe('yes'); // a coupe has two doors
    expect(a('كابرس')('ca_current')).toBe('no');
    expect(a('بيتل')('ca_pre1990')).toBe('yes');
    expect(a('سايبرترك')('ca_post2010')).toBe('yes');
    expect(a('لاندكروزر')('ca_t_v8')).toBe('sometimes');
    expect(a('كامري')('ca_luxury')).toBe('no');
    expect(a('سي كلاس')('ca_luxury')).toBe('yes');
  });

  it('keeps only well-formed facts', () => {
    const f: CarFacts = { make: 'toyota', body: 'suv', cls: 'mid', size: 'large', fuel: 'gas', from: 1951, tags: ['awd'] };
    expect(cleanCarFacts({ ...f, extra: 1 })).toEqual(f);
    expect(cleanCarFacts({ ...f, make: 'nope' })).toBeNull();
    expect(cleanCarFacts({ ...f, from: 1500 })).toBeNull();
    expect(cleanCarFacts({ ...f, tags: ['awd', 'flying'], some: ['awd', 'v8'] })).toEqual({ ...f, some: ['v8'] }); // yes wins
    expect(cleanCarFacts({ ...f, to: 1900 })).toEqual(f); // ended before it began
    expect(cleanCarFacts({ ...f, fuel: 'ev', hybridOption: true })).toEqual({ ...f, fuel: 'ev' });
  });

  it('the item, the hint and the group', () => {
    const f: CarFacts = { make: 'ferrari', body: 'coupe', cls: 'super', size: 'small', fuel: 'gas', from: 2009, tags: [] };
    const item = carItem({ id: 'x', name: 'x', aliases: [], facts: f });
    expect(item.icon).toBe('🏎️');
    expect(item.category).toBe('فيراري');
    expect(carHint(f, () => 0)).toBe('سيارة إيطالية');
    expect(carGroup(f)).toBe('it');
    expect(deriveCarAnswers(f).yes).toEqual(expect.arrayContaining(['ca_m_ferrari', 'ca_c_it', 'ca_t_sports']));
  });

  it('the maker «جيب» has its own wording, apart from the SUV question', () => {
    const qs = DEFAULT_CONTENT.questions.filter((q) => q.section === 'cars');
    const maker = qs.find((q) => q.attr === 'ca_m_jeep')!;
    const suv = qs.find((q) => q.attr === 'ca_b_suv')!;
    expect(maker.variants).not.toContain('جيب');
    expect(suv.variants).toContain('جيب');
    expect(Object.keys(MAKES).length).toBeGreaterThan(40);
    expect(Object.keys(CAR_TAGS).length).toBeGreaterThan(15);
  });
});

describe('the built-in brands', () => {
  const brands = of('brands');
  const a = (name: string) => answer('brands', name);
  const now = new Date('2026-12-11');

  it('Saudi brands first, then the Gulf and the world, with well-formed facts', () => {
    expect(brands.length).toBeGreaterThanOrEqual(120);
    for (const i of brands) expect(cleanBrandFacts(i.facts), i.name).toEqual(i.facts);
    const groups = brands.map((i) => brandGroup(i.facts as BrandFacts));
    expect(groups.filter((g) => g === 'sa').length).toBeGreaterThan(35);
    expect(groups.filter((g) => g === 'world').length).toBeGreaterThan(50);
    expect(brands.some((i) => (i.facts as BrandFacts).fields.includes('cars'))).toBe(true); // car brands are welcome too
  });

  it('works out the field, the country and the price', () => {
    expect(a('المراعي')('br_f_dairy')).toBe('yes');
    expect(a('المراعي')('br_c_sa')).toBe('yes');
    expect(a('المراعي')('br_gulf')).toBe('yes');
    expect(a('المراعي')('br_arab')).toBe('yes');
    expect(a('البيك')('br_f_restaurant')).toBe('yes');
    expect(a('بيبسي')('br_f_drink')).toBe('yes'); // a soda is a drink
    expect(a('بيبسي')('br_c_us')).toBe('yes');
    expect(a('بيبسي')('br_gulf')).toBe('no');
    expect(a('سامسونج')('br_f_electronics')).toBe('yes'); // phones are electronics
    expect(a('سامسونج')('br_asia')).toBe('yes');
    expect(a('شانيل')('br_europe')).toBe('yes');
    expect(a('شانيل')('br_luxury')).toBe('yes');
    expect(a('نايكي')('br_f_sport')).toBe('yes');
    expect(deriveBrandAnswers({ country: 'us', fields: ['sport'], founded: 1964, tier: 'mid', tags: [] }).sometimes).toContain('br_f_clothes');
    expect(a('سناب شات')('br_f_app')).toBe('yes'); // social is an app
  });

  it('the age is worked out for today', () => {
    const f: BrandFacts = { country: 'us', fields: ['soda'], founded: 1920, tier: 'cheap', tags: [] };
    expect(deriveBrandAnswers(f, now).yes).toContain('br_old100');
    expect(deriveBrandAnswers(f, new Date('2020-06-01')).sometimes).toContain('br_old100'); // 100 years: near the line
    expect(deriveBrandAnswers(f, new Date('2015-06-01')).yes).not.toContain('br_old100');
    expect(deriveBrandAnswers(f, now).yes).toContain('br_pre1950');
    expect(deriveBrandAnswers({ ...f, founded: 2016 }, now).yes).toContain('br_post2000');
  });

  it('keeps only well-formed facts', () => {
    const f: BrandFacts = { country: 'sa', fields: ['dairy'], founded: 1977, tier: 'cheap', tags: ['green'] };
    expect(cleanBrandFacts({ ...f, x: 1 })).toEqual(f);
    expect(cleanBrandFacts({ ...f, country: 'zz' })).toBeNull();
    expect(cleanBrandFacts({ ...f, fields: ['nothing'] })).toBeNull();
    expect(cleanBrandFacts({ ...f, tier: 'free' })).toBeNull();
    expect(brandHint(f, () => 0)).toBe('مجالها: ألبان');
    expect(Object.keys(FIELDS).length).toBeGreaterThan(20);
    expect(Object.keys(BRAND_TAGS).length).toBeGreaterThan(12);
  });
});

describe('adding and importing', () => {
  const pack = (): ContentPack => JSON.parse(JSON.stringify(DEFAULT_CONTENT));

  it('the panel adds a model and a brand, and refuses a name already used', () => {
    const car = upsertSectionItem(pack(), 'cars', { name: 'نيسان كيكس', aliases: ['كيكس'], facts: { make: 'nissan', body: 'suv', cls: 'economy', size: 'small', fuel: 'gas', from: 2016, tags: ['crossover'] } });
    expect(car.item.id).toMatch(/^ca_n/);
    expect(car.item.yes).toEqual(expect.arrayContaining(['ca_m_nissan', 'ca_c_jp', 'ca_t_crossover']));
    expect(checkContent(tidyContent(car.pack)).errors).toEqual([]);
    expect(() => upsertSectionItem(car.pack, 'cars', { name: 'كيكس', aliases: [], facts: car.item.facts as never })).toThrow(/مستخدم/);
    expect(() => upsertSectionItem(pack(), 'cars', { name: 'بلا شركة', aliases: [], facts: { body: 'suv' } })).toThrow(/ناقصة/);

    const brand = upsertSectionItem(pack(), 'brands', { name: 'كاريبو كوفي', aliases: [], facts: { country: 'us', fields: ['cafe'], founded: 1992, tier: 'mid', tags: ['apporder'] } });
    expect(brand.item.id).toMatch(/^br_n/);
    expect(brand.item.icon).toBe('☕');
    expect(checkContent(tidyContent(brand.pack)).errors).toEqual([]);
  });

  it('a file of models becomes suggestions, approved into the section', () => {
    const p = pack();
    const prompt = sectionImportPrompt('cars', p);
    expect(prompt).toContain('toyota | تويوتا');
    expect(prompt).toContain('لاندكروزر'); // the existing ones, not to repeat
    const { suggestions, skipped } = readFactsImport({ section: 'cars', items: [
      { name: 'نيسان كيكس', make: 'nissan', body: 'suv', cls: 'economy', size: 'small', from: 2016, tags: ['crossover'] },
      { name: 'كامري', make: 'toyota', body: 'sedan', cls: 'mid', size: 'mid', from: 1982 },
      { name: 'سيارة ناقصة', make: 'toyota' },
    ] }, p, 'cars');
    expect(suggestions).toHaveLength(1);
    expect(skipped.map((x) => x.reason)).toEqual([expect.stringContaining('موجود'), expect.stringContaining('الشركة')]);
    expect((suggestions[0].data as NewItemData).yes).toContain('ca_m_nissan');
    expect(applySuggestion(p, suggestions[0]).items.find((i) => i.name === 'نيسان كيكس')?.section).toBe('cars');
  });

  it('a file of brands becomes suggestions', () => {
    const p = pack();
    expect(sectionImportPrompt('brands', p)).toContain('dairy | ألبان');
    const { suggestions, skipped } = readFactsImport({ section: 'brands', items: [
      { name: 'كاريبو كوفي', country: 'us', fields: ['cafe'], founded: 1992, tier: 'mid' },
      { name: 'المراعي', country: 'sa', fields: ['dairy'], founded: 1977, tier: 'cheap' },
    ] }, p, 'brands');
    expect(suggestions).toHaveLength(1);
    expect(skipped[0].reason).toContain('موجود');
    expect((suggestions[0].data as NewItemData).yes).toEqual(expect.arrayContaining(['br_f_cafe', 'br_c_us']));
  });
});
