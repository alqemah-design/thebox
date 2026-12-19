// The cars section: hide a car model (Land Cruiser, Camry, G-Class…) and find it with questions about
// its maker, its country, its body, its class, its engine and its place on Gulf roads.
//
// Like the other facts sections, a model is a few facts (CarFacts) and the answers to every question
// are worked out from them (deriveCarAnswers). Each maker in MAKES has its own question and its
// country; a new maker is one line there.
import type { Attribute, Item, Question } from './types';
import { answers, checkedOf, pickOne, pickTags, pickYear, type FieldSpec, type TagDef } from './tagFacts';

export const CARS = 'cars' as const;

/* ---------------- Tables ---------------- */

export const CAR_COUNTRIES: Record<string, { adj: string; variants: string[]; europe?: boolean; asia?: boolean }> = {
  jp: { adj: 'يابانية', asia: true, variants: ['يابانية', 'ياباني', 'من اليابان', 'صناعة يابانية', 'صنع في اليابان'] },
  us: { adj: 'أمريكية', variants: ['أمريكية', 'امريكية', 'أمريكي', 'امريكي', 'من أمريكا', 'صناعة أمريكية', 'أمريكاني'] },
  de: { adj: 'ألمانية', europe: true, variants: ['ألمانية', 'المانية', 'ألماني', 'الماني', 'من ألمانيا', 'صناعة ألمانية'] },
  kr: { adj: 'كورية', asia: true, variants: ['كورية', 'كوري', 'من كوريا', 'صناعة كورية', 'كورية جنوبية'] },
  cn: { adj: 'صينية', asia: true, variants: ['صينية', 'صيني', 'من الصين', 'صناعة صينية'] },
  gb: { adj: 'بريطانية', europe: true, variants: ['بريطانية', 'بريطاني', 'إنجليزية', 'انجليزية', 'من بريطانيا', 'صناعة بريطانية'] },
  it: { adj: 'إيطالية', europe: true, variants: ['إيطالية', 'ايطالية', 'إيطالي', 'من إيطاليا', 'صناعة إيطالية'] },
  fr: { adj: 'فرنسية', europe: true, variants: ['فرنسية', 'فرنسي', 'من فرنسا', 'صناعة فرنسية'] },
  se: { adj: 'سويدية', europe: true, variants: ['سويدية', 'سويدي', 'من السويد', 'صناعة سويدية'] },
};

