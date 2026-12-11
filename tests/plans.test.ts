import { describe, expect, it } from 'vitest';
import { discounted, packsOf, plansOf, priceText, publicOffer, vatInside } from '../src/server/plans';
import { DEFAULTS, SettingsError, packOnSale, validate } from '../src/server/settingsCore';

describe('plans', () => {
  it('suggests prices, and the old single price becomes the month', () => {
    const p = plansOf({ plans: null, priceMinor: 0, currency: 'SAR' });
    expect([p.night.priceMinor, p.week.priceMinor, p.month.priceMinor, p.year.priceMinor]).toEqual([900, 1900, 2900, 14900]);
    expect(plansOf({ plans: null, priceMinor: 1900, currency: 'SAR' }).month.priceMinor).toBe(1900);
    expect(Object.values(packsOf({ packs: null, currency: 'SAR' })).every((x) => !x.enabled)).toBe(true);
  });
  it('tax is inside the price, discounts never reach zero', () => {
    expect(vatInside(11500, { vatEnabled: true, vatRate: 15 })).toBe(1500);
    expect(vatInside(11500, { vatEnabled: false, vatRate: 15 })).toBe(0);
    expect(discounted(2900, 20)).toBe(2320);
    expect(discounted(1, 90)).toBe(1);
    expect(priceText(2900, 'SAR')).toBe('29 ريال');
    expect(priceText(4500, 'KWD')).toBe('4.5 دينار');
  });
  it('the public offer lists enabled plans and packs only, with the tax note when on', () => {
    const s = validate({ plans: { night: { enabled: false } }, packs: { artists: { enabled: true, price: 15 } }, vatEnabled: true }, DEFAULTS);
    const o = publicOffer(s);
    expect(o.plans.map((p) => p.id)).toEqual(['week', 'month', 'year']);
    expect(o.packs).toEqual([expect.objectContaining({ section: 'artists', priceMinor: 1500 })]);
    expect(o.vatNote).toContain('15');
    expect(publicOffer(DEFAULTS).vatNote).toBe('');
  });
});

describe('plan settings', () => {
  it('accepts prices in riyals and store ids, and rejects junk', () => {
    const s = validate({ plans: { year: { price: 99, apple: 'fun.albox.year', google: 'year' } } }, DEFAULTS);
    expect(s.plans!.year).toMatchObject({ priceMinor: 9900, apple: 'fun.albox.year', google: 'year', enabled: true });
    expect(s.plans!.month!.priceMinor).toBe(2900);
    expect(() => validate({ plans: { year: { price: -1 } } }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ plans: { year: { apple: 'bad id!' } } }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ plans: 'x' }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ vatRate: 80 }, DEFAULTS)).toThrow(SettingsError);
  });
  it('saved settings load back unchanged (null plans too)', () => {
    const once = validate({ plans: { week: { price: 25 } }, vatEnabled: true, vatRate: 5 }, DEFAULTS);
    expect(validate(JSON.parse(JSON.stringify(once)), DEFAULTS)).toEqual(once);
    expect(validate(JSON.parse(JSON.stringify(DEFAULTS)), DEFAULTS)).toEqual(DEFAULTS);
  });
  it('a currency change keeps the same numbers', () => {
    const s = validate({ currency: 'KWD' }, validate({ plans: { month: { price: 29 } } }, DEFAULTS));
    expect(s.plans!.month!.priceMinor).toBe(29000);
  });
});

describe('which section packs are on sale', () => {
  it('only a section that is on and for subscribers, with accounts required', () => {
    const s = { ...DEFAULTS, requireAccount: true, footballEnabled: true, footballPaidOnly: true, sections: { artists: { enabled: true, paidOnly: true }, cities: { enabled: true, paidOnly: false } } };
    expect(packOnSale(s, 'football')).toBe(true);
    expect(packOnSale(s, 'artists')).toBe(true);
    expect(packOnSale(s, 'cities')).toBe(false); // free for everyone
    expect(packOnSale({ ...s, sections: { artists: { enabled: false, paidOnly: true } } }, 'artists')).toBe(false);
    expect(packOnSale({ ...s, footballPaidOnly: false }, 'football')).toBe(false);
    expect(packOnSale({ ...s, requireAccount: false }, 'artists')).toBe(false); // everything is free
  });
  it('«صناديق التناغم» is sold as a pack only while it is for subscribers', () => {
    const s = { ...DEFAULTS, requireAccount: true };
    expect(packOnSale(s, 'harmony')).toBe(false); // free by default
    expect(packOnSale({ ...s, harmonyPaidOnly: true }, 'harmony')).toBe(true);
    expect(packOnSale({ ...s, harmonyPaidOnly: true, harmonyEnabled: false }, 'harmony')).toBe(false);
    expect(packOnSale({ ...s, harmonyPaidOnly: true, requireAccount: false }, 'harmony')).toBe(false);
    expect(packsOf({ packs: null, currency: 'SAR' }).harmony.enabled).toBe(false);
  });
});
