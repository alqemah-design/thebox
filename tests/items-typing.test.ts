// Players type the hidden item in their own words: the new items must come first.
import { describe, expect, it } from 'vitest';
import { enabledItems } from '../src/shared/content';

const ITEMS = enabledItems('general');
import { ITEM_EXACT_SCORE, matchItems } from '../src/shared/matcher';

const CASES: [string, string][] = [
  ['ماعز', 'goat'], ['تيس', 'goat'], ['غزال', 'gazelle'], ['ظبي', 'gazelle'], ['نمر', 'tiger'], ['ذيب', 'wolf'], ['ثعلب', 'fox'],
  ['فار', 'mouse'], ['ضفدع', 'frog'], ['تمساح', 'crocodile'], ['سمك القرش', 'shark'], ['دلفين', 'dolphin'], ['ببغاء', 'parrot'],
  ['حمامه', 'pigeon'], ['بومة', 'owl'], ['عقرب', 'scorpion'], ['حمار', 'donkey'], ['ضب', 'dhub'], ['عباد الشمس', 'sunflower'],
  ['حجر', 'stone'], ['رمل', 'sand'], ['شمس', 'sun'], ['قمر', 'moon'], ['هلال', 'moon'], ['خوخ', 'peach'], ['كيوي', 'kiwi'],
  ['جوز هند', 'coconut'], ['اجاص', 'pear'], ['كرز', 'cherry'], ['توت', 'berries'], ['شمام', 'melon'], ['ثوم', 'garlic'],
  ['شطة', 'chili'], ['فلفل رومي', 'bell_pepper'], ['بروكلي', 'broccoli'], ['يقطين', 'pumpkin'], ['كبسة', 'kabsa'],
  ['سمبوسة', 'samosa'], ['لقيمات', 'luqaimat'], ['شاورما', 'shawarma'], ['طعمية', 'falafel'], ['زبادي', 'yogurt'],
  ['زبدة', 'butter'], ['زيت', 'oil'], ['فشار', 'popcorn'], ['بسكوت', 'biscuit'], ['فرايز', 'fries'], ['اندومي', 'indomie'],
  ['مصاص', 'lollipop'], ['ترمس', 'thermos'], ['صينية', 'tray'], ['لوح تقطيع', 'cutting_board'], ['توستر', 'toaster'],
  ['ابريق شاي', 'teapot'], ['سلندر', 'gas_cylinder'], ['فنجان', 'finjan'], ['ايباد', 'tablet'], ['طابعة', 'printer'],
  ['سشوار', 'hair_dryer'], ['راوتر', 'router'], ['سخان', 'water_heater'], ['بطانية', 'blanket'], ['لحاف', 'blanket'],
  ['فازة', 'vase'], ['زبالة', 'trash_can'], ['رف', 'shelf'], ['شماعة', 'hanger'], ['كلينكس', 'tissue'], ['موس حلاقة', 'razor'],
  ['لوشن', 'cream'], ['روج', 'lipstick'], ['مناكير', 'nail_polish'], ['سواك', 'miswak'], ['دشداشة', 'thobe'], ['بشت', 'bisht'],
  ['عقال', 'igal'], ['شبشب', 'sandals'], ['نعال', 'sandals'], ['حزام', 'belt'], ['جوانتي', 'gloves'], ['طرحة', 'shayla'],
  ['سلسال', 'necklace'], ['حلق', 'earrings'], ['دباسة', 'stapler'], ['صمغ', 'glue'], ['الوان شمع', 'crayons'],
  ['الكرة الارضية', 'globe'], ['مبراة', 'sharpener'], ['زهر', 'dice'], ['بزل', 'puzzle'], ['شطرنج', 'chess'], ['مرجيحة', 'swing'],
  ['تيلة', 'marbles'], ['تريلة', 'truck'], ['طراد', 'boat'], ['هليكوبتر', 'helicopter'], ['اسعاف', 'ambulance'],
  ['مسمار', 'nail'], ['منشار', 'saw'], ['مسحاة', 'shovel'], ['سطل', 'bucket'], ['قفل', 'padlock'], ['فكة', 'coin'],
  ['دخون', 'bakhoor'], ['خيمة', 'tent'],
  // older items keep their names
  ['كوب', 'cup'], ['غلاية', 'kettle'], ['عباءة', 'abaya'], ['حذاء', 'shoe'], ['سفينة', 'ship'], ['مبخرة', 'mabkhara'],
];

describe('typing the new hidden items', () => {
  it.each(CASES)('«%s» → %s', (typed, id) => {
    const [best] = matchItems(typed, ITEMS);
    expect(best.value.id).toBe(id);
    expect(best.score).toBeGreaterThanOrEqual(ITEM_EXACT_SCORE);
  });
});