/** Car makers: Arabic name, other spellings, country. */
export const MAKES: Record<string, { name: string; also?: string[]; country: string; luxury?: boolean; q?: string; variants?: string[] }> = {
  toyota: { name: 'تويوتا', also: ['تيوتا', 'تويوتا'], country: 'jp' },
  lexus: { name: 'لكزس', also: ['لكسز', 'لكسس'], country: 'jp', luxury: true },
  nissan: { name: 'نيسان', also: ['نيسن'], country: 'jp' },
  infiniti: { name: 'إنفينيتي', also: ['انفينيتي', 'انفنتي'], country: 'jp', luxury: true },
  honda: { name: 'هوندا', also: ['هوندة'], country: 'jp' },
  mazda: { name: 'مازدا', country: 'jp' },
  mitsubishi: { name: 'ميتسوبيشي', also: ['متسوبيشي', 'ميتسوبيشى'], country: 'jp' },
  suzuki: { name: 'سوزوكي', country: 'jp' },
  subaru: { name: 'سوبارو', country: 'jp' },
  isuzu: { name: 'إيسوزو', also: ['ايسوزو'], country: 'jp' },
  hyundai: { name: 'هيونداي', also: ['هونداي', 'هيونداى'], country: 'kr' },
  kia: { name: 'كيا', country: 'kr' },
  genesis: { name: 'جينيسس', also: ['جنسس', 'جينسيس'], country: 'kr', luxury: true },
  ford: { name: 'فورد', country: 'us' },
  chevrolet: { name: 'شفروليه', also: ['شفر', 'شيفروليه', 'شفرليت'], country: 'us' },
  gmc: { name: 'جي إم سي', also: ['جمس', 'جي ام سي', 'GMC'], country: 'us' },
  cadillac: { name: 'كاديلاك', also: ['كادلك', 'كاديلك'], country: 'us', luxury: true },
  dodge: { name: 'دودج', also: ['دوج'], country: 'us' },
  // «جيب» is also what people call any SUV: the maker's question is worded apart.
  jeep: { name: 'جيب (الشركة)', country: 'us', q: 'هل هي من شركة جيب (Jeep)؟', variants: ['شركة جيب', 'من شركة جيب', 'Jeep', 'جيب الأمريكية', 'ماركة جيب'] },
  chrysler: { name: 'كرايسلر', also: ['كرايزلر'], country: 'us' },
  hummer: { name: 'همر', also: ['هامر'], country: 'us' },
  tesla: { name: 'تسلا', also: ['تيسلا'], country: 'us' },
  lucid: { name: 'لوسيد', country: 'us' },
  mercedes: { name: 'مرسيدس', also: ['مرسيدس بنز', 'بنز', 'مارسيدس'], country: 'de', luxury: true },
  bmw: { name: 'بي إم دبليو', also: ['بي ام', 'بي ام دبليو', 'BMW', 'بمو'], country: 'de', luxury: true },
  audi: { name: 'أودي', also: ['اودي'], country: 'de', luxury: true },
  porsche: { name: 'بورش', also: ['بورشه'], country: 'de', luxury: true },
  volkswagen: { name: 'فولكس واجن', also: ['فولكس', 'فوكس واجن', 'فلكس'], country: 'de' },
  landrover: { name: 'لاند روفر', also: ['لاندروفر'], country: 'gb', luxury: true },
  rollsroyce: { name: 'رولز رويس', also: ['رولزرويس', 'رولز'], country: 'gb', luxury: true },
  bentley: { name: 'بنتلي', also: ['بينتلي'], country: 'gb', luxury: true },
  mini: { name: 'ميني', country: 'gb' },
  ferrari: { name: 'فيراري', also: ['فراري'], country: 'it', luxury: true },
  lamborghini: { name: 'لامبورغيني', also: ['لامبورجيني', 'لمبرجيني', 'لمبو'], country: 'it', luxury: true },
  bugatti: { name: 'بوغاتي', also: ['بوجاتي', 'بوقاتي'], country: 'fr', luxury: true },
  peugeot: { name: 'بيجو', country: 'fr' },
  renault: { name: 'رينو', country: 'fr' },
  volvo: { name: 'فولفو', country: 'se' },
  mg: { name: 'إم جي', also: ['ام جي', 'MG'], country: 'cn' },
  geely: { name: 'جيلي', country: 'cn' },
  changan: { name: 'شانجان', also: ['شانقان'], country: 'cn' },
  haval: { name: 'هافال', country: 'cn' },
  jetour: { name: 'جيتور', country: 'cn' },
  byd: { name: 'بي واي دي', also: ['بي واي دي', 'BYD', 'بيد'], country: 'cn' },
  chery: { name: 'شيري', also: ['شيرى', 'تشيري'], country: 'cn' },
  gac: { name: 'جي إيه سي', also: ['جي ايه سي', 'GAC', 'جاك موتور'], country: 'cn' },
  tank: { name: 'تانك', also: ['تانك جريت وول', 'TANK'], country: 'cn' },
  lincoln: { name: 'لينكولن', also: ['لنكولن', 'لنكن', 'لينكون'], country: 'us', luxury: true },
  maserati: { name: 'مازيراتي', also: ['مازراتي', 'مزراتي'], country: 'it', luxury: true },
  fiat: { name: 'فيات', also: ['فيات'], country: 'it' },
  astonmartin: { name: 'أستون مارتن', also: ['استون مارتن', 'أستن مارتن'], country: 'gb', luxury: true },
  mclaren: { name: 'ماكلارين', also: ['مكلارين', 'ماك لارين'], country: 'gb', luxury: true },
  jaguar: { name: 'جاكوار', also: ['جاقوار', 'جاغوار', 'جكوار'], country: 'gb', luxury: true },
};

