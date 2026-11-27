import { describe, expect, it } from 'vitest';
import { normalizeArabic, tokenize } from '../src/shared/arabicNormalize';
import { ITEMS, QUESTIONS } from '../src/shared/content';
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
  ['سيارت', 'car'], ['تلفزيوون', 'tv'], ['كمبيوتر جوال', 'phone'],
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
    const m = matchQuestion('هل هو معدن', QUESTIONS, ['q_metal']);
    expect(m.candidates.every((c) => c.value.id !== 'q_metal')).toBe(true);
  });
});
