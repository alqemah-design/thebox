// The artists section: hide a singer, actor or comedian (Arab or international) and find them with
// questions about gender, profession, where they are from, age and when they started.
//
// Like the football section, an artist is stored as a few facts (ArtistFacts) and the answers to
// every question are worked out from them by code (deriveArtistAnswers): they stay consistent and
// the age is always computed for today. The properties and questions are generated from the tables.
import type { Attribute, Item, Question } from './types';

export const ARTISTS = 'artists' as const;

/* ---------------- Tables ---------------- */

export type Continent = 'as' | 'af' | 'eu' | 'na' | 'sa' | 'oc';
export const ART_CONTINENTS: Record<Continent, { name: string; adj: string; variants: string[] }> = {
  as: { name: 'آسيا', adj: 'آسيوي', variants: ['من آسيا', 'فنان آسيوي', 'من القارة الآسيوية'] },
  af: { name: 'أفريقيا', adj: 'أفريقي', variants: ['من أفريقيا', 'فنان أفريقي', 'من القارة الأفريقية'] },
  eu: { name: 'أوروبا', adj: 'أوروبي', variants: ['من أوروبا', 'فنان أوروبي', 'من القارة الأوروبية'] },
  na: { name: 'أمريكا الشمالية', adj: 'من أمريكا الشمالية', variants: ['من أمريكا الشمالية', 'من قارة أمريكا الشمالية', 'أمريكي الشمالية'] },
  sa: { name: 'أمريكا الجنوبية', adj: 'من أمريكا الجنوبية', variants: ['لاتيني', 'من أمريكا اللاتينية', 'من امريكا الجنوبيه'] },
  oc: { name: 'أستراليا وأوقيانوسيا', adj: 'من أستراليا وأوقيانوسيا', variants: ['من قارة أستراليا', 'من أوقيانوسيا'] },
};

/** Arab regions (each has its question: «هل هو خليجي؟»…). */
export type Region = 'gulf' | 'iraq' | 'levant' | 'egypt' | 'maghreb' | 'other';
export const REGIONS: Record<Exclude<Region, 'other'>, { adj: string; q: string; variants: string[] }> = {
  gulf: { adj: 'خليجي', q: 'هل هو من الخليج؟', variants: ['خليجي', 'خليجية', 'من دول الخليج', 'فنان خليجي', 'من الخليج العربي'] },
  iraq: { adj: 'عراقي', q: 'هل هو عراقي؟', variants: ['عراقي', 'عراقية', 'من العراق', 'فنان عراقي'] },
  levant: { adj: 'شامي', q: 'هل هو من بلاد الشام؟', variants: ['شامي', 'شامية', 'من الشام', 'سوري أو لبناني أو أردني أو فلسطيني', 'من بلاد الشام'] },
  egypt: { adj: 'مصري', q: 'هل هو مصري؟', variants: ['مصري', 'مصرية', 'من مصر', 'فنان مصري', 'من ام الدنيا'] },
  maghreb: { adj: 'مغاربي', q: 'هل هو من المغرب العربي؟', variants: ['مغاربي', 'مغاربية', 'من المغرب العربي', 'من شمال أفريقيا', 'مغربي أو جزائري أو تونسي'] },
};

export interface Country {
  name: string;
  /** "سعودي" (used in «هل هو سعودي؟»). */
  adj: string;
  flag: string;
  cont: Continent;
  /** Arab countries: their region. */
  region?: Region;
  also?: string[];
  /** Wikidata item of the country (and of former states). */
  qid: string;
  qids?: string[];
}

