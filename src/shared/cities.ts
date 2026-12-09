// The cities section: hide a city (the capitals of the world for now) and find it with questions about
// where it is, its country, its size and its geography.
//
// Like the artists, a city is stored as a few facts (CityFacts) and the answers to every question are
// worked out from them by code (deriveCityAnswers). What belongs to the country (continent, Arab
// region, official languages, island or landlocked) is in the country table (content/cities/
// countries.json), so a city only says which country it is in. Every built-in city is a capital
// (capital: true); other cities can be added with capital left out, and the section's name changed
// from «عواصم» to «مدن» in sectionLabels.ts: the questions already ask «هل هي عاصمة؟».
import countriesJson from '../../content/cities/countries.json';
import type { Attribute, Item, Question } from './types';

export const CITIES = 'cities' as const;

/* ---------------- Tables ---------------- */

export type Continent = 'as' | 'af' | 'eu' | 'na' | 'sa' | 'oc';
export const CITY_CONTINENTS: Record<Continent, { name: string; q: string; variants: string[] }> = {
  as: { name: 'آسيا', q: 'هل هي في آسيا؟', variants: ['آسيا', 'اسيا', 'في قارة آسيا', 'آسيوية', 'مدينة آسيوية'] },
  af: { name: 'أفريقيا', q: 'هل هي في أفريقيا؟', variants: ['أفريقيا', 'افريقيا', 'في قارة أفريقيا', 'أفريقية', 'مدينة أفريقية', 'إفريقيا'] },
  eu: { name: 'أوروبا', q: 'هل هي في أوروبا؟', variants: ['أوروبا', 'اوروبا', 'في قارة أوروبا', 'أوروبية', 'مدينة أوروبية'] },
  na: { name: 'أمريكا الشمالية', q: 'هل هي في أمريكا الشمالية؟', variants: ['أمريكا الشمالية', 'امريكا الشمالية', 'أمريكا الوسطى', 'الكاريبي', 'في الكاريبي'] },
  sa: { name: 'أمريكا الجنوبية', q: 'هل هي في أمريكا الجنوبية؟', variants: ['أمريكا الجنوبية', 'امريكا الجنوبية', 'أمريكا اللاتينية', 'لاتينية'] },
  oc: { name: 'أوقيانوسيا', q: 'هل هي في أستراليا وأوقيانوسيا؟', variants: ['أوقيانوسيا', 'أستراليا', 'قارة أستراليا', 'جزر المحيط الهادئ', 'المحيط الهادي'] },
};

/** Arab regions with their own question (Egypt and Iraq are one country each: their country's question asks it). */
export type Region = 'gulf' | 'iraq' | 'levant' | 'egypt' | 'maghreb' | 'other';
const REGION_QUESTIONS: Partial<Record<Region, { label: string; q: string; variants: string[] }>> = {
  gulf: { label: 'خليجية', q: 'هل هي في الخليج؟', variants: ['خليجية', 'خليجي', 'في دول الخليج', 'في الخليج العربي', 'من دول مجلس التعاون'] },
  levant: { label: 'شامية', q: 'هل هي في بلاد الشام؟', variants: ['شامية', 'في الشام', 'في بلاد الشام', 'سوريا أو لبنان أو الأردن أو فلسطين'] },
  maghreb: { label: 'مغاربية', q: 'هل هي في المغرب العربي؟', variants: ['مغاربية', 'في المغرب العربي', 'في شمال أفريقيا', 'في دول المغرب'] },
};

/** Official languages with a question. */
export type Lang = 'ar' | 'en' | 'fr' | 'es' | 'pt';
export const LANGS: Record<Lang, { name: string; variants: string[] }> = {
  ar: { name: 'العربية', variants: ['يتكلمون عربي', 'يتكلمون العربية', 'لغتها العربية', 'لغتهم عربية', 'يتحدثون العربية'] },
  en: { name: 'الإنجليزية', variants: ['يتكلمون انجليزي', 'يتكلمون الإنجليزية', 'لغتها الإنجليزية', 'لغتهم انجليزي', 'يتحدثون الإنجليزية'] },
  fr: { name: 'الفرنسية', variants: ['يتكلمون فرنسي', 'يتكلمون الفرنسية', 'لغتها الفرنسية', 'لغتهم فرنسي', 'يتحدثون الفرنسية', 'فرنكوفونية'] },
  es: { name: 'الإسبانية', variants: ['يتكلمون اسباني', 'يتكلمون الإسبانية', 'لغتها الإسبانية', 'لغتهم اسباني', 'يتحدثون الإسبانية'] },
  pt: { name: 'البرتغالية', variants: ['يتكلمون برتغالي', 'يتكلمون البرتغالية', 'لغتها البرتغالية', 'لغتهم برتغالي', 'يتحدثون البرتغالية'] },
};

