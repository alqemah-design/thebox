import { describe, expect, it } from 'vitest';
import { roundCountLabel } from '../src/shared/countLabel';
import { CARD_IDS, DECK_CARD_IDS, DECK_CARDS } from '../src/shared/cards';
import { siteStats } from '../src/shared/siteStats';
import { SUGGESTED_PACK_PRICE, SUGGESTED_PRICES } from '../src/server/plans';

describe('headline counts', () => {
  it('rounds down and the noun agrees with the number shown', () => {
    expect(roundCountLabel(1319, 'شيء')).toBe('أكثر من 1300 شيء');
    expect(roundCountLabel(964, 'سؤال')).toBe('أكثر من 900 سؤال');
    expect(roundCountLabel(1300, 'شيء')).toBe('1300 شيء');
    expect(roundCountLabel(57, 'سؤال')).toBe('57 سؤالاً');
    expect(roundCountLabel(314, 'شيء')).toBe('أكثر من 310 أشياء');
  });
});

describe('cards', () => {
  it('🍀 «حظ أوفر» is no longer dealt, but stays known for rounds that hold one', () => {
    expect(CARD_IDS).toContain('luck');
    expect(DECK_CARD_IDS).not.toContain('luck');
    expect(DECK_CARD_IDS).toHaveLength(CARD_IDS.length - 1);
    expect(DECK_CARDS.map((c) => c.id)).toEqual(DECK_CARD_IDS);
  });
});

describe('prices on the public pages', () => {
  it('come from plans.ts and the default settings', () => {
    const { offer } = siteStats();
    expect(offer.plans.map((p) => p.id)).toEqual(['night', 'week', 'month', 'year']);
    expect(offer.plans.map((p) => p.price)).toEqual(['night', 'week', 'month', 'year'].map((id) => `${SUGGESTED_PRICES[id as keyof typeof SUGGESTED_PRICES]} ريال`));
    expect(offer.pack).toBe(`${SUGGESTED_PACK_PRICE} ريال`);
    // Rooms need no account at first, so nothing is locked.
    expect(Object.values(offer.paid).every((v) => v === false)).toBe(true);
  });
});
