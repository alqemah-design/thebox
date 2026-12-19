// How players really type questions (Gulf dialect, short forms, typos) → the stored question meant.
import { describe, expect, it } from 'vitest';
import { enabledQuestions } from '../src/shared/content';

// The everyday section (the football section has its own phrasing tests).
const QUESTIONS = enabledQuestions('general');
import { matchQuestion } from '../src/shared/matcher';

const CASES: [string, string][] = [
  // The newer questions (and the wordings that moved to them).
  ['يطلع بالليل', 'nocturnal'], ['ليلي؟', 'nocturnal'], ['يحتاج بنزين', 'fuel'], ['يمشي على بنزين', 'fuel'],
  ['للشتاء؟', 'winter'], ['يدفينا', 'winter'], ['نلقاه في المستشفى', 'hospital'], ['في المستشفى؟', 'hospital'],
  ['آلة موسيقية؟', 'instrument'], ['نعزف عليه', 'instrument'], ['بودرة؟', 'powder'], ['مطحون', 'powder'],
  ['من البهارات', 'spice'], ['توابل؟', 'spice'], ['في الحوش', 'garden'], ['بالحديقة', 'garden'],
  ['نحط فيه فلوس', 'money'], ['له علاقة بالفلوس', 'money'],
  ['حمضيات؟', 'citrus'], ['فيه لحم؟', 'meat_dish'], ['فيها دجاج', 'meat_dish'], ['مخبوز؟', 'baked'], ['يدخل الفرن', 'baked'],
  ['مقرمش؟', 'crunchy'], ['يقرمش', 'crunchy'], ['يعيش في قطيع', 'herd'], ['سفاري؟', 'safari'], ['من حيوانات أفريقيا', 'safari'],
  ['فيه ماتور', 'motor'], ['له محرك؟', 'motor'], ['مكياج؟', 'makeup'], ['للبيبي؟', 'baby'], ['للرضع', 'baby'], ['مكسرات؟', 'nuts'],
  ['حلا؟', 'dessert'], ['حول الرقبة', 'wear_neck'], ['فيه سلك؟', 'cable'], ['سام؟', 'poison'], ['فيه سم', 'poison'],
  ['بالسلطة', 'salad'], ['نكويه؟', 'ironed'], ['نسرح فيه الشعر؟', 'hair_care'], ['تسريح الشعر', 'hair_care'], ['يشوف؟', 'eyes'],
  ['هل هو ثديي', 'mammal'], ['يرضع صغاره', 'mammal'], ['هل هو طير', 'bird_kind'], ['من الطيور؟', 'bird_kind'],
  ['حشرة؟', 'insect'], ['زاحف؟', 'reptile'], ['ياكل عشب', 'herbivore'], ['يطلع على شجرة', 'tree_fruit'],
  ['ينقطف من شجرة', 'tree_fruit'], ['وجبة سريعة', 'fast_food'], ['فاست فود؟', 'fast_food'], ['فيه شطة', 'spicy'],
  ['طعمه حار؟', 'spicy'], ['يلبس في الرجل', 'wear_feet'], ['نلبسه في ايدنا', 'wear_hand'], ['في الاصبع', 'wear_hand'],
  ['مجوهرات؟', 'jewelry'], ['يتصل بالنت', 'internet'], ['فيه واي فاي', 'internet'], ['نركب عليه', 'ridden'],
  ['يركبونه؟', 'ridden'], ['نحلبه', 'gives_food'], ['ناخذه للكشتة', 'camping'], ['للبر؟', 'desert'],
  ['ينأكل؟', 'edible'], ['هل ياكلونه', 'edible'], ['ناكله؟', 'edible'], ['يوكل؟', 'edible'], ['ينوكل', 'edible'],
  ['ينشرب', 'drinkable'], ['نشربه؟', 'drinkable'], ['فيه حديد', 'metal'], ['هل هو حديد', 'metal'], ['معدني؟', 'metal'],
  ['من خشب', 'wood'], ['بلاستك؟', 'plastic'], ['يشتغل بالكهربا', 'electric'], ['يحتاج شحن؟', 'battery'],
  ['فيه شاشه', 'screen'], ['له ازرار', 'buttons'], ['ينور؟', 'light_source'], ['يطلع ضوء', 'light_source'],
  ['له كفرات', 'wheels'], ['له عجلات', 'wheels'], ['نركبه؟', 'ridden'], ['سيارة؟', 'vehicle'], ['مواصلات', 'vehicle'],
  ['اكبر من الكرسي', 'big'], ['كبير؟', 'big'], ['صغير؟', 'small'], ['ينحط بالجيب', 'pocket'], ['ينشال باليد', 'handheld'],
  ['تقدر تشيله بيدك', 'handheld'], ['خفيف؟', 'light'], ['ثقيل', 'heavy'], ['طويل؟', 'long'], ['مدور', 'round'],
  ['دائري', 'round'], ['غالي؟', 'expensive'], ['سعره غالي', 'expensive'], ['ينفتح', 'opens'], ['نحط فيه اغراض', 'container'],
  ['بالمطبخ؟', 'kitchen'], ['موجود بالحمام', 'bathroom'], ['بغرفة النوم', 'bedroom'], ['داخل البيت', 'home'],
  ['بكل بيت', 'every_home'], ['برا البيت', 'outdoor'], ['نستخدمه بالمدرسة', 'school'], ['حق المدرسة', 'school'],
  ['ننظف فيه', 'cleaning'], ['للتنظيف؟', 'cleaning'], ['نلبسه', 'wearable'], ['ينلبس', 'wearable'], ['على الراس', 'wear_head'],
  ['نلعب فيه', 'play'], ['رياضي؟', 'sport'], ['للاطفال', 'kids'], ['حق الاطفال', 'kids'], ['يطلع صوت', 'sound'],
  ['يسوي صوت', 'sound'], ['يسوي ازعاج', 'loud'], ['حاد؟', 'sharp'], ['يجرح؟', 'sharp'], ['ناعم', 'soft'], ['طري', 'soft'],
  ['ينكسر', 'breakable'], ['يتكسر بسرعه', 'breakable'], ['ناخذه بالسفر', 'travel'], ['دوا؟', 'health'], ['علاج؟', 'health'],
  ['له علاقه بالمستشفى', 'hospital'], ['نهديه', 'gift'], ['هديه؟', 'gift'], ['حي؟', 'living'], ['يتنفس', 'living'],
  ['يكبر وينمو', 'living'], ['حيوان', 'animal'], ['له عيون', 'eyes'], ['حيوان اليف', 'pet'], ['نربيه بالبيت', 'pet'],
  ['يطير', 'flies'], ['يعيش بالبحر', 'sea'], ['يعيش بالموية', 'sea'], ['يسبح', 'swims'], ['نبات', 'plant'], ['يتزرع', 'grown'],
  ['فاكهة؟', 'fruit'], ['خضار', 'vegetable'], ['حلو', 'sweet'], ['سكري؟', 'sweet'], ['له ريحة', 'smell'], ['حار؟', 'hot'],
  ['يدفي', 'hot'], ['ينطبخ', 'cooked'], ['نطبخه؟', 'cooked'], ['بالثلاجه', 'fridge'], ['نحطه بالثلاجة', 'fridge'], ['يبرد', 'cold'],
  ['سائل', 'liquid'], ['موية؟', 'liquid'], ['يذوب', 'melts'], ['شفاف', 'transparent'], ['له رجول', 'legs'], ['يبيض', 'eggs'],
  ['فيه ريش', 'fur'], ['له شعر', 'fur'], ['خطير؟', 'dangerous'], ['يعض', 'dangerous'], ['يأذي؟', 'dangerous'],
  ['من قماش', 'fabric'], ['ورق؟', 'paper'], ['فيه قزاز', 'glass'], ['زجاج؟', 'glass'], ['خاص فيني', 'personal'],
  ['شخصي؟', 'personal'], ['له اكثر من لون', 'many_colors'], ['ملون', 'many_colors'], ['فيه قطع كثير', 'multi_part'],
  ['بالصحرا', 'desert'], ['بالمزرعه', 'farm'], ['نستخدمه كل يوم', 'daily'], ['نشوفه كل يوم', 'daily'],
  ['انسان صنعه', 'man_made'], ['مصنوع', 'man_made'], ['طبيعي؟', 'man_made'],
  // Added after families' feedback: texture, colours, taste, shops, who uses it, and more.
  ['هل هو ناعم', 'soft'], ['هل هو خشن', 'rough'], ['ملمسه خشن', 'rough'], ['هل هو قاسي', 'firm'], ['صلب؟', 'firm'],
  ['هل هو اخضر', 'green'], ['احمر', 'red'], ['ازرق', 'blue'], ['بني', 'brown'], ['اسود', 'black'], ['ابيض', 'white'],
  ['ملون', 'many_colors'], ['وردي', 'pink'], ['زهري', 'pink'], ['برتقالي', 'orange'], ['اصفر', 'yellow'], ['بنفسجي', 'purple'],
  ['ذهبي', 'gold'], ['فضي', 'silver'], ['رمادي', 'silver'], ['لونه احمر', 'red'], ['هل لونه ابيض', 'white'],
  ['بداخله بذور', 'seeds'], ['فيه بذور', 'seeds'], ['يتم طبخه', 'cooked'], ['هل له طعم', 'taste'], ['هل هو مالح', 'salty'],
  ['هل هو حالي', 'sweet'], ['هل هو حامض', 'sour'], ['هل يوجد بالسوبر ماركت', 'supermarket'], ['من البقالة', 'supermarket'],
  ['هل هو في الصيدلية', 'pharmacy'], ['هل هو في المول', 'mall'], ['هل يلمع', 'shiny'], ['يستخدمه الرجال', 'men'],
  ['يستخدمه النساء', 'women'], ['حريمي', 'women'], ['يستخدمه الاطفال', 'kids_use'], ['يتغير لونه', 'changes_color'],
  ['يوضع بالجيب', 'pocket'], ['يتحرك', 'moves'], ['هل بارد', 'cold'], ['نقشره', 'peeled'], ['له جناح', 'wings'],
  ['له ذيل', 'tail'], ['اثاث', 'furniture'], ['شكله مربع', 'square'], ['مستطيل', 'square'],
  // Second batch: 66 more questions.
  ['فيه مطاط', 'rubber'], ['من جلد', 'leather'], ['فخار', 'ceramic'], ['فيه بطارية', 'battery'], ['مسطح', 'flat'],
  ['مجوف', 'hollow'], ['اسطواني', 'cylinder'], ['رفيع', 'thin'], ['ينطوي', 'foldable'], ['اكبر من الانسان', 'bigger_than_person'],
  ['اكبر من السيارة', 'bigger_than_car'], ['اصغر من الريال', 'tiny'], ['ناكل فيه', 'utensil'], ['نستخدمه في الطبخ', 'for_cooking'],
  ['نكتب فيه', 'writing'], ['نقطع فيه', 'cuts'], ['ننام عليه', 'sleep'], ['نقعد عليه', 'sit'], ['نتواصل فيه', 'communication'],
  ['للزينة', 'decoration'], ['نقيس فيه', 'measure'], ['من العدة', 'repair'], ['اغاني', 'music'], ['يصور', 'photo'],
  ['نرميه', 'disposable'], ['نغسله', 'washable'], ['يهتز', 'vibrates'], ['يطفو', 'floats'], ['يولع', 'flammable'],
  ['صوته عالي', 'loud'], ['يحتاج ماء', 'needs_water'], ['له اربع ارجل', 'four_legs'], ['يمشي على رجلين', 'two_legs'],
  ['له قرون', 'horns'], ['له صدفة', 'shell'], ['حراشف', 'scales'], ['ينط', 'jumps'], ['يتسلق', 'climbs'],
  ['ياكل لحم', 'carnivore'], ['حيوان بري', 'wild'], ['سريع', 'fast'], ['ناكله على الفطور', 'breakfast'], ['ياكلونه ني', 'raw'],
  ['مقلي', 'fried'], ['يجي في علبة', 'packaged'], ['له علاقة برمضان', 'ramadan_eid'], ['مصنوع من الحليب', 'dairy'],
  ['فيه طحين', 'flour'], ['نلقاه في السيارة', 'in_car'], ['نستخدمه في الدوام', 'office'], ['في المسجد', 'mosque'],
  ['ناخذه للشاطئ', 'beach'], ['في الاعراس', 'party'], ['نشوفه في السماء', 'sky'], ['تحت الارض', 'underground'],
  ['فيه ارقام', 'numbers'], ['جزء من شي', 'part_of'], ['يجي زوجين', 'pair'], ['ريحته حلوة', 'fragrant'], ['تراثي', 'traditional'],
  ['له مقبض', 'handle'], ['له غطاء', 'lid'], ['فيه خروم', 'holes'], ['يلصق', 'sticky'], ['يسيح', 'melts'],
];

describe('questions typed the way players type them', () => {
  it.each(CASES)('«%s» → %s', (typed, attr) => {
    const r = matchQuestion(typed, QUESTIONS);
    expect(r.understood).toBe(true);
    expect(r.candidates[0].value.attr).toBe(attr);
  });
});
