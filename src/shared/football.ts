// The football section: hide a footballer (playing or retired) and find them with questions about
// nationality, clubs, leagues, position, age and trophies.
//
// A player is stored as a few facts (PlayerFacts). The answers to every question are worked out
// from the facts by code (deriveAnswers), never typed one by one: the answers stay consistent, a
// transfer is one change, and the age is always computed for today.
// The football properties and questions are generated from the tables below.
import type { Attribute, Item, Question } from './types';

export const FOOTBALL = 'football' as const;

/* ---------------- Tables ---------------- */

export type Continent = 'eu' | 'sa' | 'af' | 'as' | 'na';
export const CONTINENTS: Record<Continent, { name: string; adj: string; variants: string[] }> = {
  eu: { name: 'أوروبا', adj: 'أوروبي', variants: ['من أوروبا', 'لاعب أوروبي', 'من القارة الأوروبية'] },
  sa: { name: 'أمريكا الجنوبية', adj: 'من أمريكا الجنوبية', variants: ['لاتيني', 'من أمريكا اللاتينية', 'لاعب لاتيني', 'من امريكا الجنوبيه'] },
  af: { name: 'أفريقيا', adj: 'أفريقي', variants: ['من أفريقيا', 'لاعب أفريقي', 'من القارة السمراء'] },
  as: { name: 'آسيا', adj: 'آسيوي', variants: ['من آسيا', 'لاعب آسيوي', 'من القارة الآسيوية'] },
  na: { name: 'أمريكا الشمالية', adj: 'من أمريكا الشمالية', variants: ['من أمريكا الشمالية', 'من الكونكاكاف'] },
};

export interface Nation {
  name: string;
  /** "برازيلي" (used in «هل هو برازيلي؟»). */
  adj: string;
  flag: string;
  cont: Continent;
  arab?: boolean;
  gulf?: boolean;
  /** Other ways players name the country. */
  also?: string[];
  /** Wikidata item of the country (and of former states its players are listed under). */
  qid: string;
  qids?: string[];
}