export interface CityCountry {
  name: string;
  also?: string[];
  cont: Continent;
  /** Arab countries: their region. */
  region?: Region;
  /** Official languages among LANGS. */
  langs: Lang[];
  island?: boolean;
  landlocked?: boolean;
  /** In the European Union. */
  eu?: boolean;
}

/** Every country of the world (ISO code → its facts). */
export const CITY_COUNTRIES = countriesJson as Record<string, CityCountry>;

/** 🇸🇦 from "sa". */
export const flagOf = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));

/* ---------------- A city's facts ---------------- */

export interface CityFacts {
  /** CITY_COUNTRIES key. */
  country: string;
  /** The country's capital. */
  capital?: boolean;
  /** People living in the city itself (not the metropolitan area). */
  pop: number;
  /** Latitude (north positive), one decimal. */
  lat: number;
  /** Height above the sea, in metres. */
  elev?: number;
  /** On a sea or an ocean (or one of their gulfs and bays). */
  coast?: boolean;
  /** A river runs through it or by it. */
  river?: boolean;
  /** Has the same name as its country (الكويت، جيبوتي، سنغافورة…). */
  samename?: boolean;
  /** Wikidata item ("Q…"). */
  qid?: string;
  /** When the facts were last checked, "YYYY-MM". */
  checked?: string;
}

/** Keep only well-formed facts (from the admin panel, an imported file or the data script). */
export function cleanCityFacts(raw: unknown, countries: Record<string, CityCountry> = CITY_COUNTRIES): CityFacts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const country = String(r.country ?? '').toLowerCase();
  if (!countries[country]) return null;
  const pop = Math.round(Number(r.pop));
  if (!(pop >= 100 && pop <= 60_000_000)) return null;
  const lat = Math.round(Number(r.lat) * 10) / 10;
  if (!(r.lat !== undefined && r.lat !== '' && lat >= -90 && lat <= 90)) return null;
  const elev = Math.round(Number(r.elev));
  const checked = /^\d{4}-\d{2}$/.test(String(r.checked ?? '')) ? String(r.checked) : undefined;
  const qid = /^Q\d{1,12}$/.test(String(r.qid ?? '')) ? String(r.qid) : undefined;
  return {
    country,
    ...(r.capital === true ? { capital: true } : {}),
    pop,
    lat,
    ...(r.elev !== undefined && r.elev !== '' && elev >= -500 && elev <= 6000 ? { elev } : {}),
    ...(r.coast === true ? { coast: true } : {}),
    ...(r.river === true ? { river: true } : {}),
    ...(r.samename === true ? { samename: true } : {}),
    ...(qid ? { qid } : {}),
    ...(checked ? { checked } : {}),
  };
}

/* ---------------- Properties and questions ---------------- */

const A = (id: string, label: string): Attribute => ({ id, label, section: CITIES });
const Q = (id: string, attr: string, text: string, variants: string[]): Question => ({ id, attr, text, variants: [...new Set(variants)], section: CITIES });