export const BODIES = {
  sedan: { name: 'سيدان', q: 'هل هي سيدان (صالون بأربعة أبواب)؟', variants: ['سيدان', 'صالون', 'سيارة صالون', 'أربعة أبواب وشنطة'] },
  suv: { name: 'جيب', q: 'هل هي جيب (عالية ومن فئة الـSUV)؟', variants: ['جيب', 'جيب عالي', 'SUV', 'سيارة عالية', 'دفع رباعي عالية'] },
  pickup: { name: 'ونيت', q: 'هل هي ونيت (بيك أب)؟', variants: ['ونيت', 'بيك اب', 'بيكب', 'فيها حوض', 'غمارة', 'بيك أب'] },
  coupe: { name: 'كوبيه', q: 'هل هي كوبيه (رياضية ببابين)؟', variants: ['كوبيه', 'كوبي', 'كوبيه ببابين'] },
  hatch: { name: 'هاتشباك', q: 'هل هي هاتشباك (صغيرة بباب خلفي)؟', variants: ['هاتشباك', 'هاتش باك', 'بدون شنطة بارزة'] },
  van: { name: 'فان', q: 'هل هي فان أو باص عائلي؟', variants: ['فان', 'باص', 'باص عائلي', 'ميني باص', 'حافلة صغيرة'] },
} satisfies Record<string, Omit<TagDef, 'label'> & { name: string }>;
export type Body = keyof typeof BODIES;

export const CLASSES = { economy: 'اقتصادية', mid: 'متوسطة', luxury: 'فخمة', super: 'سوبر كار' } as const;
export type CarClass = keyof typeof CLASSES;
export const SIZES = { small: 'صغيرة', mid: 'متوسطة', large: 'كبيرة' } as const;
export type CarSize = keyof typeof SIZES;
export const FUELS = { gas: 'بنزين أو ديزل', hybrid: 'هجينة', ev: 'كهربائية' } as const;
export type Fuel = keyof typeof FUELS;

/** Yes / partly / no properties of a model. */
export const CAR_TAGS = {
  awd: { label: 'دفع رباعي', q: 'هل فيها دفع رباعي؟', variants: ['دفع رباعي', 'فور ويل', '4x4', 'دبل', 'تدبيل', 'فيها دبل', 'دفع كلي'] },
  offroad: { label: 'للبر والطعوس', q: 'هل تصلح للبر والطعوس؟', variants: ['للبر', 'للطعوس', 'تطعيس', 'تمشي في البر', 'للكشتات', 'للرمل', 'أوف رود'] },
  v8: { label: '8 سلندر أو أكثر', q: 'هل محركها 8 سلندر أو أكثر؟', variants: ['ثمان سلندر', '8 سلندر', 'V8', 'ثمانية', 'محرك كبير', '12 سلندر'] },
  fast: { label: 'سريعة جداً', q: 'هل هي سريعة جداً؟', variants: ['سريعة', 'سريعة جداً', 'سرعتها عالية', 'قوية', 'فيها قوة كبيرة', 'صاروخ'] },
  sports: { label: 'رياضية', q: 'هل هي سيارة رياضية؟', variants: ['رياضية', 'سبورت', 'سيارة سبورت', 'سيارة سباق'] },
  twodoor: { label: 'بابان فقط', q: 'هل لها بابان فقط؟', variants: ['بابين', 'بابان', 'ببابين', 'لها بابين', 'بابين بس'] },
  convertible: { label: 'مكشوفة', q: 'هل يمكن فتح سقفها كاملاً (مكشوفة)؟', variants: ['مكشوفة', 'كشف', 'سقفها ينفتح', 'كابريو', 'بدون سقف', 'سقف قماش'] },
  crossover: { label: 'كروس أوفر', q: 'هل هي كروس أوفر (جيب صغير مريح)؟', variants: ['كروس أوفر', 'كروس اوفر', 'جيب صغير', 'جيب مدني'] },
  seats7: { label: '7 ركاب أو أكثر', q: 'هل تتسع لسبعة ركاب أو أكثر؟', variants: ['سبعة ركاب', '7 ركاب', 'ثلاث صفوف', 'تشيل سبعة', 'تشيل عائلة كبيرة', 'ثمان ركاب'] },
  family: { label: 'عائلية', q: 'هل هي سيارة عائلية؟', variants: ['عائلية', 'للعائلة', 'سيارة عائلة', 'للأهل', 'للعيال'] },
  firstcar: { label: 'أول سيارة للشباب', q: 'هل هي أول سيارة لكثير من الشباب؟', variants: ['أول سيارة', 'سيارة الشباب', 'للطلاب', 'سيارة المبتدئين', 'سيارة أول وظيفة'] },
  classic: { label: 'كلاسيكية', q: 'هل هي كلاسيكية يجمعها الهواة؟', variants: ['كلاسيكية', 'كلاسيك', 'قديمة', 'يجمعونها', 'للهواة', 'موديل قديم'] },
  gulf: { label: 'منتشرة في الخليج', q: 'هل هي منتشرة جداً في الخليج؟', variants: ['منتشرة', 'كثيرة في الشوارع', 'في كل مكان', 'منتشرة في السعودية', 'كل الناس عندهم', 'مشهورة في الخليج'] },
  taxi: { label: 'تاكسي', q: 'هل تُستخدم كثيراً تاكسي أو في تطبيقات التوصيل؟', variants: ['تاكسي', 'أجرة', 'ليموزين', 'أوبر', 'كريم', 'توصيل ركاب'] },
  police: { label: 'شرطة أو حكومة', q: 'هل تستخدمها الشرطة أو الجهات الحكومية؟', variants: ['شرطة', 'دورية', 'سيارة الشرطة', 'حكومية', 'سيارة مرور', 'أمن'] },
  modding: { label: 'للتعديل والتفحيط', q: 'هل هي مشهورة بالتعديل أو التفحيط؟', variants: ['تعديل', 'تفحيط', 'يعدلونها', 'للهجولة', 'للتعديل', 'درفت'] },
  alnum: { label: 'اسمها أرقام أو حروف', q: 'هل اسمها أرقام أو حروف (مثل X5 أو LX)؟', variants: ['اسمها حروف', 'اسمها أرقام', 'رموز', 'حروف وأرقام'] },
} satisfies Record<string, TagDef>;
export type CarTag = keyof typeof CAR_TAGS;

