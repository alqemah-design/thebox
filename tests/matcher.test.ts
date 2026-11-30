import { describe, expect, it } from 'vitest';
import { normalizeArabic, tokenize } from '../src/shared/arabicNormalize';
import { enabledItems, enabledQuestions } from '../src/shared/content';

// The everyday section (the football section has its own tests).
const ITEMS = enabledItems('general');
const QUESTIONS = enabledQuestions('general');
import { matchItems, matchQuestion } from '../src/shared/matcher';

describe('normalizeArabic', () => {
  it('unifies letter forms and removes diacritics', () => {
    expect(normalizeArabic('أَحْمَد')).toBe('احمد');
    expect(normalizeArabic('ملعقة')).toBe(normalizeArabic('ملعقه'));
    expect(normalizeArabic('هل هو معدن؟')).toBe('هل هو معدن');
  });
  it('drops filler words and the definite article', () => {
    expect(tokenize('هل هو مصنوع من المعدن؟')).toEqual(['معدن']);
    expect(tokenize('هل يعمل بالكهرباء')).toEqual(['يعمل', 'كهرباء']);
  });
});

// Typed phrasings → expected item id. Covers typos, dialect and spelling variants.
const ITEM_CASES: [string, string][] = [
  ['ملعقه', 'spoon'], ['معلقة', 'spoon'], ['خاشوقة', 'spoon'], ['سياره', 'car'], ['السيارة', 'car'],
  ['قطه', 'cat'], ['بسه', 'cat'], ['جوال', 'phone'], ['موبايل', 'phone'], ['تلفزيون', 'tv'],
  ['تلفاز', 'tv'], ['كوره', 'ball'], ['تفاحه', 'apple'], ['موز', 'banana'], ['التمر', 'dates'],
  ['مخده', 'pillow'], ['نظارات', 'glasses'], ['مفتاح', 'key'], ['دراجه', 'bike'], ['حصان', 'horse'],
  ['سمكه', 'fish'], ['عصفور', 'bird'], ['نخله', 'palm'], ['ورده', 'rose'], ['الخبز', 'bread'],
  ['حليب', 'milk'], ['سكينه', 'knife'], ['كاسه', 'cup'], ['ثلاجه', 'fridge_item'], ['كرسي', 'chair'],
  ['سرير', 'bed'], ['ساعه', 'clock'], ['قلم', 'pen'], ['كتاب', 'book'], ['جمل', 'camel'], ['كلب', 'dog'],
  ['سيارت', 'car'], ['تلفزيوون', 'tv'], ['ايفون', 'phone'],
  ['بطيخه', 'watermelon'], ['طماطه', 'tomato'], ['شاهي', 'tea'], ['دله', 'dallah'], ['بلستيشن', 'console'],
  ['شماغ', 'shemagh'], ['عبايه', 'abaya'], ['شنطه', 'bag'], ['شنطة مدرسة', 'backpack'], ['دراجه ناريه', 'motorcycle'],
  ['طياره', 'plane'], ['باص', 'bus'], ['مسبحه', 'misbaha'], ['مبخره', 'mabkhara'], ['زرافه', 'giraffe'],
  ['ثعبان', 'snake'], ['فراشه', 'butterfly'], ['ليمونه', 'lemon'], ['شوكولاته', 'chocolate'], ['ايسكريم', 'icecream'],
  ['ممحاه', 'eraser'],
  // Hard items
  ['بذور البطيخ', 'watermelon_seeds'], ['غطاء علبه ماء', 'bottle_cap'], ['ضماد جروح', 'bandage'], ['بنادول', 'panadol'],
  ['كره تنس', 'tennis_ball'], ['سداده انف', 'nose_plug'], ['خلخال', 'anklet'], ['ورق تغليف هدايا', 'gift_wrap'],
  ['سلك شاحن', 'charger_cable'], ['قشر موز', 'banana_peel'], ['مقص اظافر', 'nail_clipper'], ['ازرار قميص', 'shirt_buttons'],
  ['سحاب بنطلون', 'zipper'], ['كاويه بخاريه', 'steam_iron'], ['لزقة جروح', 'bandage'], ['سوسته', 'zipper'], ['مكنسه كهربائيه', 'vacuum'], ['مكنسه', 'broom'], ['مخده', 'pillow'], ['دولاب', 'wardrobe'],
];