export const COUNTRIES: Record<string, Country> = {
  // The Gulf
  sa: { name: 'السعودية', adj: 'سعودي', flag: '🇸🇦', cont: 'as', region: 'gulf', also: ['المملكة'], qid: 'Q851' },
  kw: { name: 'الكويت', adj: 'كويتي', flag: '🇰🇼', cont: 'as', region: 'gulf', qid: 'Q817' },
  ae: { name: 'الإمارات', adj: 'إماراتي', flag: '🇦🇪', cont: 'as', region: 'gulf', also: ['الامارات'], qid: 'Q878' },
  qa: { name: 'قطر', adj: 'قطري', flag: '🇶🇦', cont: 'as', region: 'gulf', qid: 'Q846' },
  bh: { name: 'البحرين', adj: 'بحريني', flag: '🇧🇭', cont: 'as', region: 'gulf', qid: 'Q398' },
  om: { name: 'عُمان', adj: 'عُماني', flag: '🇴🇲', cont: 'as', region: 'gulf', also: ['عمان'], qid: 'Q842' },
  ye: { name: 'اليمن', adj: 'يمني', flag: '🇾🇪', cont: 'as', region: 'other', qid: 'Q805', qids: ['Q267584', 'Q199841'] },
  // Iraq and the Levant
  iq: { name: 'العراق', adj: 'عراقي', flag: '🇮🇶', cont: 'as', region: 'iraq', qid: 'Q796' },
  sy: { name: 'سوريا', adj: 'سوري', flag: '🇸🇾', cont: 'as', region: 'levant', also: ['سورية'], qid: 'Q858' },
  lb: { name: 'لبنان', adj: 'لبناني', flag: '🇱🇧', cont: 'as', region: 'levant', qid: 'Q822' },
  jo: { name: 'الأردن', adj: 'أردني', flag: '🇯🇴', cont: 'as', region: 'levant', also: ['الاردن'], qid: 'Q810' },
  ps: { name: 'فلسطين', adj: 'فلسطيني', flag: '🇵🇸', cont: 'as', region: 'levant', qid: 'Q219060', qids: ['Q23792'] },
  // Egypt, Sudan, the Maghreb
  eg: { name: 'مصر', adj: 'مصري', flag: '🇪🇬', cont: 'af', region: 'egypt', qid: 'Q79', qids: ['Q1047060', 'Q2914461'] },
  sd: { name: 'السودان', adj: 'سوداني', flag: '🇸🇩', cont: 'af', region: 'other', qid: 'Q1049' },
  ly: { name: 'ليبيا', adj: 'ليبي', flag: '🇱🇾', cont: 'af', region: 'maghreb', qid: 'Q1016' },
  tn: { name: 'تونس', adj: 'تونسي', flag: '🇹🇳', cont: 'af', region: 'maghreb', qid: 'Q948' },
  dz: { name: 'الجزائر', adj: 'جزائري', flag: '🇩🇿', cont: 'af', region: 'maghreb', qid: 'Q262' },
  ma: { name: 'المغرب', adj: 'مغربي', flag: '🇲🇦', cont: 'af', region: 'maghreb', qid: 'Q1028' },
  // The world
  us: { name: 'أمريكا', adj: 'أمريكي', flag: '🇺🇸', cont: 'na', also: ['الولايات المتحدة', 'امريكا'], qid: 'Q30' },
  ca: { name: 'كندا', adj: 'كندي', flag: '🇨🇦', cont: 'na', qid: 'Q16' },
  mx: { name: 'المكسيك', adj: 'مكسيكي', flag: '🇲🇽', cont: 'na', qid: 'Q96' },
  jm: { name: 'جامايكا', adj: 'جامايكي', flag: '🇯🇲', cont: 'na', qid: 'Q766' },
  bb: { name: 'باربادوس', adj: 'باربادوسي', flag: '🇧🇧', cont: 'na', qid: 'Q244' },
  gb: { name: 'بريطانيا', adj: 'بريطاني', flag: '🇬🇧', cont: 'eu', also: ['إنجلترا', 'انجلترا', 'المملكة المتحدة', 'انجليزي'], qid: 'Q145', qids: ['Q174193', 'Q161885'] },
  ie: { name: 'أيرلندا', adj: 'أيرلندي', flag: '🇮🇪', cont: 'eu', also: ['ايرلندا'], qid: 'Q27' },
  fr: { name: 'فرنسا', adj: 'فرنسي', flag: '🇫🇷', cont: 'eu', qid: 'Q142' },
  it: { name: 'إيطاليا', adj: 'إيطالي', flag: '🇮🇹', cont: 'eu', also: ['ايطاليا'], qid: 'Q38' },
  es: { name: 'إسبانيا', adj: 'إسباني', flag: '🇪🇸', cont: 'eu', also: ['اسبانيا'], qid: 'Q29' },
  de: { name: 'ألمانيا', adj: 'ألماني', flag: '🇩🇪', cont: 'eu', also: ['المانيا'], qid: 'Q183', qids: ['Q713750', 'Q16957'] },
  se: { name: 'السويد', adj: 'سويدي', flag: '🇸🇪', cont: 'eu', qid: 'Q34' },
  gr: { name: 'اليونان', adj: 'يوناني', flag: '🇬🇷', cont: 'eu', qid: 'Q41' },
  ru: { name: 'روسيا', adj: 'روسي', flag: '🇷🇺', cont: 'eu', qid: 'Q159', qids: ['Q15180'] },
  tr: { name: 'تركيا', adj: 'تركي', flag: '🇹🇷', cont: 'as', also: ['تركيا'], qid: 'Q43' },
  ir: { name: 'إيران', adj: 'إيراني', flag: '🇮🇷', cont: 'as', qid: 'Q794' },
  in: { name: 'الهند', adj: 'هندي', flag: '🇮🇳', cont: 'as', also: ['بوليوود'], qid: 'Q668' },
  pk: { name: 'باكستان', adj: 'باكستاني', flag: '🇵🇰', cont: 'as', qid: 'Q843' },
  kr: { name: 'كوريا الجنوبية', adj: 'كوري', flag: '🇰🇷', cont: 'as', also: ['كوريا'], qid: 'Q884' },
  jp: { name: 'اليابان', adj: 'ياباني', flag: '🇯🇵', cont: 'as', qid: 'Q17' },
  cn: { name: 'الصين', adj: 'صيني', flag: '🇨🇳', cont: 'as', also: ['هونغ كونغ'], qid: 'Q148', qids: ['Q8646'] },
  br: { name: 'البرازيل', adj: 'برازيلي', flag: '🇧🇷', cont: 'sa', qid: 'Q155' },
  co: { name: 'كولومبيا', adj: 'كولومبي', flag: '🇨🇴', cont: 'sa', qid: 'Q739' },
  ar: { name: 'الأرجنتين', adj: 'أرجنتيني', flag: '🇦🇷', cont: 'sa', qid: 'Q414' },
  ng: { name: 'نيجيريا', adj: 'نيجيري', flag: '🇳🇬', cont: 'af', qid: 'Q1033' },
  za: { name: 'جنوب أفريقيا', adj: 'جنوب أفريقي', flag: '🇿🇦', cont: 'af', qid: 'Q258' },
  au: { name: 'أستراليا', adj: 'أسترالي', flag: '🇦🇺', cont: 'oc', also: ['استراليا'], qid: 'Q408' },
  nz: { name: 'نيوزيلندا', adj: 'نيوزيلندي', flag: '🇳🇿', cont: 'oc', qid: 'Q664' },
};