/* ---------------- A model's facts ---------------- */

export interface CarFacts {
  make: string;
  body: Body;
  cls: CarClass;
  size: CarSize;
  fuel: Fuel;
  /** First year the model appeared. */
  from: number;
  /** Last year it was made (absent: still made). */
  to?: number;
  tags: CarTag[];
  /** Partly true: some versions or years. */
  some?: CarTag[];
  /** Also offered as a hybrid (a «sometimes» on the hybrid question). */
  hybridOption?: boolean;
  checked?: string;
}

export function cleanCarFacts(raw: unknown, now = new Date()): CarFacts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const make = pickOne(r.make, MAKES);
  const body = pickOne(r.body, BODIES);
  const cls = pickOne(r.cls, CLASSES);
  const size = pickOne(r.size, SIZES);
  const fuel = pickOne(r.fuel, FUELS) ?? 'gas';
  const from = pickYear(r.from, now);
  if (!make || !body || !cls || !size || !from) return null;
  const to = pickYear(r.to, now);
  return {
    make, body, cls, size, fuel, from,
    ...(to && to >= from ? { to } : {}),
    ...(pickTags(r, CAR_TAGS) as { tags: CarTag[]; some?: CarTag[] }),
    ...(r.hybridOption === true && fuel === 'gas' ? { hybridOption: true } : {}),
    ...checkedOf(r),
  };
}

/** The admin form. */
export const CAR_FIELDS: FieldSpec[] = [
  { key: 'make', label: 'الشركة', kind: 'one', options: Object.fromEntries(Object.entries(MAKES).map(([k, m]) => [k, m.name])) },
  { key: 'body', label: 'الشكل', kind: 'one', options: Object.fromEntries(Object.entries(BODIES).map(([k, b]) => [k, b.name])) },
  { key: 'cls', label: 'الفئة', kind: 'one', options: CLASSES },
  { key: 'size', label: 'الحجم', kind: 'one', options: SIZES },
  { key: 'fuel', label: 'الوقود', kind: 'one', options: FUELS },
  { key: 'from', label: 'أول سنة ظهرت', kind: 'year' },
  { key: 'to', label: 'آخر سنة صُنعت', kind: 'year', optional: true, help: 'اتركها فارغة إن كانت لا تزال تُصنع' },
  { key: 'tags', label: 'صفات', kind: 'tags', options: Object.fromEntries(Object.entries(CAR_TAGS).map(([k, t]) => [k, t.label])) },
];

/* ---------------- Properties and questions ---------------- */

const A = (id: string, label: string): Attribute => ({ id, label, section: CARS });
const Q = (id: string, attr: string, text: string, variants: string[]): Question => ({ id, attr, text, variants: [...new Set(variants)], section: CARS });