// Typed questions → expected attribute.
const QUESTION_CASES: [string, string][] = [
  ['هل هو معدن؟', 'metal'], ['هل فيه حديد', 'metal'], ['معدني؟', 'metal'], ['هل هو مصنوع من حديد', 'metal'],
  ['هل يؤكل', 'edible'], ['ينأكل؟', 'edible'], ['هل هو اكل', 'edible'], ['هل نقدر ناكله', 'edible'],
  ['هل هو حيوان', 'animal'], ['حيوان؟', 'animal'], ['هل هو كائن حي', 'living'], ['هل يتنفس؟', 'living'],
  ['هل هو نبات', 'plant'], ['هل يشتغل بالكهرباء', 'electric'], ['كهربائي؟', 'electric'], ['هل يعمل بالكهربا', 'electric'],
  ['هل له شاشه', 'screen'], ['فيه عجلات؟', 'wheels'], ['له كفرات', 'wheels'], ['هل هو كبير', 'big'],
  ['هل حجمه كبير؟', 'big'], ['هل هو صغير', 'small'], ['يدخل في الجيب؟', 'small'], ['هل يوجد في المطبخ', 'kitchen'],
  ['هل هو من اغراض المطبخ', 'kitchen'], ['هل هو في البيت', 'home'], ['هل يوجد برا البيت', 'outdoor'],
  ['هل هو في الشارع', 'outdoor'], ['هل يطلع صوت', 'sound'], ['هل له صوت؟', 'sound'], ['هل هو حاد', 'sharp'],
  ['هل يجرح؟', 'sharp'], ['هل هو ناعم', 'soft'], ['هل هو طري', 'soft'], ['هل نلبسه', 'wearable'],
  ['هل هو من الملابس', 'wearable'], ['هل نلعب فيه', 'play'], ['هل هو لعبة', 'play'], ['هل يعيش في البحر', 'sea'],
  ['هل يسبح؟', 'sea'], ['هل يطير', 'flies'], ['هل له اجنحه', 'flies'], ['هل له رجول', 'legs'], ['هل يمشي', 'legs'],
  ['هل طعمه حلو', 'sweet'], ['هل هو حالي', 'sweet'], ['هل هو دائري', 'round'], ['هل شكله مدور', 'round'],
  ['هل ينكسر', 'breakable'], ['هل نحطه في الثلاجه', 'fridge'], ['هل هو بلاستيك', 'plastic'], ['خشب؟', 'wood'],
  ['هل فيه زجاج', 'glass'], ['هل هو من القماش', 'fabric'], ['هل هو ورق', 'paper'], ['هل يشرب', 'drinkable'],
  ['هل هو مشروب', 'drinkable'],
  // Examples from the game design
  ['يحمل باليد', 'handheld'], ['خفيف', 'light'], ['استخدام شخصي', 'personal'], ['في المنزل فقط', 'home_only'],
  ['موجود في كل منزل', 'every_home'], ['له عده الوان مختلفه', 'many_colors'], ['غالي الثمن', 'expensive'],
  ['يحتوي اكثر من قطعه', 'multi_part'], ['يؤكل', 'edible'], ['في المطبخ', 'kitchen'], ['نراه يوميا', 'daily'],
  ['يزرع', 'grown'],
  // Newer properties, typed casually
  ['هل هو فاكهه', 'fruit'], ['هل هو من الخضار', 'vegetable'], ['هل هو حيوان اليف', 'pet'], ['هل يبيض', 'eggs'],
  ['هل نركبه', 'vehicle'], ['هل يطبخ', 'cooked'], ['هل له ريحه', 'smell'], ['هل هو حار', 'hot'],
  ['هل يضوي', 'light_source'], ['فيه ازرار؟', 'buttons'], ['هل هو ثقيل', 'heavy'], ['هل هو طويل', 'long'],
  ['هل يفتح ويسكر', 'opens'], ['هل نحط فيه اغراض', 'container'], ['هل يوجد في الحمام', 'bathroom'],
  ['هل هو في غرفة النوم', 'bedroom'], ['هل نستخدمه في المدرسه', 'school'], ['هل ينظف', 'cleaning'],
  ['هل هو للاطفال', 'kids'], ['هل نأخذه في السفر', 'travel'], ['هل ينفع هديه', 'gift'], ['هل هو شفاف', 'transparent'],
  ['هل صنعه الانسان', 'man_made'], ['هل هو خطير', 'dangerous'], ['هل له ريش', 'fur'], ['هل له علاقه بالرياضه', 'sport'],
  ['هل نلقاه في البر', 'desert'], ['هل هو في المزرعة', 'farm'], ['هل هو سائل', 'liquid'],
];

describe('item recognition accuracy', () => {
  it('matches at least 90% of typed items as the top result', () => {
    const misses = ITEM_CASES.filter(([input, id]) => matchItems(input, ITEMS)[0]?.value.id !== id);
    const accuracy = 1 - misses.length / ITEM_CASES.length;
    if (misses.length) console.log('item misses:', misses.map(([i, id]) => `${i}→${matchItems(i, ITEMS)[0]?.value.id} (want ${id})`));
    expect(accuracy).toBeGreaterThanOrEqual(0.9);
  });
  it('suggests close options for unknown words', () => {
    expect(matchItems('مغرفة', ITEMS)).toHaveLength(5);
  });
});

describe('question recognition accuracy', () => {
  it('understands at least 90% of typed questions', () => {
    const misses = QUESTION_CASES.filter(([input, attr]) => {
      const m = matchQuestion(input, QUESTIONS);
      return !m.understood || m.candidates[0].value.attr !== attr;
    });
    if (misses.length) {
      console.log('question misses:', misses.map(([i, a]) => {
        const m = matchQuestion(i, QUESTIONS);
        return `${i}→${m.candidates[0]?.value.attr}:${m.candidates[0]?.score.toFixed(2)} (want ${a})`;
      }));
    }
    expect(1 - misses.length / QUESTION_CASES.length).toBeGreaterThanOrEqual(0.9);
  });
  it('rejects nonsense', () => {
    expect(matchQuestion('كيف حالك يا صديقي', QUESTIONS).understood).toBe(false);
  });
  it('does not offer questions already asked', () => {
    const m = matchQuestion('هل هو معدن', QUESTIONS, ['metal']);
    expect(m.candidates.every((c) => c.value.attr !== 'metal')).toBe(true);
  });
});