export type Role = 'singer' | 'actor' | 'comedian' | 'presenter' | 'composer';
export const ROLES: Record<Role, { name: string; group: string; q: string; variants: string[] }> = {
  singer: { name: 'مطرب', group: 'مطربون', q: 'هل هو مطرب؟', variants: ['مطرب', 'مطربة', 'مغني', 'مغنية', 'يغني', 'تغني', 'هل يغني', 'فنان غناء', 'مغني راب'] },
  actor: { name: 'ممثل', group: 'ممثلون', q: 'هل هو ممثل؟', variants: ['ممثل', 'ممثلة', 'يمثل', 'تمثل', 'هل يمثل', 'نجم سينما', 'ممثل مسلسلات', 'ممثل أفلام'] },
  comedian: { name: 'كوميدي', group: 'كوميديون', q: 'هل هو كوميدي؟', variants: ['كوميدي', 'كوميدية', 'فنان كوميدي', 'يضحك', 'أعماله كوميدية', 'ستاند أب كوميدي'] },
  presenter: { name: 'مقدم برامج', group: 'مقدمو برامج', q: 'هل هو مقدم برامج؟', variants: ['مقدم برامج', 'مقدمة برامج', 'مذيع', 'مذيعة', 'يقدم برنامج', 'مقدم تلفزيوني'] },
  composer: { name: 'ملحن', group: 'ملحنون', q: 'هل هو ملحن؟', variants: ['ملحن', 'ملحنة', 'يلحن', 'يكتب ألحان', 'موسيقار', 'مؤلف موسيقي'] },
};
const ROLE_IDS = Object.keys(ROLES) as Role[];

