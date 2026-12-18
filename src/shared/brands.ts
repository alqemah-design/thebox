// The brands section: hide a brand (المراعي، البيك، أبل، نايكي، تويوتا…) and find it with questions about
// what it sells, where it is from, its price, its age, its name and logo, and how people use it.
// Saudi and Gulf brands first, then the world brands everyone here knows (car makers included).
//
// A brand is a few facts (BrandFacts): its country (a code from the capitals' country table), its
// fields, the year it was founded, its price tier, and yes / partly properties («tags»).
import { CITY_COUNTRIES } from './cities';
import type { Attribute, Item, Question } from './types';
import { answers, checkedOf, pickMany, pickOne, pickTags, pickYear, type FieldSpec, type TagDef } from './tagFacts';

export const BRANDS = 'brands' as const;

/* ---------------- Tables ---------------- */

/** What a brand sells or does. A brand has one or more. */
export const FIELDS = {
  restaurant: { label: 'مطعم', q: 'هل هي مطعم أو وجبات سريعة؟', variants: ['مطعم', 'وجبات سريعة', 'أكل جاهز', 'فاست فود', 'برجر', 'مطاعم'] },
  cafe: { label: 'مقهى', q: 'هل هي مقهى (كوفي)؟', variants: ['مقهى', 'كوفي', 'قهوة', 'كافيه', 'كوفي شوب'] },
  food: { label: 'منتجات أكل', q: 'هل تبيع منتجات أكل في السوبرماركت؟', variants: ['أكل', 'منتجات غذائية', 'منتجاتها في السوبرماركت', 'تنباع في البقالة', 'مواد غذائية'] },
  drink: { label: 'مشروب', q: 'هل هي مشروب؟', variants: ['مشروب', 'شراب', 'تنشرب', 'مشروبات', 'عصير'] },
  soda: { label: 'مشروب غازي', q: 'هل هي مشروب غازي؟', variants: ['غازي', 'مشروب غازي', 'مشروبات غازية', 'مشروب فوار'] },
  sweets: { label: 'حلويات', q: 'هل هي حلويات أو شوكولاتة؟', variants: ['حلويات', 'شوكولاتة', 'حلاو', 'شوكولا', 'حلى', 'سكاكر'] },
  dairy: { label: 'ألبان', q: 'هل هي ألبان أو أجبان؟', variants: ['ألبان', 'حليب', 'لبن', 'أجبان', 'جبن', 'زبادي'] },
  clothes: { label: 'ملابس', q: 'هل تبيع ملابس؟', variants: ['ملابس', 'لبس', 'أزياء', 'ثياب', 'هدوم'] },
  sport: { label: 'رياضية', q: 'هل هي ملابس وأحذية رياضية؟', variants: ['رياضية', 'ملابس رياضية', 'أحذية رياضية', 'جزم رياضة', 'سبورت'] },
  fashion: { label: 'أزياء فاخرة', q: 'هل هي دار أزياء فاخرة؟', variants: ['أزياء فاخرة', 'دار أزياء', 'شنط فخمة', 'ديزاينر'] },
  beauty: { label: 'عطور ومكياج', q: 'هل هي عطور أو مكياج؟', variants: ['عطور', 'عطر', 'مكياج', 'تجميل', 'بخور', 'عود'] },
  watches: { label: 'ساعات ومجوهرات', q: 'هل هي ساعات أو مجوهرات؟', variants: ['ساعات', 'ساعة', 'مجوهرات', 'ذهب', 'ألماس'] },
  electronics: { label: 'إلكترونيات', q: 'هل هي أجهزة إلكترونية؟', variants: ['إلكترونيات', 'الكترونيات', 'أجهزة', 'تقنية', 'شاشات', 'أجهزة كهربائية'] },
  phones: { label: 'جوالات', q: 'هل تصنع جوالات؟', variants: ['جوالات', 'جوال', 'هواتف', 'موبايل', 'تلفونات'] },
  app: { label: 'تطبيق أو موقع', q: 'هل هي تطبيق أو موقع إنترنت؟', variants: ['تطبيق', 'موقع', 'أبلكيشن', 'برنامج', 'موقع إنترنت', 'ابلكيشن'] },
  social: { label: 'تواصل اجتماعي', q: 'هل هي منصة تواصل اجتماعي؟', variants: ['تواصل اجتماعي', 'سوشال ميديا', 'سوشل ميديا', 'منصة', 'شبكة اجتماعية'] },
  store: { label: 'متجر', q: 'هل هي متجر أو سوبرماركت؟', variants: ['متجر', 'سوبرماركت', 'سوق', 'هايبر', 'محل', 'بقالة'] },
  pharmacy: { label: 'صيدلية', q: 'هل هي صيدلية؟', variants: ['صيدلية', 'صيدليات', 'أدوية', 'دواء'] },
  toys: { label: 'ألعاب أطفال', q: 'هل هي ألعاب أطفال؟', variants: ['ألعاب أطفال', 'ألعاب', 'دمى', 'لعب أطفال'] },
  games: { label: 'ألعاب فيديو', q: 'هل هي ألعاب فيديو؟', variants: ['ألعاب فيديو', 'قيمز', 'جيمز', 'ألعاب إلكترونية', 'أجهزة ألعاب'] },
  bank: { label: 'بنك', q: 'هل هي بنك أو بطاقات دفع؟', variants: ['بنك', 'مصرف', 'بطاقة', 'فلوس', 'تحويل', 'دفع'] },
  telecom: { label: 'اتصالات', q: 'هل هي شركة اتصالات؟', variants: ['اتصالات', 'شريحة', 'شبكة جوال', 'إنترنت', 'باقات', 'مشغل اتصالات'] },
  airline: { label: 'طيران', q: 'هل هي شركة طيران؟', variants: ['طيران', 'طيارات', 'خطوط جوية', 'رحلات', 'سفر'] },
  delivery: { label: 'توصيل', q: 'هل هي توصيل طلبات أو شحن؟', variants: ['توصيل', 'توصيل طلبات', 'شحن', 'مندوب', 'دليفري'] },
  home: { label: 'أثاث ومنزل', q: 'هل هي أثاث أو أدوات منزلية؟', variants: ['أثاث', 'أدوات منزلية', 'للبيت', 'مفروشات', 'ديكور'] },
  cars: { label: 'سيارات', q: 'هل هي شركة سيارات؟', variants: ['سيارات', 'سيارة', 'تصنع سيارات', 'وكالة سيارات', 'ماركة سيارة'] },
  energy: { label: 'طاقة ووقود', q: 'هل هي شركة نفط أو وقود؟', variants: ['نفط', 'بترول', 'بنزين', 'وقود', 'محطة بنزين'] },
} satisfies Record<string, TagDef>;
export type BrandField = keyof typeof FIELDS;