export const NATIONS: Record<string, Nation> = {
  sa: { name: 'السعودية', adj: 'سعودي', flag: '🇸🇦', cont: 'as', arab: true, gulf: true, also: ['المنتخب السعودي', 'الأخضر'], qid: 'Q851' },
  qa: { name: 'قطر', adj: 'قطري', flag: '🇶🇦', cont: 'as', arab: true, gulf: true, also: ['العنابي'], qid: 'Q846' },
  ae: { name: 'الإمارات', adj: 'إماراتي', flag: '🇦🇪', cont: 'as', arab: true, gulf: true, also: ['الأبيض الإماراتي'], qid: 'Q878' },
  kw: { name: 'الكويت', adj: 'كويتي', flag: '🇰🇼', cont: 'as', arab: true, gulf: true, qid: 'Q817' },
  om: { name: 'عُمان', adj: 'عُماني', flag: '🇴🇲', cont: 'as', arab: true, gulf: true, qid: 'Q842' },
  bh: { name: 'البحرين', adj: 'بحريني', flag: '🇧🇭', cont: 'as', arab: true, gulf: true, qid: 'Q398' },
  iq: { name: 'العراق', adj: 'عراقي', flag: '🇮🇶', cont: 'as', arab: true, also: ['أسود الرافدين'], qid: 'Q796' },
  jo: { name: 'الأردن', adj: 'أردني', flag: '🇯🇴', cont: 'as', arab: true, qid: 'Q810' },
  eg: { name: 'مصر', adj: 'مصري', flag: '🇪🇬', cont: 'af', arab: true, also: ['الفراعنة'], qid: 'Q79' },
  ma: { name: 'المغرب', adj: 'مغربي', flag: '🇲🇦', cont: 'af', arab: true, also: ['أسود الأطلس'], qid: 'Q1028' },
  dz: { name: 'الجزائر', adj: 'جزائري', flag: '🇩🇿', cont: 'af', arab: true, also: ['محاربي الصحراء'], qid: 'Q262' },
  tn: { name: 'تونس', adj: 'تونسي', flag: '🇹🇳', cont: 'af', arab: true, also: ['نسور قرطاج'], qid: 'Q948' },
  br: { name: 'البرازيل', adj: 'برازيلي', flag: '🇧🇷', cont: 'sa', also: ['السامبا', 'السيليساو'], qid: 'Q155' },
  ar: { name: 'الأرجنتين', adj: 'أرجنتيني', flag: '🇦🇷', cont: 'sa', also: ['التانغو'], qid: 'Q414' },
  uy: { name: 'الأوروغواي', adj: 'أوروغوياني', flag: '🇺🇾', cont: 'sa', also: ['الاورغواي'], qid: 'Q77' },
  co: { name: 'كولومبيا', adj: 'كولومبي', flag: '🇨🇴', cont: 'sa', qid: 'Q739' },
  fr: { name: 'فرنسا', adj: 'فرنسي', flag: '🇫🇷', cont: 'eu', also: ['الديوك'], qid: 'Q142' },
  es: { name: 'إسبانيا', adj: 'إسباني', flag: '🇪🇸', cont: 'eu', also: ['اسبانيا'], qid: 'Q29' },
  pt: { name: 'البرتغال', adj: 'برتغالي', flag: '🇵🇹', cont: 'eu', qid: 'Q45' },
  de: { name: 'ألمانيا', adj: 'ألماني', flag: '🇩🇪', cont: 'eu', also: ['المانيا', 'المانشافت'], qid: 'Q183', qids: ['Q713750'] },
  it: { name: 'إيطاليا', adj: 'إيطالي', flag: '🇮🇹', cont: 'eu', also: ['ايطاليا', 'الآزوري'], qid: 'Q38' },
  en: { name: 'إنجلترا', adj: 'إنجليزي', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cont: 'eu', also: ['انجلترا', 'انقلترا', 'بريطاني'], qid: 'Q21' },
  wa: { name: 'ويلز', adj: 'ويلزي', flag: '🏴󠁧󠁢󠁷󠁬󠁳󠁿', cont: 'eu', qid: 'Q25' },
  nl: { name: 'هولندا', adj: 'هولندي', flag: '🇳🇱', cont: 'eu', also: ['الطواحين'], qid: 'Q55', qids: ['Q29999'] },
  be: { name: 'بلجيكا', adj: 'بلجيكي', flag: '🇧🇪', cont: 'eu', qid: 'Q31' },
  hr: { name: 'كرواتيا', adj: 'كرواتي', flag: '🇭🇷', cont: 'eu', qid: 'Q224' },
  pl: { name: 'بولندا', adj: 'بولندي', flag: '🇵🇱', cont: 'eu', qid: 'Q36' },
  se: { name: 'السويد', adj: 'سويدي', flag: '🇸🇪', cont: 'eu', qid: 'Q34' },
  no: { name: 'النرويج', adj: 'نرويجي', flag: '🇳🇴', cont: 'eu', qid: 'Q20' },
  ua: { name: 'أوكرانيا', adj: 'أوكراني', flag: '🇺🇦', cont: 'eu', qid: 'Q212' },
  rs: { name: 'صربيا', adj: 'صربي', flag: '🇷🇸', cont: 'eu', qid: 'Q403', qids: ['Q37024', 'Q838261'] },
  cz: { name: 'التشيك', adj: 'تشيكي', flag: '🇨🇿', cont: 'eu', qid: 'Q213' },
  ge: { name: 'جورجيا', adj: 'جورجي', flag: '🇬🇪', cont: 'eu', qid: 'Q230' },
  tr: { name: 'تركيا', adj: 'تركي', flag: '🇹🇷', cont: 'eu', qid: 'Q43' },
  ng: { name: 'نيجيريا', adj: 'نيجيري', flag: '🇳🇬', cont: 'af', qid: 'Q1033' },
  sn: { name: 'السنغال', adj: 'سنغالي', flag: '🇸🇳', cont: 'af', qid: 'Q1041' },
  cm: { name: 'الكاميرون', adj: 'كاميروني', flag: '🇨🇲', cont: 'af', qid: 'Q1009' },
  ci: { name: 'ساحل العاج', adj: 'إيفواري', flag: '🇨🇮', cont: 'af', also: ['كوت ديفوار', 'عاجي'], qid: 'Q1008' },
  gh: { name: 'غانا', adj: 'غاني', flag: '🇬🇭', cont: 'af', qid: 'Q117' },
  kr: { name: 'كوريا الجنوبية', adj: 'كوري', flag: '🇰🇷', cont: 'as', qid: 'Q884' },
  jp: { name: 'اليابان', adj: 'ياباني', flag: '🇯🇵', cont: 'as', qid: 'Q17' },
  us: { name: 'أمريكا', adj: 'أمريكي', flag: '🇺🇸', cont: 'na', also: ['الولايات المتحدة'], qid: 'Q30' },
  mx: { name: 'المكسيك', adj: 'مكسيكي', flag: '🇲🇽', cont: 'na', qid: 'Q96' },
  // Added with the Wikidata player list (countries with many well-known players).
  ru: { name: 'روسيا', adj: 'روسي', flag: '🇷🇺', cont: 'eu', qid: 'Q159' },
  ch: { name: 'سويسرا', adj: 'سويسري', flag: '🇨🇭', cont: 'eu', qid: 'Q39' },
  dk: { name: 'الدنمارك', adj: 'دنماركي', flag: '🇩🇰', cont: 'eu', qid: 'Q35' },
  at: { name: 'النمسا', adj: 'نمساوي', flag: '🇦🇹', cont: 'eu', qid: 'Q40' },
  gr: { name: 'اليونان', adj: 'يوناني', flag: '🇬🇷', cont: 'eu', qid: 'Q41' },
  sc: { name: 'اسكتلندا', adj: 'اسكتلندي', flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', cont: 'eu', qid: 'Q22' },
  ie: { name: 'أيرلندا', adj: 'أيرلندي', flag: '🇮🇪', cont: 'eu', qid: 'Q27' },
  ba: { name: 'البوسنة', adj: 'بوسني', flag: '🇧🇦', cont: 'eu', also: ['البوسنة والهرسك'], qid: 'Q225' },
  cl: { name: 'تشيلي', adj: 'تشيلي', flag: '🇨🇱', cont: 'sa', qid: 'Q298' },
  py: { name: 'باراغواي', adj: 'باراغواياني', flag: '🇵🇾', cont: 'sa', also: ['البارغواي'], qid: 'Q733' },
  ir: { name: 'إيران', adj: 'إيراني', flag: '🇮🇷', cont: 'as', qid: 'Q794' },
  sy: { name: 'سوريا', adj: 'سوري', flag: '🇸🇾', cont: 'as', arab: true, also: ['نسور قاسيون'], qid: 'Q858' },
  lb: { name: 'لبنان', adj: 'لبناني', flag: '🇱🇧', cont: 'as', arab: true, qid: 'Q822' },
  ps: { name: 'فلسطين', adj: 'فلسطيني', flag: '🇵🇸', cont: 'as', arab: true, qid: 'Q219060' },
  ye: { name: 'اليمن', adj: 'يمني', flag: '🇾🇪', cont: 'as', arab: true, qid: 'Q805' },
  ly: { name: 'ليبيا', adj: 'ليبي', flag: '🇱🇾', cont: 'af', arab: true, qid: 'Q1016' },
  sd: { name: 'السودان', adj: 'سوداني', flag: '🇸🇩', cont: 'af', arab: true, qid: 'Q1049' },
};

export type LeagueId = 'eng' | 'esp' | 'ita' | 'ger' | 'fra' | 'sau' | 'por' | 'ned' | 'tur' | 'usa' | 'qat' | 'uae' | 'egy' | 'mar' | 'bra' | 'arg';
export const LEAGUES: Record<LeagueId, { name: string; country: string; also: string[]; europe?: boolean; /** Wikidata items of the league (and its former names). */ qids?: string[] }> = {
  eng: { name: 'الدوري الإنجليزي', country: 'en', also: ['البريميرليغ', 'البريميرليج', 'الدوري الانجليزي الممتاز', 'دوري انجليزي'], europe: true, qids: ['Q9448', 'Q19510', 'Q754839'] },
  esp: { name: 'الدوري الإسباني', country: 'es', also: ['الليغا', 'الليقا', 'لاليغا', 'دوري اسباني'], europe: true, qids: ['Q324867', 'Q35615'] },
  ita: { name: 'الدوري الإيطالي', country: 'it', also: ['الكالتشيو', 'السيري آ', 'دوري ايطالي'], europe: true, qids: ['Q15804', 'Q194052'] },
  ger: { name: 'الدوري الألماني', country: 'de', also: ['البوندسليغا', 'البوندسليقا', 'دوري الماني'], europe: true, qids: ['Q82595', 'Q152665'] },
  fra: { name: 'الدوري الفرنسي', country: 'fr', also: ['الليغ 1', 'دوري فرنسي'], europe: true, qids: ['Q13394', 'Q217374'] },
  sau: { name: 'الدوري السعودي', country: 'sa', also: ['دوري روشن', 'دوري المحترفين السعودي', 'دوري سعودي'], qids: ['Q255633', 'Q2656109'] },
  por: { name: 'الدوري البرتغالي', country: 'pt', also: ['دوري برتغالي'], europe: true, qids: ['Q182994'] },
  ned: { name: 'الدوري الهولندي', country: 'nl', also: ['الايريديفيزي', 'دوري هولندي'], europe: true, qids: ['Q167541'] },
  tur: { name: 'الدوري التركي', country: 'tr', also: ['دوري تركي'], europe: true, qids: ['Q485568', 'Q1141692'] },
  usa: { name: 'الدوري الأمريكي', country: 'us', also: ['الدوري الامريكي', 'إم إل إس', 'دوري امريكي'], qids: ['Q18543'] },
  qat: { name: 'الدوري القطري', country: 'qa', also: ['دوري نجوم قطر', 'دوري قطري'], qids: ['Q60681', 'Q2914098'] },
  uae: { name: 'الدوري الإماراتي', country: 'ae', also: ['دوري اماراتي'], qids: ['Q5334350'] },
  egy: { name: 'الدوري المصري', country: 'eg', also: ['دوري مصري'], qids: ['Q680619'] },
  mar: { name: 'الدوري المغربي', country: 'ma', also: ['البطولة الاحترافية', 'دوري مغربي'], qids: ['Q570246'] },
  bra: { name: 'الدوري البرازيلي', country: 'br', also: ['البرازيليراو', 'دوري برازيلي'], qids: ['Q206813', 'Q610175'] },
  arg: { name: 'الدوري الأرجنتيني', country: 'ar', also: ['دوري ارجنتيني'], qids: ['Q223170'] },
};

export interface Club {
  name: string;
  league: LeagueId;
  /** Nicknames and other spellings, e.g. «الريال», «البارسا». */
  also?: string[];
  /** Wikidata item of the club. */
  qid?: string;
}

export const CLUBS: Record<string, Club> = {
  // England
  man_city: { name: 'مانشستر سيتي', league: 'eng', also: ['السيتي', 'مان سيتي'], qid: 'Q50602' },
  man_utd: { name: 'مانشستر يونايتد', league: 'eng', also: ['اليونايتد', 'مان يونايتد', 'الشياطين الحمر'], qid: 'Q18656' },
  liverpool: { name: 'ليفربول', league: 'eng', also: ['الريدز'], qid: 'Q1130849' },
  arsenal: { name: 'أرسنال', league: 'eng', also: ['ارسنال', 'الآرسنال', 'المدفعجية'], qid: 'Q9617' },
  chelsea: { name: 'تشيلسي', league: 'eng', also: ['تشلسي', 'البلوز'], qid: 'Q9616' },
  tottenham: { name: 'توتنهام', league: 'eng', also: ['السبيرز'], qid: 'Q18741' },
  newcastle: { name: 'نيوكاسل', league: 'eng', qid: 'Q18716' },
  aston_villa: { name: 'أستون فيلا', league: 'eng', also: ['استون فيلا'], qid: 'Q18711' },
  everton: { name: 'إيفرتون', league: 'eng', also: ['ايفرتون'], qid: 'Q5794' },
  west_ham: { name: 'وست هام', league: 'eng', qid: 'Q18747' },
  // Spain
  real_madrid: { name: 'ريال مدريد', league: 'esp', also: ['الريال', 'الملكي', 'مدريد'], qid: 'Q8682' },
  barcelona: { name: 'برشلونة', league: 'esp', also: ['البارسا', 'برشلونه', 'البلوغرانا'], qid: 'Q7156' },
  atletico: { name: 'أتلتيكو مدريد', league: 'esp', also: ['اتلتيكو', 'الأتلتي'], qid: 'Q8701' },
  sevilla: { name: 'إشبيلية', league: 'esp', also: ['اشبيلية', 'سيفيا'], qid: 'Q10329' },
  valencia: { name: 'فالنسيا', league: 'esp', qid: 'Q10333' },
  villarreal: { name: 'فياريال', league: 'esp', also: ['الغواصات الصفراء'], qid: 'Q12297' },
  athletic: { name: 'أتلتيك بلباو', league: 'esp', also: ['بلباو'], qid: 'Q8687' },
  // Italy
  juventus: { name: 'يوفنتوس', league: 'ita', also: ['اليوفي', 'اليوفنتوس', 'السيدة العجوز'], qid: 'Q1422' },
  milan: { name: 'ميلان', league: 'ita', also: ['إيه سي ميلان', 'الروسونيري'], qid: 'Q1543' },
  inter: { name: 'إنتر ميلان', league: 'ita', also: ['الانتر', 'انتر', 'النيراتزوري'], qid: 'Q631' },
  roma: { name: 'روما', league: 'ita', also: ['الذئاب'], qid: 'Q2739' },
  napoli: { name: 'نابولي', league: 'ita', qid: 'Q2641' },
  lazio: { name: 'لاتسيو', league: 'ita', qid: 'Q2609' },
  // Germany
  bayern: { name: 'بايرن ميونخ', league: 'ger', also: ['البايرن', 'بايرن'], qid: 'Q15789' },
  dortmund: { name: 'بوروسيا دورتموند', league: 'ger', also: ['دورتموند'], qid: 'Q41420' },
  leverkusen: { name: 'باير ليفركوزن', league: 'ger', also: ['ليفركوزن'], qid: 'Q104761' },
  // France
  psg: { name: 'باريس سان جيرمان', league: 'fra', also: ['باريس', 'بي إس جي', 'سان جيرمان'], qid: 'Q483020' },
  marseille: { name: 'مارسيليا', league: 'fra', qid: 'Q132885' },
  lyon: { name: 'ليون', league: 'fra', qid: 'Q704' },
  monaco: { name: 'موناكو', league: 'fra', qid: 'Q180305' },
  // Portugal, Netherlands, Turkey
  benfica: { name: 'بنفيكا', league: 'por', qid: 'Q131499' },
  porto: { name: 'بورتو', league: 'por', qid: 'Q128446' },
  sporting: { name: 'سبورتينغ لشبونة', league: 'por', also: ['سبورتنج'], qid: 'Q75729' },
  ajax: { name: 'أياكس', league: 'ned', also: ['اياكس'], qid: 'Q81888' },
  psv: { name: 'آيندهوفن', league: 'ned', also: ['بي إس في'], qid: 'Q11938' },
  galatasaray: { name: 'غلطة سراي', league: 'tur', also: ['جلطة سراي'], qid: 'Q495299' },
  fenerbahce: { name: 'فنربخشة', league: 'tur', also: ['فنرباتشي'], qid: 'Q6601875' },
  // Saudi Arabia
  al_hilal: { name: 'الهلال', league: 'sau', also: ['الزعيم', 'الهلال السعودي'], qid: 'Q73965' },
  al_nassr: { name: 'النصر', league: 'sau', also: ['العالمي', 'النصر السعودي'], qid: 'Q482764' },
  al_ittihad: { name: 'الاتحاد', league: 'sau', also: ['العميد', 'الاتحاد السعودي', 'اتحاد جدة'], qid: 'Q309480' },
  al_ahli: { name: 'الأهلي', league: 'sau', also: ['الأهلي السعودي', 'الراقي', 'اهلي جدة'], qid: 'Q44441' },
  al_shabab: { name: 'الشباب', league: 'sau', also: ['الليث', 'الشباب السعودي'], qid: 'Q2636005' },
  al_ettifaq: { name: 'الاتفاق', league: 'sau', also: ['فارس الدهناء'], qid: 'Q72844' },
  al_qadsiah: { name: 'القادسية', league: 'sau', qid: 'Q286191' },
  al_taawoun: { name: 'التعاون', league: 'sau', also: ['السكري'], qid: 'Q2613971' },
  al_fateh: { name: 'الفتح', league: 'sau', qid: 'Q2701659' },
  // Gulf and Arab clubs
  al_sadd: { name: 'السد', league: 'qat', also: ['السد القطري'], qid: 'Q283545' },
  al_duhail: { name: 'الدحيل', league: 'qat', qid: 'Q1056948' },
  al_ain: { name: 'العين', league: 'uae', also: ['العين الإماراتي', 'الزعيم الإماراتي'], qid: 'Q812720' },
  al_ahly_eg: { name: 'الأهلي المصري', league: 'egy', also: ['الأهلي القاهري'], qid: 'Q223566' },
  zamalek: { name: 'الزمالك', league: 'egy', qid: 'Q286504' },
  wydad: { name: 'الوداد', league: 'mar', also: ['الوداد البيضاوي'], qid: 'Q1139095' },
  raja: { name: 'الرجاء', league: 'mar', also: ['الرجاء البيضاوي'], qid: 'Q1051514' },
  // Americas
  santos: { name: 'سانتوس', league: 'bra', qid: 'Q80955' },
  flamengo: { name: 'فلامنغو', league: 'bra', also: ['فلامنجو'], qid: 'Q17479' },
  boca: { name: 'بوكا جونيورز', league: 'arg', also: ['بوكا'], qid: 'Q170703' },
  river: { name: 'ريفر بليت', league: 'arg', also: ['ريفر بلايت'], qid: 'Q15799' },
  inter_miami: { name: 'إنتر ميامي', league: 'usa', also: ['انتر ميامي'], qid: 'Q16844931' },
  la_galaxy: { name: 'لوس أنجلوس غالاكسي', league: 'usa', also: ['جالاكسي', 'غالاكسي'], qid: 'Q204357' },
};

export type Pos = 'gk' | 'def' | 'mid' | 'wing' | 'fw';
export const POSITIONS: Record<Pos, { name: string; group: string; q: string; variants: string[] }> = {
  gk: { name: 'حارس مرمى', group: 'حراس مرمى', q: 'هل هو حارس مرمى؟', variants: ['حارس', 'قولر', 'جولر', 'يلعب حارس', 'حارس المرمى'] },
  def: { name: 'مدافع', group: 'مدافعون', q: 'هل هو مدافع؟', variants: ['يلعب في الدفاع', 'قلب دفاع', 'ظهير', 'يلعب مدافع', 'دفاع'] },
  mid: { name: 'لاعب وسط', group: 'لاعبو وسط', q: 'هل هو لاعب وسط؟', variants: ['يلعب في الوسط', 'لاعب ارتكاز', 'محور', 'صانع العاب', 'وسط'] },
  wing: { name: 'جناح', group: 'أجنحة', q: 'هل هو جناح؟', variants: ['يلعب جناح', 'يلعب على الطرف', 'جناح أيمن', 'جناح أيسر', 'على الأطراف'] },
  fw: { name: 'مهاجم', group: 'مهاجمون', q: 'هل هو مهاجم؟', variants: ['رأس حربة', 'يلعب مهاجم', 'مهاجم صريح', 'في الهجوم', 'هجوم'] },
};

export type AwardId = 'ballon_dor' | 'world_cup' | 'club_wc' | 'ucl' | 'euro' | 'copa' | 'afcon' | 'asian_cup' | 'acl' | 'caf_cl' | 'golden_shoe' | 'gulf_cup' | 'league';
export const AWARDS: Record<AwardId, { name: string; q: string; label: string; variants: string[] }> = {
  ballon_dor: { name: 'الكرة الذهبية', label: 'كرة ذهبية', q: 'هل فاز بالكرة الذهبية؟', variants: ['حصل على الكرة الذهبية', 'عنده كورة ذهبية', 'أخذ البالون دور', 'فاز بالبالون دور', 'الكرة الذهبية'] },
  world_cup: { name: 'كأس العالم', label: 'بطل كأس العالم', q: 'هل فاز بكأس العالم؟', variants: ['حصل على كأس العالم', 'بطل العالم', 'حقق كأس العالم', 'فاز بكاس العالم مع منتخبه', 'عنده كأس عالم'] },
  club_wc: { name: 'كأس العالم للأندية', label: 'كأس العالم للأندية', q: 'هل فاز بكأس العالم للأندية؟', variants: ['حصل على كأس العالم للأندية', 'بطل العالم للأندية', 'كأس العالم للأندية', 'فاز بمونديال الأندية'] },
  ucl: { name: 'دوري أبطال أوروبا', label: 'أبطال أوروبا', q: 'هل فاز بدوري أبطال أوروبا؟', variants: ['حصل على التشامبيونز', 'فاز بالتشامبيونزليج', 'حقق دوري الأبطال', 'عنده ذات الأذنين', 'دوري ابطال اوروبا'] },
  euro: { name: 'كأس أوروبا (اليورو)', label: 'اليورو', q: 'هل فاز باليورو؟', variants: ['فاز بكأس أمم أوروبا', 'حصل على اليورو', 'بطل أوروبا مع منتخبه', 'اليورو'] },
  copa: { name: 'كوبا أمريكا', label: 'كوبا أمريكا', q: 'هل فاز بكوبا أمريكا؟', variants: ['حصل على كوبا امريكا', 'بطل امريكا الجنوبية', 'كوبا امريكا'] },
  afcon: { name: 'كأس أمم أفريقيا', label: 'أمم أفريقيا', q: 'هل فاز بكأس أمم أفريقيا؟', variants: ['حصل على امم افريقيا', 'بطل افريقيا مع منتخبه', 'كأس الأمم الأفريقية'] },
  asian_cup: { name: 'كأس آسيا', label: 'كأس آسيا', q: 'هل فاز بكأس آسيا؟', variants: ['حصل على كأس آسيا', 'بطل آسيا مع منتخبه', 'كأس أمم آسيا'] },
  acl: { name: 'دوري أبطال آسيا', label: 'أبطال آسيا', q: 'هل فاز بدوري أبطال آسيا؟', variants: ['حصل على دوري ابطال اسيا', 'بطل آسيا مع ناديه', 'الآسيوية'] },
  caf_cl: { name: 'دوري أبطال أفريقيا', label: 'أبطال أفريقيا', q: 'هل فاز بدوري أبطال أفريقيا؟', variants: ['حصل على دوري ابطال افريقيا', 'بطل افريقيا مع ناديه'] },
  golden_shoe: { name: 'الحذاء الذهبي', label: 'الحذاء الذهبي', q: 'هل فاز بالحذاء الذهبي الأوروبي؟', variants: ['حصل على الحذاء الذهبي', 'الحذاء الذهبي', 'هداف أوروبا'] },
  gulf_cup: { name: 'كأس الخليج', label: 'كأس الخليج', q: 'هل فاز بكأس الخليج؟', variants: ['حصل على كأس الخليج', 'بطل الخليج', 'بطل كأس الخليج'] },
  league: { name: 'الدوري', label: 'بطل دوري', q: 'هل فاز ببطولة الدوري؟', variants: ['حصل على الدوري', 'بطل الدوري', 'فاز بالدوري', 'حقق الدوري'] },
};

/* ---------------- Today ---------------- */

/** Stands in for today while the clock is not running yet (see today()). */
export const CLOCK_FALLBACK = Date.UTC(2026, 11, 1);

/**
 * Today, for ages and checks. A Cloudflare Worker's clock reads 1970 while its code loads (outside
 * any request): an age worked out then is negative, and every player would be «under 25». Until
 * the clock runs, a recent date stands in; the game then works the answers out again with the real
 * date on the first request of each day (refreshDatedAnswers in content.ts).
 */
export function today(): Date {
  const now = new Date();
  return now.getUTCFullYear() < 2020 ? new Date(CLOCK_FALLBACK) : now;
}

/* ---------------- A player's facts ---------------- */

export interface PlayerFacts {
  /** Year of birth (the age is worked out for today). */
  born: number;
  /** NATIONS key, e.g. "br". */
  nation: string;
  /** Positions, main one first (the others answer «أحياناً»). */
  pos: Pos[];
  /** Stronger foot, when known. */
  foot?: 'L' | 'R';
  /** Current club: a CLUBS id or a free name. Absent when retired or without a club. */
  club?: string;
  /** League of the current club when it is not in CLUBS. */
  league?: LeagueId;
  /** Every club in their career (CLUBS ids or free names), the current one included. */
  clubs: string[];
  /** Leagues played in at clubs that are not in CLUBS. */
  leagues?: LeagueId[];
  awards?: AwardId[];
  /** Played at a World Cup. */
  wc?: boolean;
  /** Year they stopped playing. */
  retired?: number;
  /** Became a coach. */
  coach?: boolean;
  /** Year they died (legends): their age is the age they reached. */
  died?: number;
  /** When the facts were last checked, "YYYY-MM". */
  checked?: string;
  /** The player's Wikidata item ("Q615"): their facts can be checked again there. */
  qid?: string;
}

const POS_IDS = Object.keys(POSITIONS) as Pos[];
const AWARD_IDS = Object.keys(AWARDS) as AwardId[];
const LEAGUE_IDS = Object.keys(LEAGUES) as LeagueId[];

/** Keep only well-formed facts (from the admin panel or an AI answer). Null when unusable. */
export function cleanFacts(raw: unknown, now = today()): PlayerFacts | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const year = now.getUTCFullYear();
  const born = Math.floor(Number(r.born));
  if (!(born >= 1900 && born <= year - 14)) return null;
  const nation = String(r.nation ?? '').toLowerCase();
  if (!NATIONS[nation]) return null;
  const pos = [...new Set((Array.isArray(r.pos) ? r.pos : []).map(String))].filter((p): p is Pos => POS_IDS.includes(p as Pos));
  if (!pos.length) return null;
  const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const clubs = [...new Set((Array.isArray(r.clubs) ? r.clubs : []).map(text).filter(Boolean))].slice(0, 30);
  const club = text(r.club) || undefined;
  if (club && !clubs.includes(club)) clubs.push(club);
  const leagues = (Array.isArray(r.leagues) ? r.leagues : []).map(String).filter((l): l is LeagueId => LEAGUE_IDS.includes(l as LeagueId));
  const league = LEAGUE_IDS.includes(r.league as LeagueId) ? (r.league as LeagueId) : undefined;
  const awards = [...new Set((Array.isArray(r.awards) ? r.awards : []).map(String))].filter((a): a is AwardId => AWARD_IDS.includes(a as AwardId));
  const died = Math.floor(Number(r.died));
  const isDead = died >= born + 15 && died <= year;
  // A player who died stopped playing (by that year at the latest).
  const retired = isDead ? Math.min(Math.floor(Number(r.retired)) || died, died) : Math.floor(Number(r.retired));
  const checked = /^\d{4}-\d{2}$/.test(String(r.checked ?? '')) ? String(r.checked) : undefined;
  const qid = /^Q\d{1,12}$/.test(String(r.qid ?? '')) ? String(r.qid) : undefined;
  return {
    born,
    nation,
    pos,
    ...(r.foot === 'L' || r.foot === 'R' ? { foot: r.foot } : {}),
    ...(club && !(retired > 0) ? { club } : {}),
    ...(league && !CLUBS[club ?? ''] && !(retired > 0) ? { league } : {}),
    clubs,
    ...(leagues.length ? { leagues: [...new Set(leagues)] } : {}),
    ...(awards.length ? { awards } : {}),
    ...(r.wc === true ? { wc: true } : {}),
    ...(retired >= born + 15 && retired <= year ? { retired } : {}),
    ...(r.coach === true ? { coach: true } : {}),
    ...(isDead ? { died } : {}),
    ...(checked ? { checked } : {}),
    ...(qid ? { qid } : {}),
  };
}

