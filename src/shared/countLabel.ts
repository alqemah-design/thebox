// Counted nouns, written the Arabic way with Latin digits:
// «لاعب واحد، لاعبان، 3 لاعبين، 11 لاعباً، 100 لاعب».

/** The four forms a counted noun takes, and whether «واحد» is feminine. */
export interface NounForms {
  /** Singular, after 1 and after round hundreds: «لاعب». */
  one: string;
  /** Dual, on its own: «لاعبان». */
  two: string;
  /** Plural, after 3–10: «لاعبين». */
  few: string;
  /** Accusative singular, after 11–99: «لاعباً». */
  many: string;
  feminine?: boolean;
}

const fem = (one: string, two: string, few: string): NounForms => ({ one, two, few, many: one, feminine: true });

/** Every noun the game counts. Add a row here rather than writing a count by hand. */
export const NOUNS = {
  'لاعب': { one: 'لاعب', two: 'لاعبان', few: 'لاعبين', many: 'لاعباً' },
  'شخص': { one: 'شخص', two: 'شخصان', few: 'أشخاص', many: 'شخصاً' },
  'دور': { one: 'دور', two: 'دوران', few: 'أدوار', many: 'دوراً' },
  'صندوق': { one: 'صندوق', two: 'صندوقان', few: 'صناديق', many: 'صندوقاً' },
  'شيء': { one: 'شيء', two: 'شيئان', few: 'أشياء', many: 'شيئاً' },
  'سؤال': { one: 'سؤال', two: 'سؤالان', few: 'أسئلة', many: 'سؤالاً' },
  'قسم': { one: 'قسم', two: 'قسمان', few: 'أقسام', many: 'قسماً' },
  'حرف': { one: 'حرف', two: 'حرفان', few: 'أحرف', many: 'حرفاً' },
  'رقم': { one: 'رقم', two: 'رقمان', few: 'أرقام', many: 'رقماً' },
  'يوم': { one: 'يوم', two: 'يومان', few: 'أيام', many: 'يوماً' },
  'كرت': { one: 'كرت', two: 'كرتان', few: 'كروت', many: 'كرتاً' },
  'اقتراح': { one: 'اقتراح', two: 'اقتراحان', few: 'اقتراحات', many: 'اقتراحاً' },
  'عنصر': { one: 'عنصر', two: 'عنصران', few: 'عناصر', many: 'عنصراً' },
  'فنان': { one: 'فنان', two: 'فنانان', few: 'فنانين', many: 'فناناً' },
  'صنف': { one: 'صنف', two: 'صنفان', few: 'أصناف', many: 'صنفاً' },
  'براند': { one: 'براند', two: 'براندان', few: 'براندات', many: 'براندا' },
  'موديل': { one: 'موديل', two: 'موديلان', few: 'موديلات', many: 'موديلاً' },
  'اشتراك': { one: 'اشتراك', two: 'اشتراكان', few: 'اشتراكات', many: 'اشتراكاً' },
  'روبوت': { one: 'روبوت', two: 'روبوتان', few: 'روبوتات', many: 'روبوتاً' },
  'جولة': fem('جولة', 'جولتان', 'جولات'),
  'غرفة': fem('غرفة', 'غرفتان', 'غرف'),
  'نقطة': fem('نقطة', 'نقطتان', 'نقاط'),
  'شاشة': fem('شاشة', 'شاشتان', 'شاشات'),
  'مرة': fem('مرة', 'مرتان', 'مرات'),
  'فئة': fem('فئة', 'فئتان', 'فئات'),
  'ثانية': fem('ثانية', 'ثانيتان', 'ثوانٍ'),
  'دقيقة': fem('دقيقة', 'دقيقتان', 'دقائق'),
  'ساعة': fem('ساعة', 'ساعتان', 'ساعات'),
  'عاصمة': fem('عاصمة', 'عاصمتان', 'عواصم'),
  'سيارة': fem('سيارة', 'سيارتان', 'سيارات'),
  'ماركة': fem('ماركة', 'ماركتان', 'ماركات'),
  'لعبة': fem('لعبة', 'لعبتان', 'ألعاب'),
  'مشاركة': fem('مشاركة', 'مشاركتان', 'مشاركات'),
} satisfies Record<string, NounForms>;

export type Noun = keyof typeof NOUNS;

/** The noun's form for `n`, without the number: «لاعبين» for 3. */
export function nounFor(n: number, noun: Noun | NounForms): string {
  const f: NounForms = typeof noun === 'string' ? NOUNS[noun] : noun;
  const k = Math.abs(Math.trunc(n));
  if (k === 2) return f.two;
  const tail = k >= 100 ? k % 100 : k;
  if (tail >= 3 && tail <= 10) return f.few;
  if (tail >= 11) return f.many;
  return f.one; // 0, 1, 2 after hundreds, and round hundreds
}

/**
 * «لاعب واحد»، «لاعبان»، «3 لاعبين»، «11 لاعباً»، «100 لاعب».
 * `oblique` is for a count after a preposition or as an object («بانتظار لاعبَين»، «تحتاج لاعبَين»).
 */
export function countLabel(n: number, noun: Noun | NounForms, opts: { oblique?: boolean } = {}): string {
  const f: NounForms = typeof noun === 'string' ? NOUNS[noun] : noun;
  if (n === 1) return `${f.one} ${f.feminine ? 'واحدة' : 'واحد'}`;
  if (n === 2) return opts.oblique ? f.two.replace(/ان$/, 'َين') : f.two;
  return `${n} ${nounFor(n, f)}`;
}

/**
 * For headlines: «أكثر من 1300 شيء»، «أكثر من 900 سؤال» (rounded down; the noun agrees with the round
 * number shown, not the exact one), or the exact count when it is already round.
 */
export function roundCountLabel(n: number, noun: Noun | NounForms): string {
  const step = n >= 500 ? 100 : n >= 100 ? 10 : 1;
  const round = Math.floor(n / step) * step;
  return round === n ? countLabel(n, noun) : `أكثر من ${countLabel(round, noun)}`;
}
