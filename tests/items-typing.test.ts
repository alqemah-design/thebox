// Players type the hidden item in their own words: the new items must come first.
import { describe, expect, it } from 'vitest';
import { enabledItems } from '../src/shared/content';

const ITEMS = enabledItems('general');
import { ITEM_EXACT_SCORE, matchItems } from '../src/shared/matcher';

const CASES: [string, string][] = [
  // The newer things.
  ['عود', 'oud'], ['طبل', 'drum'], ['دف', 'drum'], ['قيتار', 'guitar'], ['بيانو', 'piano'], ['كمنجة', 'violin'], ['سكر', 'sugar'],
  ['دقيق', 'flour'], ['زعفران', 'saffron'], ['كمون', 'cumin'], ['فلفل اسود', 'black_pepper'], ['دارسين', 'cinnamon'],
  ['قنفذ', 'hedgehog'], ['زيبرا', 'zebra'], ['خرتيت', 'rhino'], ['سنجاب', 'squirrel'], ['جراد', 'locust'], ['ذبابه', 'fly'],
  ['سماعة الدكتور', 'stethoscope'], ['ترمومتر', 'thermometer'], ['كرسي متحرك', 'wheelchair'], ['ابرة طبيه', 'syringe'],
  ['عملة ورقية', 'banknote'], ['حصاله', 'piggy_bank'], ['مدفأة', 'heater'], ['درون', 'drone'], ['نظارة في ار', 'vr_headset'],
  ['لي ماء', 'hose'], ['حوض زرع', 'plant_pot'], ['نجيل', 'grass'], ['تراكتور', 'tractor'], ['دراجة رباعية', 'quad_bike'],
  ['غواصه', 'submarine'], ['مبشره', 'grater'], ['قنينة ماء', 'water_bottle'], ['جرس', 'bell'], ['تلسكوب', 'telescope'],
  ['دربيل', 'binoculars'], ['بوصله', 'nav_compass'], ['مطبق', 'mutabbaq'], ['سليق', 'saleeg'], ['كليجا', 'kleija'],
  ['بليله', 'baleela'], ['شبس', 'chips'], ['طبلة', 'padlock'], ['دباب', 'motorcycle'],
  ['دب', 'bear'], ['بطريق', 'penguin'], ['اخطبوط', 'octopus'], ['حلزون', 'snail'], ['كنغر', 'kangaroo'], ['وطواط', 'bat'],
  ['نعامه', 'ostrich'], ['رمان', 'pomegranate'], ['تين', 'fig'], ['مشمش', 'apricot'], ['باميه', 'okra'], ['كرنب', 'cabbage'],
  ['مندي', 'mandi'], ['جريش', 'jareesh'], ['معصوب', 'masoub'], ['كنافه', 'kunafa'], ['فول', 'foul'], ['حساء', 'soup'],
  ['دونات', 'donut'], ['معكرونة', 'pasta'], ['مصفاية', 'strainer'], ['قدر ضغط', 'pressure_cooker'], ['ساعة ذكية', 'smartwatch'],
  ['باور بانك', 'power_bank'], ['ماوس', 'computer_mouse'], ['كيبورد', 'keyboard'], ['مايك', 'microphone'], ['ساعة حائط', 'wall_clock'],
  ['اباجورة', 'desk_lamp'], ['ليفه', 'loofah'], ['ديودرنت', 'deodorant'], ['معطر جو', 'air_freshener'], ['جينز', 'trousers'],
  ['فستان', 'dress'], ['طاقيه', 'taqiyah'], ['جاكيت', 'jacket'], ['اسوارة', 'bracelet'], ['سبوره', 'whiteboard'], ['برجل', 'compass_tool'],
  ['ورقه', 'paper_sheet'], ['سكوتر', 'scooter'], ['يويو', 'yoyo'], ['صفارة', 'whistle'], ['كأس بطولة', 'trophy'], ['صاروخ', 'rocket'],
  ['عربة اطفال', 'stroller'], ['متر قياس', 'tape_measure'], ['دريل', 'drill'], ['ميزان', 'scale'], ['علم', 'flag'], ['كرتون', 'box'],
  ['ساعة رملية', 'hourglass'], ['خريطة', 'map'], ['نجمه', 'star'], ['غيمة', 'cloud'], ['نار', 'fire'], ['قبعه', 'cap'],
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