/** Every cities property with its question (ids: attributes cy_…, questions cq_…). */
export function citiesContent(): { attributes: Attribute[]; questions: Question[] } {
  const attributes: Attribute[] = [];
  const questions: Question[] = [];
  const add = (attr: string, label: string, text: string, variants: string[]) => {
    attributes.push(A(attr, label));
    questions.push(Q(attr.replace(/^cy_/, 'cq_'), attr, text, variants));
  };

  add('cy_capital', 'عاصمة', 'هل هي عاصمة دولة؟', ['عاصمة', 'هل هي عاصمة', 'عاصمة دولة', 'عاصمة بلد', 'عاصمة بلدها']);
  // Where
  add('cy_arab', 'عربية', 'هل هي مدينة عربية؟', ['عربية', 'مدينة عربية', 'في دولة عربية', 'في الوطن العربي', 'في بلد عربي', 'في العالم العربي']);
  for (const [id, r] of Object.entries(REGION_QUESTIONS)) add(`cy_reg_${id}`, r.label, r.q, r.variants);
  for (const [id, c] of Object.entries(CITY_CONTINENTS)) add(`cy_cont_${id}`, `في ${c.name}`, c.q, c.variants);
  add('cy_eu', 'في الاتحاد الأوروبي', 'هل دولتها في الاتحاد الأوروبي؟', ['الاتحاد الأوروبي', 'في الاتحاد الاوروبي', 'دولة أوروبية في الاتحاد', 'عملتها اليورو']);
  for (const [id, c] of Object.entries(CITY_COUNTRIES)) {
    add(`cy_cty_${id}`, `في ${c.name}`, `هل هي في ${c.name}؟`, [`في ${c.name}`, `عاصمة ${c.name}`, `من ${c.name}`, `مدينة في ${c.name}`, ...(c.also ?? []).map((a) => `في ${a}`)]);
  }
  // Geography
  add('cy_coast', 'على البحر', 'هل هي على البحر؟', ['على البحر', 'ساحلية', 'مدينة ساحلية', 'فيها بحر', 'تطل على البحر', 'على المحيط', 'فيها شاطئ', 'على الساحل']);
  add('cy_river', 'يمر بها نهر', 'هل يمر بها نهر؟', ['فيها نهر', 'على نهر', 'يمر فيها نهر', 'نهر', 'على ضفاف نهر']);
  add('cy_high', 'مرتفعة', 'هل هي مرتفعة عن سطح البحر (أكثر من 1500 متر)؟', ['مرتفعة', 'في الجبال', 'جبلية', 'على جبل', 'عالية عن سطح البحر', 'في منطقة مرتفعة']);
  add('cy_south', 'جنوب خط الاستواء', 'هل هي جنوب خط الاستواء؟', ['جنوب خط الاستواء', 'نصف الكرة الجنوبي', 'في النصف الجنوبي', 'تحت خط الاستواء']);
  add('cy_equator', 'قريبة من خط الاستواء', 'هل هي قريبة من خط الاستواء؟', ['خط الاستواء', 'قرب خط الاستواء', 'استوائية', 'مدينة استوائية', 'على خط الاستواء']);
  add('cy_north', 'في أقصى الشمال', 'هل هي في أقصى الشمال؟', ['أقصى الشمال', 'في الشمال البعيد', 'قريبة من القطب الشمالي', 'شمال العالم']);
  // The country
  add('cy_island', 'دولتها جزيرة', 'هل دولتها جزيرة أو جزر؟', ['جزيرة', 'في جزيرة', 'دولة جزرية', 'على جزيرة', 'دولة جزر', 'بلدها جزيرة']);
  add('cy_landlocked', 'دولتها بلا بحر', 'هل دولتها بلا بحر؟', ['دولة حبيسة', 'دولتها حبيسة', 'بلدها ما فيه بحر', 'ليس لدولتها بحر', 'دولة بدون بحر', 'دولة مغلقة']);
  for (const [id, l] of Object.entries(LANGS)) add(`cy_lang_${id}`, `لغتها ${l.name}`, `هل لغتهم الرسمية ${l.name}؟`, l.variants);
  // Size
  add('cy_pop_small', 'أقل من 200 ألف', 'هل يسكنها أقل من 200 ألف نسمة؟', ['صغيرة', 'مدينة صغيرة', 'سكانها قليلون', 'أقل من 200 ألف']);
  add('cy_pop_1m', 'أكثر من مليون', 'هل يسكنها أكثر من مليون نسمة؟', ['أكثر من مليون', 'سكانها فوق المليون', 'مدينة كبيرة', 'مليون نسمة', 'كبيرة']);
  add('cy_pop_5m', 'أكثر من 5 ملايين', 'هل يسكنها أكثر من 5 ملايين نسمة؟', ['أكثر من 5 ملايين', 'أكثر من خمسة ملايين', 'سكانها فوق 5 ملايين']);
  add('cy_pop_10m', 'أكثر من 10 ملايين', 'هل يسكنها أكثر من 10 ملايين نسمة؟', ['أكثر من 10 ملايين', 'أكثر من عشرة ملايين', 'مدينة ضخمة', 'من أكبر مدن العالم', 'مزدحمة جداً']);
  // The name
  add('cy_samename', 'اسمها اسم دولتها', 'هل اسمها نفس اسم دولتها؟', ['اسمها نفس اسم الدولة', 'نفس اسم بلدها', 'اسمها اسم دولتها', 'الدولة والعاصمة نفس الاسم']);
  return { attributes, questions };
}