/** Every cars property with its question (attributes ca_…, questions caq_…). */
export function carsContent(): { attributes: Attribute[]; questions: Question[] } {
  const attributes: Attribute[] = [];
  const questions: Question[] = [];
  const add = (attr: string, label: string, text: string, variants: string[]) => {
    attributes.push(A(attr, label));
    questions.push(Q(attr.replace(/^ca_/, 'caq_'), attr, text, variants));
  };
  // Where it is from
  for (const [id, c] of Object.entries(CAR_COUNTRIES)) add(`ca_c_${id}`, c.adj, `هل هي ${c.adj}؟`, c.variants);
  add('ca_europe', 'أوروبية', 'هل هي أوروبية؟', ['أوروبية', 'اوروبية', 'أوروبي', 'من أوروبا', 'صناعة أوروبية']);
  add('ca_asia', 'آسيوية', 'هل هي آسيوية؟', ['آسيوية', 'اسيوية', 'آسيوي', 'من آسيا', 'صناعة آسيوية']);
  // The maker
  for (const [id, m] of Object.entries(MAKES)) {
    const n = m.name.replace(/ \(.*\)$/, '');
    add(`ca_m_${id}`, `من ${n}`, m.q ?? `هل هي من ${n}؟`, m.variants ?? [n, `من ${n}`, `شركة ${n}`, `صنع ${n}`, `سيارة ${n}`, ...(m.also ?? []), ...(m.also ?? []).map((a) => `من ${a}`)]);
  }
  // Body
  for (const [id, b] of Object.entries(BODIES)) add(`ca_b_${id}`, b.name, b.q, b.variants);
  // Class and price
  add('ca_luxury', 'فخمة', 'هل هي سيارة فخمة؟', ['فخمة', 'فاخرة', 'غالية', 'سيارة فخمة', 'كشخة', 'سيارة الأغنياء']);
  add('ca_economy', 'اقتصادية', 'هل هي اقتصادية (رخيصة نسبياً)؟', ['اقتصادية', 'رخيصة', 'سعرها مناسب', 'توفر بنزين', 'على قد الحال']);
  add('ca_super', 'سوبر كار', 'هل هي غالية جداً (سوبر كار)؟', ['سوبر كار', 'غالية جداً', 'بالملايين', 'خارقة', 'هايبر كار']);
  // Engine
  add('ca_ev', 'كهربائية', 'هل هي كهربائية؟', ['كهربائية', 'كهرباء', 'تشحن', 'بدون بنزين', 'بطارية']);
  add('ca_hybrid', 'هجينة', 'هل هي هجينة (هايبرد)؟', ['هجينة', 'هايبرد', 'هايبرد بنزين وكهرباء']);
  // Size
  add('ca_big', 'كبيرة', 'هل هي كبيرة الحجم؟', ['كبيرة', 'ضخمة', 'حجمها كبير', 'طويلة', 'عريضة']);
  add('ca_small', 'صغيرة', 'هل هي صغيرة الحجم؟', ['صغيرة', 'حجمها صغير', 'صغيرة وسهلة الوقوف']);
  // History
  add('ca_current', 'لا تزال تُصنع', 'هل لا تزال تُصنع؟', ['لا تزال تصنع', 'موجودة الآن', 'تنباع جديدة', 'موديلها جديد', 'لسا تنتج']);
  add('ca_pre1990', 'ظهرت قبل 1990', 'هل ظهرت أول مرة قبل 1990؟', ['قبل التسعين', 'من الثمانينات', 'قبل 1990', 'ظهرت قديماً']);
  add('ca_pre2000', 'ظهرت قبل 2000', 'هل ظهرت أول مرة قبل 2000؟', ['قبل الألفين', 'قبل 2000', 'من التسعينات']);
  add('ca_2000s', 'ظهرت بين 2000 و2010', 'هل ظهرت أول مرة بين 2000 و2010؟', ['بين 2000 و 2010', 'من الألفينات', 'ظهرت في الألفينات']);
  add('ca_post2010', 'ظهرت بعد 2010', 'هل ظهرت أول مرة بعد 2010؟', ['بعد 2010', 'حديثة', 'جديدة', 'من الموديلات الجديدة']);
  add('ca_mid', 'فئة متوسطة', 'هل هي من الفئة المتوسطة (لا رخيصة ولا فخمة)؟', ['فئة متوسطة', 'سعرها متوسط', 'لا رخيصة ولا غالية', 'متوسطة السعر']);
  add('ca_midsize', 'حجم متوسط', 'هل حجمها متوسط؟', ['حجمها متوسط', 'متوسطة الحجم', 'لا كبيرة ولا صغيرة']);
  add('ca_luxmake', 'شركتها فخمة', 'هل شركتها المصنعة مشهورة بالفخامة؟', ['شركة فخمة', 'ماركة فخمة', 'ماركة فاخرة', 'شركتها فخمة', 'علامة فاخرة']);
  // Everything else
  for (const [id, t] of Object.entries(CAR_TAGS)) add(`ca_t_${id}`, t.label, t.q, t.variants);
  return { attributes, questions };
}