/* ---------------- Today ---------------- */

/** Stands in for today while a Worker's clock is not running yet (see football.ts today()). */
const CLOCK_FALLBACK = Date.UTC(2026, 11, 1);
function today(): Date {
  const now = new Date();
  return now.getUTCFullYear() < 2020 ? new Date(CLOCK_FALLBACK) : now;
}

/* ---------------- An artist's facts ---------------- */

export interface ArtistFacts {
  /** Year of birth. */
  born: number;
  /** Year they died. */
  died?: number;
  gender: 'm' | 'f';
  /** COUNTRIES key. */
  country: string;
  /** What they are known for, main one first (all of them answer «نعم»). */
  roles: Role[];
  /** Year they started (first album, film, show). Unknown: the brackets it may fall in answer «أحياناً». */
  start?: number;
  /** Was in a band / music group. */
  band?: boolean;
  /** Wikidata item ("Q…"). */
  qid?: string;
  /** When the facts were last checked, "YYYY-MM". */
  checked?: string;
}

/** Keep only well-formed facts (from the admin panel, an imported file or the data script). */
export function cleanArtistFacts(raw: unknown, now = today()): ArtistFacts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const year = now.getUTCFullYear();
  const born = Math.floor(Number(r.born));
  if (!(born >= 1880 && born <= year - 8)) return null;
  const country = String(r.country ?? '').toLowerCase();
  if (!COUNTRIES[country]) return null;
  const gender = r.gender === 'f' ? 'f' : r.gender === 'm' ? 'm' : null;
  if (!gender) return null;
  const roles = [...new Set((Array.isArray(r.roles) ? r.roles : []).map(String))].filter((x): x is Role => ROLE_IDS.includes(x as Role));
  if (!roles.length) return null;
  const died = Math.floor(Number(r.died));
  const start = Math.floor(Number(r.start));
  const checked = /^\d{4}-\d{2}$/.test(String(r.checked ?? '')) ? String(r.checked) : undefined;
  const qid = /^Q\d{1,12}$/.test(String(r.qid ?? '')) ? String(r.qid) : undefined;
  const isDead = died > born && died <= year;
  return {
    born,
    ...(isDead ? { died } : {}),
    gender,
    country,
    roles,
    ...(start >= born + 3 && start <= (isDead ? died : year) ? { start } : {}),
    ...(r.band === true ? { band: true } : {}),
    ...(qid ? { qid } : {}),
    ...(checked ? { checked } : {}),
  };
}

/* ---------------- Properties and questions ---------------- */

const A = (id: string, label: string): Attribute => ({ id, label, section: ARTISTS });
const Q = (id: string, attr: string, text: string, variants: string[]): Question => ({ id, attr, text, variants: [...new Set(variants)], section: ARTISTS });