/* ---------------- Facts → answers ---------------- */

/** «نعم» well past a threshold, «أحياناً» near it (figures differ from one source to another), else «لا». */
function band(value: number, from: number, margin: number): 'yes' | 'sometimes' | 'no' {
  if (value >= from + margin) return 'yes';
  if (value > from - margin) return 'sometimes';
  return 'no';
}

/** The properties that are true ("yes") or partly true ("sometimes") for a city. */
export function deriveCityAnswers(f: CityFacts): { yes: string[]; sometimes: string[] } {
  const yes = new Set<string>();
  const sometimes = new Set<string>();
  const put = (attr: string, a: 'yes' | 'sometimes' | 'no') => (a === 'yes' ? yes.add(attr) : a === 'sometimes' ? sometimes.add(attr) : undefined);
  if (f.capital) yes.add('cy_capital');
  const c = CITY_COUNTRIES[f.country];
  if (c) {
    yes.add(`cy_cty_${f.country}`);
    yes.add(`cy_cont_${c.cont}`);
    if (c.region) {
      yes.add('cy_arab');
      if (REGION_QUESTIONS[c.region]) yes.add(`cy_reg_${c.region}`);
    }
    if (c.eu) yes.add('cy_eu');
    if (c.island) yes.add('cy_island');
    if (c.landlocked) yes.add('cy_landlocked');
    for (const l of c.langs) yes.add(`cy_lang_${l}`);
  }
  if (f.coast) yes.add('cy_coast');
  if (f.river) yes.add('cy_river');
  if (f.samename) yes.add('cy_samename');
  if (f.elev !== undefined) put('cy_high', band(f.elev, 1500, 150));
  put('cy_south', band(-f.lat, 0, 1));
  put('cy_equator', band(-Math.abs(f.lat), -11.5, 1.5));
  put('cy_north', band(f.lat, 55, 3));
  put('cy_pop_small', band(-f.pop, -200_000, 30_000));
  put('cy_pop_1m', band(f.pop, 1_000_000, 150_000));
  put('cy_pop_5m', band(f.pop, 5_000_000, 600_000));
  put('cy_pop_10m', band(f.pop, 10_000_000, 1_200_000));
  for (const a of yes) sometimes.delete(a);
  return { yes: [...yes], sometimes: [...sometimes] };
}

/** A city as a hidden item. */
export function cityItem(p: { id: string; name: string; aliases: string[]; facts: CityFacts; hard?: boolean; disabled?: boolean }): Item {
  const c = CITY_COUNTRIES[p.facts.country];
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    icon: c ? flagOf(p.facts.country) : '🏙️',
    category: c ? CITY_CONTINENTS[c.cont].name : 'مدن',
    ...deriveCityAnswers(p.facts),
    section: CITIES,
    facts: p.facts,
    ...(p.hard ? { hard: true } : {}),
    ...(p.disabled ? { disabled: true } : {}),
  };
}

/** 💡 card for a city: one fact about it, chosen at random. */
export function cityHint(f: CityFacts, rng: () => number = Math.random): string {
  const c = CITY_COUNTRIES[f.country];
  const what = f.capital ? 'عاصمة' : 'مدينة';
  const options = [
    c && (c.region ? `${what} عربية` : `${what} في ${CITY_CONTINENTS[c.cont].name}`),
    f.coast ? 'تطل على البحر' : 'لا تطل على البحر',
    c?.langs[0] && `لغة أهلها الرسمية ${LANGS[c.langs[0]].name}`,
    f.pop >= 1_000_000 ? 'يسكنها أكثر من مليون نسمة' : 'يسكنها أقل من مليون نسمة',
  ].filter(Boolean) as string[];
  return options[Math.floor(rng() * options.length)];
}

/** For the admin panel: Arab, or the continent. */
export type CityGroup = 'arab' | Continent;
export const cityGroup = (f: CityFacts): CityGroup => {
  const c = CITY_COUNTRIES[f.country];
  return c?.region ? 'arab' : c?.cont ?? 'as';
};