/** Country questions (others are answered through the region and continent questions). */
export const BRAND_COUNTRIES: Record<string, { adj: string; variants: string[] }> = {
  sa: { adj: 'سعودية', variants: ['سعودية', 'سعودي', 'من السعودية', 'منتج سعودي', 'محلية'] },
  ae: { adj: 'إماراتية', variants: ['إماراتية', 'اماراتية', 'إماراتي', 'من الإمارات', 'من دبي'] },
  kw: { adj: 'كويتية', variants: ['كويتية', 'كويتي', 'من الكويت'] },
  qa: { adj: 'قطرية', variants: ['قطرية', 'قطري', 'من قطر', 'من الدوحة'] },
  us: { adj: 'أمريكية', variants: ['أمريكية', 'امريكية', 'أمريكي', 'من أمريكا', 'أمريكاني'] },
  gb: { adj: 'بريطانية', variants: ['بريطانية', 'بريطاني', 'إنجليزية', 'من بريطانيا', 'من لندن'] },
  fr: { adj: 'فرنسية', variants: ['فرنسية', 'فرنسي', 'من فرنسا', 'من باريس'] },
  it: { adj: 'إيطالية', variants: ['إيطالية', 'ايطالية', 'إيطالي', 'من إيطاليا'] },
  de: { adj: 'ألمانية', variants: ['ألمانية', 'المانية', 'ألماني', 'من ألمانيا'] },
  ch: { adj: 'سويسرية', variants: ['سويسرية', 'سويسري', 'من سويسرا'] },
  se: { adj: 'سويدية', variants: ['سويدية', 'سويدي', 'من السويد'] },
  jp: { adj: 'يابانية', variants: ['يابانية', 'ياباني', 'من اليابان'] },
  kr: { adj: 'كورية', variants: ['كورية', 'كوري', 'من كوريا'] },
  cn: { adj: 'صينية', variants: ['صينية', 'صيني', 'من الصين'] },
  tr: { adj: 'تركية', variants: ['تركية', 'تركي', 'من تركيا', 'من إسطنبول'] },
  es: { adj: 'إسبانية', variants: ['إسبانية', 'اسبانية', 'إسباني', 'من إسبانيا'] },
};