/** Every artists property with its question (ids: attributes ar_…, questions aq_…). */
export function artistsContent(): { attributes: Attribute[]; questions: Question[] } {
  const attributes: Attribute[] = [];
  const questions: Question[] = [];
  const add = (attr: string, label: string, text: string, variants: string[]) => {
    attributes.push(A(attr, label));
    questions.push(Q(attr.replace(/^ar_/, 'aq_'), attr, text, variants));
  };

  // Who
  add('ar_female', 'امرأة', 'هل هي امرأة؟', ['امرأة', 'بنت', 'هل هي أنثى', 'فنانة', 'هل الشخصية امرأة', 'هل هي ست', 'حرمة']);
  add('ar_male', 'رجل', 'هل هو رجل؟', ['رجل', 'ذكر', 'هل هو ذكر', 'هل الشخصية رجل', 'ولد', 'رجّال']);
  for (const [id, r] of Object.entries(ROLES)) add(`ar_role_${id}`, r.name, r.q, r.variants);
  add('ar_sing_act', 'يغني ويمثل', 'هل يغني ويمثل معاً؟', ['مطرب وممثل', 'يغني ويمثل', 'مغني وممثل', 'غنى ومثل']);
  add('ar_band', 'في فرقة', 'هل كان عضواً في فرقة؟', ['في فرقة', 'عضو فرقة', 'فرقة موسيقية', 'كان في فرقة', 'ضمن فرقة', 'باند']);
  // Alive and age
  add('ar_alive', 'على قيد الحياة', 'هل هو على قيد الحياة؟', ['حي', 'عايش', 'هل هو حي', 'ما زال حياً', 'لسه عايش', 'هل هي حية']);
  add('ar_dead', 'متوفى', 'هل توفي؟', ['متوفى', 'مات', 'هل مات', 'الله يرحمه', 'توفى', 'ميت', 'متوفية', 'توفيت']);
  add('ar_age_u30', 'أقل من 30', 'هل عمره أقل من 30 سنة؟', ['تحت 30', 'عمره تحت الثلاثين', 'أصغر من 30', 'شاب', 'صغير في السن']);
  add('ar_age_30_45', 'بين 30 و45', 'هل عمره بين 30 و45 سنة؟', ['عمره بين 30 و 45', 'في الثلاثينات', 'في الثلاثينات أو الأربعينات']);
  add('ar_age_45_60', 'بين 45 و60', 'هل عمره بين 45 و60 سنة؟', ['عمره بين 45 و 60', 'في الخمسينات', 'فوق الأربعين']);
  add('ar_age_o60', 'أكبر من 60', 'هل عمره أكبر من 60 سنة؟', ['فوق 60', 'عمره فوق الستين', 'كبير في السن', 'أكبر من 60', 'شايب']);
  // Born (decade)
  add('ar_born_pre1950', 'مواليد قبل 1950', 'هل وُلد قبل 1950؟', ['مواليد قبل الخمسينات', 'من جيل الأربعينات', 'ولد في الأربعينات أو قبلها']);
  add('ar_born_1950s', 'مواليد الخمسينات', 'هل وُلد في الخمسينات؟', ['مواليد الخمسينات', 'من مواليد الخمسينيات', 'ولد في الخمسينات']);
  add('ar_born_1960s', 'مواليد الستينات', 'هل وُلد في الستينات؟', ['مواليد الستينات', 'من مواليد الستينيات', 'ولد في الستينات']);
  add('ar_born_1970s', 'مواليد السبعينات', 'هل وُلد في السبعينات؟', ['مواليد السبعينات', 'من مواليد السبعينيات', 'ولد في السبعينات']);
  add('ar_born_1980s', 'مواليد الثمانينات', 'هل وُلد في الثمانينات؟', ['مواليد الثمانينات', 'من مواليد الثمانينيات', 'ولد في الثمانينات']);
  add('ar_born_1990s', 'مواليد التسعينات أو بعدها', 'هل وُلد في التسعينات أو بعدها؟', ['مواليد التسعينات', 'من مواليد التسعينيات', 'ولد بعد 1990', 'من جيل الألفية']);
  // Career
  add('ar_start_pre1980', 'بدأ قبل 1980', 'هل بدأ مسيرته قبل 1980؟', ['بدأ قبل الثمانينات', 'فنان قديم', 'من جيل الزمن الجميل', 'من الزمن الجميل', 'بدأ في السبعينات أو قبلها']);
  add('ar_start_1980_99', 'بدأ بين 1980 و1999', 'هل بدأ مسيرته بين 1980 و1999؟', ['بدأ في الثمانينات', 'بدأ في التسعينات', 'من جيل التسعينات']);
  add('ar_start_2000s', 'بدأ بين 2000 و2009', 'هل بدأ مسيرته بين 2000 و2009؟', ['بدأ بعد الألفين', 'بدأ في الألفينات', 'من جيل الألفينات']);
  add('ar_start_2010', 'بدأ في 2010 أو بعدها', 'هل بدأ مسيرته في 2010 أو بعدها؟', ['فنان جديد', 'بدأ بعد 2010', 'من الجيل الجديد', 'مشهور حديثاً', 'نجم جديد']);
  add('ar_start_young', 'بدأ قبل العشرين', 'هل بدأ مسيرته قبل أن يبلغ 20 سنة؟', ['بدأ صغيراً', 'بدأ وهو صغير', 'اشتهر وهو طفل', 'بدأ قبل العشرين', 'بدأ في سن صغيرة']);
  add('ar_long_career', 'مسيرة أكثر من 40 سنة', 'هل استمرت مسيرته أكثر من 40 سنة؟', ['مسيرة طويلة', 'أكثر من 40 سنة فن', 'مسيرته طويلة', 'تاريخ فني طويل']);
  add('ar_died_pre2000', 'توفي قبل 2000', 'هل توفي قبل سنة 2000؟', ['مات قبل 2000', 'توفي في القرن العشرين', 'مات من زمان', 'توفي قبل الألفين']);
  // Where from
  add('ar_arab', 'عربي', 'هل هو عربي؟', ['عربي', 'عربية', 'فنان عربي', 'من دولة عربية', 'يتكلم عربي']);
  add('ar_foreign', 'أجنبي', 'هل هو أجنبي؟', ['أجنبي', 'أجنبية', 'غير عربي', 'فنان عالمي', 'من الغرب', 'خواجة']);
  for (const [id, r] of Object.entries(REGIONS)) {
    // Egypt and Iraq are one country each: their country question asks it.
    if (id === 'egypt' || id === 'iraq') continue;
    add(`ar_reg_${id}`, r.adj, r.q, r.variants);
  }
  for (const [id, c] of Object.entries(ART_CONTINENTS)) add(`ar_cont_${id}`, c.adj, `هل هو ${c.adj}؟`, c.variants);
  for (const [id, c] of Object.entries(COUNTRIES)) {
    add(`ar_cty_${id}`, c.adj, `هل هو ${c.adj}؟`, [c.adj, `${c.adj}ة`, `من ${c.name}`, `هل هو من ${c.name}`, `جنسيته ${c.adj}ة`, ...(c.also ?? []).map((a) => `من ${a}`)]);
  }
  return { attributes, questions };
}

