// How players really type questions (Gulf dialect, short forms, typos) → the stored question meant.
import { describe, expect, it } from 'vitest';
import { QUESTIONS } from '../src/shared/content';
import { matchQuestion } from '../src/shared/matcher';

const CASES: [string, string][] = [
  ['ينأكل؟', 'edible'], ['هل ياكلونه', 'edible'], ['ناكله؟', 'edible'], ['يوكل؟', 'edible'], ['ينوكل', 'edible'],
  ['ينشرب', 'drinkable'], ['نشربه؟', 'drinkable'], ['فيه حديد', 'metal'], ['هل هو حديد', 'metal'], ['معدني؟', 'metal'],
  ['من خشب', 'wood'], ['بلاستك؟', 'plastic'], ['يشتغل بالكهربا', 'electric'], ['يحتاج شحن؟', 'electric'],
  ['فيه شاشه', 'screen'], ['له ازرار', 'buttons'], ['ينور؟', 'light_source'], ['يطلع ضوء', 'light_source'],
  ['له كفرات', 'wheels'], ['له عجلات', 'wheels'], ['نركبه؟', 'vehicle'], ['سيارة؟', 'vehicle'], ['مواصلات', 'vehicle'],
  ['اكبر من الكرسي', 'big'], ['كبير؟', 'big'], ['صغير؟', 'small'], ['ينحط بالجيب', 'small'], ['ينشال باليد', 'handheld'],
  ['تقدر تشيله بيدك', 'handheld'], ['خفيف؟', 'light'], ['ثقيل', 'heavy'], ['طويل؟', 'long'], ['مدور', 'round'],
  ['دائري', 'round'], ['غالي؟', 'expensive'], ['سعره غالي', 'expensive'], ['ينفتح', 'opens'], ['نحط فيه اغراض', 'container'],
  ['بالمطبخ؟', 'kitchen'], ['موجود بالحمام', 'bathroom'], ['بغرفة النوم', 'bedroom'], ['داخل البيت', 'home'],
  ['بكل بيت', 'every_home'], ['برا البيت', 'outdoor'], ['نستخدمه بالمدرسة', 'school'], ['حق المدرسة', 'school'],
  ['ننظف فيه', 'cleaning'], ['للتنظيف؟', 'cleaning'], ['نلبسه', 'wearable'], ['ينلبس', 'wearable'], ['على الراس', 'wearable'],
  ['نلعب فيه', 'play'], ['رياضي؟', 'sport'], ['للاطفال', 'kids'], ['حق الاطفال', 'kids'], ['يطلع صوت', 'sound'],
  ['يسوي صوت', 'sound'], ['يسوي ازعاج', 'sound'], ['حاد؟', 'sharp'], ['يجرح؟', 'sharp'], ['ناعم', 'soft'], ['طري', 'soft'],
  ['ينكسر', 'breakable'], ['يتكسر بسرعه', 'breakable'], ['ناخذه بالسفر', 'travel'], ['دوا؟', 'health'], ['علاج؟', 'health'],
  ['له علاقه بالمستشفى', 'health'], ['نهديه', 'gift'], ['هديه؟', 'gift'], ['حي؟', 'living'], ['يتنفس', 'living'],
  ['يكبر وينمو', 'living'], ['حيوان', 'animal'], ['له عيون', 'animal'], ['حيوان اليف', 'pet'], ['نربيه بالبيت', 'pet'],
  ['يطير', 'flies'], ['يعيش بالبحر', 'sea'], ['يعيش بالموية', 'sea'], ['يسبح', 'sea'], ['نبات', 'plant'], ['يتزرع', 'grown'],
  ['فاكهة؟', 'fruit'], ['خضار', 'vegetable'], ['حلو', 'sweet'], ['سكري؟', 'sweet'], ['له ريحة', 'smell'], ['حار؟', 'hot'],
  ['يدفي', 'hot'], ['ينطبخ', 'cooked'], ['نطبخه؟', 'cooked'], ['بالثلاجه', 'fridge'], ['نحطه بالثلاجة', 'fridge'], ['يبرد', 'fridge'],
  ['سائل', 'liquid'], ['موية؟', 'liquid'], ['يذوب', 'liquid'], ['شفاف', 'transparent'], ['له رجول', 'legs'], ['يبيض', 'eggs'],
  ['فيه ريش', 'fur'], ['له شعر', 'fur'], ['خطير؟', 'dangerous'], ['يعض', 'dangerous'], ['يأذي؟', 'dangerous'],
  ['من قماش', 'fabric'], ['ورق؟', 'paper'], ['فيه قزاز', 'glass'], ['زجاج؟', 'glass'], ['خاص فيني', 'personal'],
  ['شخصي؟', 'personal'], ['له اكثر من لون', 'many_colors'], ['ملون', 'many_colors'], ['فيه قطع كثير', 'multi_part'],
  ['بالصحرا', 'desert'], ['بالمزرعه', 'farm'], ['نستخدمه كل يوم', 'daily'], ['نشوفه كل يوم', 'daily'],
  ['انسان صنعه', 'man_made'], ['مصنوع', 'man_made'], ['طبيعي؟', 'man_made'],
];

describe('questions typed the way players type them', () => {
  it.each(CASES)('«%s» → %s', (typed, attr) => {
    const r = matchQuestion(typed, QUESTIONS);
    expect(r.understood).toBe(true);
    expect(r.candidates[0].value.attr).toBe(attr);
  });
});