/* ---------------- Properties and questions ---------------- */

/** "الهلال" → "للهلال", "ريال مدريد" → "لريال مدريد". */
const withLam = (name: string) => (name.startsWith('ال') ? `لل${name.slice(2)}` : `ل${name}`);
const withBa = (name: string) => `ب${name}`;

const A = (id: string, label: string): Attribute => ({ id, label, section: FOOTBALL });
const Q = (id: string, attr: string, text: string, variants: string[]): Question => ({ id, attr, text, variants: [...new Set(variants)], section: FOOTBALL });

/** Every football property with its question (ids: attributes fb_…, questions fq_…). */
export function footballContent(): { attributes: Attribute[]; questions: Question[] } {
  const attributes: Attribute[] = [];
  const questions: Question[] = [];
  const add = (attr: string, label: string, text: string, variants: string[]) => {
    attributes.push(A(attr, label));
    questions.push(Q(attr.replace(/^fb_/, 'fq_'), attr, text, variants));
  };

  // Status and age
  add('fb_active', 'يلعب حالياً', 'هل ما زال يلعب حالياً؟', ['يلعب حاليا', 'لسه يلعب', 'لسه ما اعتزل', 'لاعب حالي', 'ما زال يلعب الكورة']);
  add('fb_retired', 'معتزل', 'هل هو معتزل؟', ['اعتزل', 'لاعب معتزل', 'ترك الكورة', 'هل اعتزل اللعب', 'لاعب قديم']);
  add('fb_dead', 'متوفى', 'هل توفي؟', ['متوفى', 'مات', 'هل مات', 'الله يرحمه', 'توفى', 'ميت', 'انتقل الى رحمة الله']);
  add('fb_age_u25', 'أقل من 25 سنة', 'هل عمره أقل من 25 سنة؟', ['تحت 25', 'عمره تحت 25', 'أصغر من 25', 'لاعب صغير في السن', 'شاب']);
  add('fb_age_25_30', 'بين 25 و30', 'هل عمره بين 25 و30 سنة؟', ['عمره بين 25 و 30', 'بين ال25 وال30', 'في العشرينات المتأخرة']);
  add('fb_age_o30', 'أكبر من 30', 'هل عمره أكبر من 30 سنة؟', ['فوق 30', 'عمره فوق الثلاثين', 'أكبر من 30', 'كبير في السن']);
  add('fb_age_o40', 'أكبر من 40', 'هل عمره أكبر من 40 سنة؟', ['فوق 40', 'عمره فوق الاربعين', 'أكبر من 40']);
  // Year of birth (the decade people remember: «من جيل الثمانينات»)
  add('fb_born_pre80', 'مواليد قبل 1980', 'هل وُلد قبل 1980؟', ['قبل 1980', 'مواليد السبعينات', 'من جيل قديم', 'ولد قبل الثمانينات']);
  add('fb_born_80s', 'مواليد الثمانينات', 'هل وُلد في الثمانينات؟', ['مواليد الثمانينات', 'من جيل الثمانينات', 'ولد في الثمانينات', 'مواليد 198']);
  add('fb_born_90s', 'مواليد التسعينات', 'هل وُلد في التسعينات؟', ['مواليد التسعينات', 'من جيل التسعينات', 'ولد في التسعينات', 'مواليد 199']);
  add('fb_born_00s', 'مواليد 2000 أو بعدها', 'هل وُلد في سنة 2000 أو بعدها؟', ['مواليد الألفين', 'بعد 2000', 'من جيل الألفين', 'ولد بعد الألفين']);
  // Position and foot
  for (const [id, p] of Object.entries(POSITIONS)) add(`fb_pos_${id}`, p.name, p.q, p.variants);
  add('fb_left', 'أعسر', 'هل يلعب بالقدم اليسرى (أعسر)؟', ['أعسر', 'يسراوي', 'قدمه اليسرى', 'يلعب باليسار', 'رجله اليسرى أقوى', 'يلعب بالرجل اليسرى', 'رجله اليسار']);
  // Where they come from
  for (const [id, c] of Object.entries(CONTINENTS)) add(`fb_cont_${id}`, c.adj, `هل هو ${c.adj}؟`, c.variants);
  add('fb_arab', 'عربي', 'هل هو لاعب عربي؟', ['عربي', 'من دولة عربية', 'لاعب عربي']);
  add('fb_gulf', 'خليجي', 'هل هو لاعب خليجي؟', ['خليجي', 'من الخليج', 'من دول الخليج']);
  for (const [id, n] of Object.entries(NATIONS)) {
    add(`fb_nat_${id}`, n.adj, `هل هو ${n.adj}؟`, [n.adj, `من ${n.name}`, `هل هو من ${n.name}`, `جنسيته ${n.adj}ة`, `يلعب لمنتخب ${n.name}`, ...(n.also ?? []).map((a) => `من ${a}`)]);
  }
  // Clubs: ever, and now
  // The club's own name gets every wording; its nicknames the two most common ones (each wording
  // costs matching time on every question typed).
  for (const [id, c] of Object.entries(CLUBS)) {
    const also = c.also ?? [];
    add(`fb_club_${id}`, `لعب ${withLam(c.name)}`, `هل لعب ${withLam(c.name)}؟`, [
      `لعب في ${c.name}`, `لعب مع ${c.name}`, `هل كان في ${c.name}`, `سبق ولعب ${withLam(c.name)}`,
      ...also.flatMap((n) => [`لعب ${withLam(n)}`, `لعب في ${n}`, `سبق ولعب ${withLam(n)}`]),
    ]);
    add(`fb_now_${id}`, `${c.name} الآن`, `هل يلعب الآن في ${c.name}؟`, [
      `يلعب في ${c.name}`, `يلعب حاليا في ${c.name}`, `يلعب مع ${c.name}`, `ناديه الحالي ${c.name}`, `يلعب ${withLam(c.name)} الحين`,
      ...also.flatMap((n) => [`يلعب في ${n}`, `يلعب ${withLam(n)} الان`]),
    ]);
  }
  // Leagues: ever, and now («يلعب في السعودية» = the Saudi league)
  for (const [id, l] of Object.entries(LEAGUES)) {
    const names = [l.name, ...l.also];
    const country = NATIONS[l.country]?.name;
    add(`fb_lg_${id}`, `لعب في ${l.name}`, `هل لعب في ${l.name}؟`, [...names.map((n) => `لعب في ${n}`), `سبق ولعب في ${l.name}`, ...(country ? [`لعب في ${country}`] : [])]);
    add(`fb_lgnow_${id}`, `${l.name} الآن`, `هل يلعب الآن في ${l.name}؟`, [...names.map((n) => `يلعب في ${n}`), `يلعب حاليا في ${l.name}`, ...(country ? [`يلعب في ${country}`, `يلعب حاليا في ${country}`] : [])]);
  }
  // Career
  add('fb_europe', 'لعب في أوروبا', 'هل لعب في أوروبا؟', ['احترف في أوروبا', 'لعب في دوري أوروبي', 'لعب في اوروبا']);
  add('fb_abroad', 'لعب خارج بلده', 'هل لعب خارج بلده؟', ['احترف برا', 'لعب في الخارج', 'احترف خارج بلده', 'محترف خارجي']);
  add('fb_one_club', 'نادٍ واحد', 'هل لعب طول مسيرته في نادٍ واحد؟', ['لعب لنادي واحد فقط', 'ما غير ناديه', 'وفي لناديه', 'نادي واحد']);
  add('fb_many_clubs', '4 أندية أو أكثر', 'هل لعب لأربعة أندية أو أكثر؟', ['تنقل بين أندية كثيرة', 'لعب لأندية كثيرة', 'لعب لأكثر من 3 أندية']);
  add('fb_wc', 'لعب كأس العالم', 'هل لعب في كأس العالم؟', ['شارك في كأس العالم', 'لعب كأس العالم', 'لعب في المونديال', 'شارك في المونديال']);
  add('fb_coach', 'صار مدرباً', 'هل أصبح مدرباً؟', ['صار مدرب', 'يدرب', 'اشتغل مدرب', 'مدرب حاليا']);
  // Trophies
  for (const [id, a] of Object.entries(AWARDS)) add(`fb_aw_${id}`, a.label, a.q, a.variants);

  return { attributes, questions };
}