export const TIERS = { luxury: 'فخمة', mid: 'متوسطة', cheap: 'في متناول الجميع' } as const;
export type Tier = keyof typeof TIERS;

export const BRAND_TAGS = {
  person: { label: 'اسمها اسم شخص', q: 'هل اسمها اسم شخص؟', variants: ['اسم شخص', 'اسم مؤسسها', 'على اسم شخص', 'اسم عائلة', 'اسم رجل'] },
  letters: { label: 'اسمها حروف', q: 'هل اسمها حروف أو اختصار؟', variants: ['حروف', 'اختصار', 'اسمها حروف', 'أحرف إنجليزية', 'اسم مختصر'] },
  animal: { label: 'في شعارها حيوان', q: 'هل في شعارها حيوان؟', variants: ['حيوان في الشعار', 'شعارها حيوان', 'شعار حيوان', 'فيها حيوان', 'لوقو حيوان'] },
  red: { label: 'شعارها أحمر', q: 'هل شعارها أحمر؟', variants: ['أحمر', 'لونها أحمر', 'شعار أحمر', 'لوقو أحمر'] },
  green: { label: 'شعارها أخضر', q: 'هل شعارها أخضر؟', variants: ['أخضر', 'لونها أخضر', 'شعار أخضر', 'لوقو أخضر'] },
  wordmark: { label: 'شعارها كلمة فقط', q: 'هل شعارها كلمة مكتوبة فقط بلا رسم؟', variants: ['شعارها كلمة', 'شعارها اسمها', 'بدون رسم', 'كلمة بس'] },
  daily: { label: 'نستخدمها يومياً', q: 'هل يستخدمها كثير من الناس يومياً؟', variants: ['يومياً', 'كل يوم', 'نستخدمها كل يوم', 'يومي', 'دايم'] },
  kids: { label: 'للأطفال', q: 'هل هي للأطفال غالباً؟', variants: ['للأطفال', 'للعيال', 'للصغار', 'أطفال', 'للبزارين'] },
  women: { label: 'أغلب زبائنها نساء', q: 'هل أغلب زبائنها نساء؟', variants: ['للنساء', 'للبنات', 'نسائية', 'للحريم', 'للمرأة'] },
  gulfbranches: { label: 'لها فروع في الخليج', q: 'هل لها فروع أو محلات في الخليج؟', variants: ['فروع', 'لها فروع', 'محلات في السعودية', 'موجودة عندنا', 'فرع قريب'] },
  apporder: { label: 'تطلب منها بالتطبيق', q: 'هل لها تطبيق جوال للطلب؟', variants: ['تطبيق للطلب', 'تطلب بالتطبيق', 'لها تطبيق طلبات', 'أبلكيشن طلبات'] },
  online: { label: 'أونلاين فقط', q: 'هل تعمل أونلاين فقط (بلا محلات)؟', variants: ['أونلاين', 'اونلاين فقط', 'بدون محلات', 'على النت فقط', 'إلكتروني فقط'] },
  airport: { label: 'في المطارات', q: 'هل تجدها في المطارات؟', variants: ['في المطار', 'المطارات', 'بالمطار', 'السوق الحرة'] },
  sponsor: { label: 'ترعى الرياضة', q: 'هل ترعى أندية أو بطولات رياضية؟', variants: ['راعي', 'ترعى أندية', 'رعاية رياضية', 'على قمصان الأندية', 'راعي رسمي'] },
  ramadan: { label: 'إعلانات رمضان', q: 'هل إعلاناتها مشهورة في رمضان؟', variants: ['رمضان', 'إعلان رمضان', 'دعاية رمضان', 'رمضانية', 'سفرة رمضان'] },
} satisfies Record<string, TagDef>;
export type BrandTag = keyof typeof BRAND_TAGS;

/* ---------------- A brand's facts ---------------- */

export interface BrandFacts {
  /** CITY_COUNTRIES key. */
  country: string;
  fields: BrandField[];
  founded: number;
  tier: Tier;
  tags: BrandTag[];
  some?: BrandTag[];
  checked?: string;
}