/* ---------------- Facts → answers ---------------- */

export function artistAge(f: ArtistFacts, now: Date): number {
  return (f.died && f.died < now.getUTCFullYear() ? f.died : now.getUTCFullYear()) - f.born;
}

/** The properties that are true ("yes") or partly true ("sometimes") for an artist, today. */
export function deriveArtistAnswers(f: ArtistFacts, now = today()): { yes: string[]; sometimes: string[] } {
  const yes = new Set<string>();
  const sometimes = new Set<string>();
  const year = now.getUTCFullYear();
  yes.add(f.gender === 'f' ? 'ar_female' : 'ar_male');
  for (const r of f.roles) yes.add(`ar_role_${r}`);
  if (f.roles.includes('singer') && f.roles.includes('actor')) yes.add('ar_sing_act');
  if (f.band) yes.add('ar_band');
  yes.add(f.died ? 'ar_dead' : 'ar_alive');

  // Only the year of birth is known: this year's age is one of two numbers.
  const age = artistAge(f, now);
  const ages = [age - 1, age];
  const bracket = (attr: string, test: (a: number) => boolean) => {
    const hits = ages.filter(test).length;
    if (hits === 2) yes.add(attr);
    else if (hits === 1) sometimes.add(attr);
  };
  bracket('ar_age_u30', (a) => a < 30);
  bracket('ar_age_30_45', (a) => a >= 30 && a <= 45);
  bracket('ar_age_45_60', (a) => a > 45 && a <= 60);
  bracket('ar_age_o60', (a) => a > 60);

  const decade = f.born < 1950 ? 'pre1950' : f.born < 1960 ? '1950s' : f.born < 1970 ? '1960s' : f.born < 1980 ? '1970s' : f.born < 1990 ? '1980s' : '1990s';
  yes.add(`ar_born_${decade}`);

  // When they started: known, or (unknown) every bracket between the ages of 10 and 35.
  const startBrackets: [string, number, number][] = [['ar_start_pre1980', 0, 1979], ['ar_start_1980_99', 1980, 1999], ['ar_start_2000s', 2000, 2009], ['ar_start_2010', 2010, 9999]];
  if (f.start) {
    for (const [attr, from, to] of startBrackets) if (f.start >= from && f.start <= to) yes.add(attr);
  } else {
    const from = f.born + 10;
    const to = Math.min(f.born + 35, f.died ?? year, year);
    const hits = startBrackets.filter(([, a, b]) => a <= to && b >= from);
    for (const [attr] of hits) (hits.length === 1 ? yes : sometimes).add(attr);
  }

  // Started young / a long career: known from the start year, or (unknown) from every start between 10 and 35.
  const end = Math.min(f.died ?? year, year);
  const starts = f.start ? [f.start] : [f.born + 10, f.born + 35];
  const test = (attr: string, ok: (st: number) => boolean) => {
    const hits = starts.filter(ok).length;
    if (hits === starts.length) yes.add(attr);
    else if (hits) sometimes.add(attr);
  };
  test('ar_start_young', (st) => st - f.born < 20);
  test('ar_long_career', (st) => end - st > 40);
  if (f.died && f.died < 2000) yes.add('ar_died_pre2000');

  const c = COUNTRIES[f.country];
  if (c) {
    yes.add(`ar_cty_${f.country}`);
    yes.add(`ar_cont_${c.cont}`);
    if (c.region) {
      yes.add('ar_arab');
      if (c.region !== 'other' && c.region !== 'egypt' && c.region !== 'iraq') yes.add(`ar_reg_${c.region}`);
    } else yes.add('ar_foreign');
  }
  for (const a of yes) sometimes.delete(a);
  return { yes: [...yes], sometimes: [...sometimes] };
}