/* ---------------- Facts → answers ---------------- */

export function deriveCarAnswers(f: CarFacts): { yes: string[]; sometimes: string[] } {
  const a = answers();
  const m = MAKES[f.make];
  if (m) {
    a.yes(`ca_m_${f.make}`);
    a.yes(`ca_c_${m.country}`);
    if (CAR_COUNTRIES[m.country]?.europe) a.yes('ca_europe');
    if (CAR_COUNTRIES[m.country]?.asia) a.yes('ca_asia');
  }
  a.yes(`ca_b_${f.body}`);
  if (f.body === 'coupe') a.yes('ca_t_twodoor');
  if (f.cls === 'luxury' || f.cls === 'super') a.yes('ca_luxury');
  if (f.cls === 'super') a.yes('ca_super');
  if (f.cls === 'economy') a.yes('ca_economy');
  if (f.cls === 'mid' && m?.luxury) a.some('ca_luxury');
  if (f.fuel === 'ev') a.yes('ca_ev');
  if (f.fuel === 'hybrid') a.yes('ca_hybrid');
  if (f.hybridOption) a.some('ca_hybrid');
  if (f.size === 'large') a.yes('ca_big');
  if (f.size === 'small') a.yes('ca_small');
  if (!f.to) a.yes('ca_current');
  if (f.from < 1990) a.yes('ca_pre1990');
  if (f.from < 2000) a.yes('ca_pre2000');
  if (f.from > 2010) a.yes('ca_post2010');
  if (f.from >= 2000 && f.from <= 2010) a.yes('ca_2000s');
  if (f.cls === 'mid') a.yes('ca_mid');
  if (f.size === 'mid') a.yes('ca_midsize');
  if (m?.luxury) a.yes('ca_luxmake');
  for (const t of f.tags) a.yes(`ca_t_${t}`);
  for (const t of f.some ?? []) {
    if (t === 'twodoor' && f.body === 'coupe') continue;
    a.some(`ca_t_${t}`);
  }
  // A super car is fast and sporty.
  if (f.cls === 'super') { a.yes('ca_t_fast'); a.yes('ca_t_sports'); }
  return a.done();
}

const BODY_ICON: Record<Body, string> = { sedan: '🚗', suv: '🚙', pickup: '🛻', coupe: '🏎️', hatch: '🚗', van: '🚐' };

export function carItem(p: { id: string; name: string; aliases: string[]; facts: CarFacts; hard?: boolean; disabled?: boolean }): Item {
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    icon: p.facts.cls === 'super' ? '🏎️' : BODY_ICON[p.facts.body] ?? '🚗',
    category: MAKES[p.facts.make]?.name.replace(/ \(.*\)$/, '') ?? 'سيارات',
    ...deriveCarAnswers(p.facts),
    section: CARS,
    facts: p.facts,
    ...(p.hard ? { hard: true } : {}),
    ...(p.disabled ? { disabled: true } : {}),
  };
}

/** 💡 card: one fact about the hidden model. */
export function carHint(f: CarFacts, rng: () => number = Math.random): string {
  const m = MAKES[f.make];
  const options = [
    m && `سيارة ${CAR_COUNTRIES[m.country]?.adj ?? ''}`.trim(),
    `شكلها ${BODIES[f.body].name}`,
    `فئتها ${CLASSES[f.cls]}`,
    f.to ? `توقف إنتاجها سنة ${f.to}` : `ظهرت أول مرة سنة ${f.from}`,
  ].filter(Boolean) as string[];
  return options[Math.floor(rng() * options.length)];
}

/** For the admin panel: the country of the maker. */
export const carGroup = (f: CarFacts): string => MAKES[f.make]?.country ?? 'other';
export const CAR_GROUP_LABELS: Record<string, string> = Object.fromEntries(Object.entries(CAR_COUNTRIES).map(([k, c]) => [k, c.adj]));