export function cleanBrandFacts(raw: unknown, now = new Date()): BrandFacts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const country = String(r.country ?? '').toLowerCase();
  if (!CITY_COUNTRIES[country]) return null;
  const fields = pickMany(r.fields, FIELDS, 6);
  const founded = pickYear(r.founded, now);
  const tier = pickOne(r.tier, TIERS);
  if (!fields.length || !founded || !tier) return null;
  return { country, fields, founded, tier, ...(pickTags(r, BRAND_TAGS) as { tags: BrandTag[]; some?: BrandTag[] }), ...checkedOf(r) };
}

export const BRAND_FIELDS_FORM: FieldSpec[] = [
  { key: 'country', label: 'الدولة', kind: 'one', options: Object.fromEntries(Object.entries(CITY_COUNTRIES).map(([k, c]) => [k, c.name])) },
  { key: 'fields', label: 'المجال', kind: 'many', options: Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f.label])) },
  { key: 'founded', label: 'سنة التأسيس', kind: 'year' },
  { key: 'tier', label: 'السعر', kind: 'one', options: TIERS },
  { key: 'tags', label: 'صفات', kind: 'tags', options: Object.fromEntries(Object.entries(BRAND_TAGS).map(([k, t]) => [k, t.label])) },
];

/* ---------------- Properties and questions ---------------- */

const A = (id: string, label: string): Attribute => ({ id, label, section: BRANDS });
const Q = (id: string, attr: string, text: string, variants: string[]): Question => ({ id, attr, text, variants: [...new Set(variants)], section: BRANDS });

/** Every brands property with its question (attributes br_…, questions brq_…). */
export function brandsContent(): { attributes: Attribute[]; questions: Question[] } {
  const attributes: Attribute[] = [];
  const questions: Question[] = [];
  const add = (attr: string, label: string, text: string, variants: string[]) => {
    attributes.push(A(attr, label));
    questions.push(Q(attr.replace(/^br_/, 'brq_'), attr, text, variants));
  };
  for (const [id, f] of Object.entries(FIELDS)) add(`br_f_${id}`, f.label, f.q, f.variants);
  // Where from
  add('br_gulf', 'خليجية', 'هل هي خليجية؟', ['خليجية', 'خليجي', 'من الخليج', 'من دول الخليج']);
  add('br_arab', 'عربية', 'هل هي عربية؟', ['عربية', 'عربي', 'من دولة عربية', 'منتج عربي']);
  add('br_europe', 'أوروبية', 'هل هي أوروبية؟', ['أوروبية', 'اوروبية', 'أوروبي', 'من أوروبا']);
  add('br_asia', 'آسيوية', 'هل هي من شرق آسيا أو جنوبها؟', ['آسيوية', 'اسيوية', 'آسيوي', 'من آسيا', 'شرق آسيا']);
  for (const [id, c] of Object.entries(BRAND_COUNTRIES)) add(`br_c_${id}`, c.adj, `هل هي ${c.adj}؟`, c.variants);
  // Price
  add('br_luxury', 'فخمة', 'هل هي ماركة فخمة وغالية؟', ['فخمة', 'غالية', 'فاخرة', 'للأغنياء', 'براند فخم', 'كشخة']);
  add('br_cheap', 'في متناول الجميع', 'هل أسعارها في متناول الجميع؟', ['رخيصة', 'سعرها مناسب', 'في متناول الجميع', 'اقتصادية', 'للكل']);
  // Age (worked out for today)
  add('br_old100', 'عمرها أكثر من 100 سنة', 'هل عمرها أكثر من 100 سنة؟', ['أكثر من مئة سنة', 'قديمة جداً', 'عمرها طويل', 'تاريخية', 'مئة سنة']);
  add('br_pre1950', 'تأسست قبل 1950', 'هل تأسست قبل 1950؟', ['قبل 1950', 'قديمة', 'تأسست قديماً', 'قبل الخمسينات']);
  add('br_1950_2000', 'تأسست بين 1950 و2000', 'هل تأسست بين 1950 و2000؟', ['بين 1950 و 2000', 'من النصف الثاني من القرن العشرين', 'تأسست في الثمانينات', 'تأسست في السبعينات']);
  add('br_post2000', 'تأسست بعد 2000', 'هل تأسست بعد سنة 2000؟', ['بعد 2000', 'جديدة', 'حديثة', 'تأسست حديثاً', 'شركة ناشئة']);
  add('br_mid', 'أسعارها متوسطة', 'هل أسعارها متوسطة (لا رخيصة ولا فخمة)؟', ['أسعارها متوسطة', 'سعرها متوسط', 'لا رخيصة ولا غالية', 'متوسطة السعر']);
  add('br_multi', 'أكثر من مجال', 'هل تعمل في أكثر من مجال؟', ['أكثر من مجال', 'مجالات كثيرة', 'تبيع أشياء مختلفة', 'متعددة المجالات']);
  for (const [id, t] of Object.entries(BRAND_TAGS)) add(`br_t_${id}`, t.label, t.q, t.variants);
  return { attributes, questions };
}