const mainGroup = (f: ArtistFacts) => ROLES[f.roles[0]]?.group ?? 'فنانون';

/** An artist as a hidden item, with today's answers. */
export function artistItem(p: { id: string; name: string; aliases: string[]; facts: ArtistFacts; hard?: boolean; disabled?: boolean }, now = today()): Item {
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    icon: COUNTRIES[p.facts.country]?.flag ?? '🎤',
    category: mainGroup(p.facts),
    ...deriveArtistAnswers(p.facts, now),
    section: ARTISTS,
    facts: p.facts,
    ...(p.hard ? { hard: true } : {}),
    ...(p.disabled ? { disabled: true } : {}),
  };
}

/** 💡 card for an artist: one fact about them, chosen at random. */
export function artistHint(f: ArtistFacts, rng: () => number = Math.random): string {
  const c = COUNTRIES[f.country];
  const she = f.gender === 'f';
  const role = ROLES[f.roles[0]].name;
  const options = [
    c && (c.region ? (she ? 'فنانة عربية' : 'فنان عربي') : `من ${ART_CONTINENTS[c.cont].name}`),
    she ? `تُعرف بأنها ${role.replace(/^(\S+)/, '$1ة')}` : `يُعرف بأنه ${role}`,
    f.died ? (she ? 'رحلت عن عالمنا' : 'رحل عن عالمنا') : 'على قيد الحياة',
  ].filter(Boolean) as string[];
  return options[Math.floor(rng() * options.length)];
}

/** For the admin panel: Arab or international. */
export const artistGroup = (f: ArtistFacts): 'arab' | 'world' => (COUNTRIES[f.country]?.region ? 'arab' : 'world');