/* ---------------- Facts → answers ---------------- */

/** This year's age, or the age a player who died reached. */
export function ageOf(f: PlayerFacts, now: Date): number {
  return (f.died && f.died < now.getUTCFullYear() ? f.died : now.getUTCFullYear()) - f.born;
}

/** The properties that are true ("yes") or partly true ("sometimes") for a player, today. */
export function deriveAnswers(f: PlayerFacts, now = today()): { yes: string[]; sometimes: string[] } {
  const yes = new Set<string>();
  const sometimes = new Set<string>();
  const nation = NATIONS[f.nation];
  const active = !f.retired;
  yes.add(active ? 'fb_active' : 'fb_retired');
  if (f.died) yes.add('fb_dead');

  // Only the year of birth is known: this year's age is one of two numbers. A bracket that holds
  // only one of them answers «أحياناً».
  const age = ageOf(f, now);
  const ages = [age - 1, age];
  const bracket = (attr: string, test: (a: number) => boolean) => {
    const hits = ages.filter(test).length;
    if (hits === 2) yes.add(attr);
    else if (hits === 1) sometimes.add(attr);
  };
  bracket('fb_age_u25', (a) => a < 25);
  bracket('fb_age_25_30', (a) => a >= 25 && a <= 30);
  bracket('fb_age_o30', (a) => a > 30);
  bracket('fb_age_o40', (a) => a > 40);
  if (f.born < 1980) yes.add('fb_born_pre80');
  else if (f.born < 1990) yes.add('fb_born_80s');
  else if (f.born < 2000) yes.add('fb_born_90s');
  else yes.add('fb_born_00s');

  f.pos.forEach((p, i) => (i === 0 ? yes : sometimes).add(`fb_pos_${p}`));
  if (f.foot === 'L') yes.add('fb_left');

  if (nation) {
    yes.add(`fb_nat_${f.nation}`);
    yes.add(`fb_cont_${nation.cont}`);
    if (nation.arab) yes.add('fb_arab');
    if (nation.gulf) yes.add('fb_gulf');
  }

  const leaguesEver = new Set<LeagueId>(f.leagues ?? []);
  for (const c of f.clubs) {
    const club = CLUBS[c];
    if (!club) continue;
    yes.add(`fb_club_${c}`);
    leaguesEver.add(club.league);
  }
  if (active) {
    const club = f.club ? CLUBS[f.club] : undefined;
    if (club) yes.add(`fb_now_${f.club}`);
    const nowLeague = club?.league ?? f.league;
    if (nowLeague) {
      yes.add(`fb_lgnow_${nowLeague}`);
      leaguesEver.add(nowLeague);
    }
  }
  for (const l of leaguesEver) yes.add(`fb_lg_${l}`);
  if ([...leaguesEver].some((l) => LEAGUES[l].europe)) yes.add('fb_europe');
  if ([...leaguesEver].some((l) => LEAGUES[l].country !== f.nation)) yes.add('fb_abroad');
  if (f.clubs.length === 1) yes.add('fb_one_club');
  if (f.clubs.length >= 4) yes.add('fb_many_clubs');
  if (f.wc || f.awards?.includes('world_cup')) yes.add('fb_wc');
  if (f.coach) yes.add('fb_coach');
  for (const a of f.awards ?? []) yes.add(`fb_aw_${a}`);
  for (const a of yes) sometimes.delete(a);
  return { yes: [...yes], sometimes: [...sometimes] };
}