/* ---------------- Facts → answers ---------------- */

const EAST_ASIA = new Set(['jp', 'kr', 'cn', 'tw', 'in', 'id', 'th', 'vn', 'my', 'sg', 'ph']);

export function deriveBrandAnswers(f: BrandFacts, now = new Date()): { yes: string[]; sometimes: string[] } {
  const a = answers();
  for (const x of f.fields) a.yes(`br_f_${x}`);
  if (f.fields.includes('soda')) a.yes('br_f_drink');
  if (f.fields.includes('sport') || f.fields.includes('fashion')) a.some('br_f_clothes');
  if (f.fields.includes('phones')) a.yes('br_f_electronics');
  if (f.fields.includes('social')) a.yes('br_f_app');
  const c = CITY_COUNTRIES[f.country];
  if (BRAND_COUNTRIES[f.country]) a.yes(`br_c_${f.country}`);
  if (c?.region) a.yes('br_arab');
  if (c?.region === 'gulf') a.yes('br_gulf');
  if (c?.cont === 'eu') a.yes('br_europe');
  if (EAST_ASIA.has(f.country)) a.yes('br_asia');
  if (f.tier === 'luxury') a.yes('br_luxury');
  if (f.tier === 'cheap') a.yes('br_cheap');
  if (f.tier === 'mid') a.some('br_cheap');
  const age = now.getFullYear() - f.founded;
  a.put('br_old100', age > 101 ? 'yes' : age >= 99 ? 'sometimes' : 'no');
  if (f.founded < 1950) a.yes('br_pre1950');
  if (f.founded > 2000) a.yes('br_post2000');
  if (f.founded >= 1950 && f.founded <= 2000) a.yes('br_1950_2000');
  if (f.tier === 'mid') a.yes('br_mid');
  if (f.fields.length > 1) a.yes('br_multi');
  for (const t of f.tags) a.yes(`br_t_${t}`);
  for (const t of f.some ?? []) a.some(`br_t_${t}`);
  if (f.tags.includes('online')) a.some('br_t_apporder');
  return a.done();
}

const FIELD_ICON: Partial<Record<BrandField, string>> = {
  restaurant: '🍔', cafe: '☕', food: '🛒', drink: '🥤', soda: '🥤', sweets: '🍫', dairy: '🥛', clothes: '👕', sport: '👟', fashion: '👜',
  beauty: '💄', watches: '⌚', electronics: '💻', phones: '📱', app: '📲', social: '💬', store: '🛍️', pharmacy: '💊', toys: '🧸', games: '🎮',
  bank: '💳', telecom: '📶', airline: '✈️', delivery: '🛵', home: '🛋️', cars: '🚗', energy: '⛽',
};

export function brandItem(p: { id: string; name: string; aliases: string[]; facts: BrandFacts; hard?: boolean; disabled?: boolean }, now?: Date): Item {
  const first = p.facts.fields[0];
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    icon: FIELD_ICON[first] ?? '🏷️',
    category: FIELDS[first]?.label ?? 'براندات',
    ...deriveBrandAnswers(p.facts, now),
    section: BRANDS,
    facts: p.facts,
    ...(p.hard ? { hard: true } : {}),
    ...(p.disabled ? { disabled: true } : {}),
  };
}

export function brandHint(f: BrandFacts, rng: () => number = Math.random): string {
  const c = CITY_COUNTRIES[f.country];
  const options = [
    `مجالها: ${f.fields.map((x) => FIELDS[x].label).join('، ')}`,
    c && `أصلها من ${c.name}`,
    `تأسست سنة ${f.founded}`,
  ].filter(Boolean) as string[];
  return options[Math.floor(rng() * options.length)];
}

/** For the admin panel: Saudi, Gulf and Arab, or the world. */
export const brandGroup = (f: BrandFacts): string => (f.country === 'sa' ? 'sa' : CITY_COUNTRIES[f.country]?.region ? 'arab' : 'world');
export const BRAND_GROUP_LABELS: Record<string, string> = { sa: '🇸🇦 سعودية', arab: '🌙 خليجية وعربية', world: '🌍 عالمية' };