/** A player as a hidden item, with today's answers. */
export function playerItem(p: { id: string; name: string; aliases: string[]; facts: PlayerFacts; hard?: boolean; disabled?: boolean }, now = today()): Item {
  const { yes, sometimes } = deriveAnswers(p.facts, now);
  return {
    id: p.id,
    name: p.name,
    aliases: p.aliases,
    icon: NATIONS[p.facts.nation]?.flag ?? '⚽',
    category: POSITIONS[p.facts.pos[0]]?.group ?? 'لاعبون',
    yes,
    sometimes,
    section: FOOTBALL,
    facts: p.facts,
    ...(p.hard ? { hard: true } : {}),
    ...(p.disabled ? { disabled: true } : {}),
  };
}

/** Recompute the answers of football items (the age changes every year). Other items as they are. */
export function withFootballAnswers(items: Item[], now = today()): Item[] {
  return items.map((i) => {
    if (!i.facts || i.section !== FOOTBALL) return i;
    const f = i.facts as PlayerFacts;
    return { ...i, ...deriveAnswers(f, now), icon: NATIONS[f.nation]?.flag ?? i.icon };
  });
}

/** 💡 card for a player: one fact about them, chosen at random. */
export function footballHint(f: PlayerFacts, rng: () => number = Math.random, now = today()): string {
  const nation = NATIONS[f.nation];
  const age = ageOf(f, now);
  const options = [
    nation && `قارته: ${CONTINENTS[nation.cont].name}`,
    `مركزه: ${POSITIONS[f.pos[0]].name}`,
    f.died ? 'أسطورة رحل عن عالمنا' : f.retired ? 'لاعب معتزل' : age < 25 ? 'لاعب حالي وعمره أقل من 25' : 'لاعب حالي',
  ].filter(Boolean) as string[];
  return options[Math.floor(rng() * options.length)];
}

/** For the admin panel: where a player counts in the 60 / 30 / 10 split. */
export const playerGroup = (f: PlayerFacts): 'saudi' | 'arab' | 'world' =>
  f.nation === 'sa' ? 'saudi' : NATIONS[f.nation]?.arab ? 'arab' : 'world';
