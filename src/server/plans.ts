// What can be bought: subscription plans (a night, a week, a month, a year) and section packs.
// Pure (no storage): shared by the settings, the payment service, the Worker and the admin panel.
import { toMajor, toMinor } from './payments/providers';

export const PLAN_IDS = ['night', 'week', 'month', 'year'] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const PLAN_DAYS: Record<PlanId, number> = { night: 1, week: 7, month: 30, year: 365 };
export const PLAN_NAMES: Record<PlanId, string> = { night: 'ليلة', week: 'أسبوع', month: 'شهر', year: 'سنة' };
/** Starting prices (in riyals) until the owner sets their own; the owner's old single price becomes the month. */
export const SUGGESTED_PRICES: Record<PlanId, number> = { night: 9, week: 19, month: 29, year: 149 };

/** Sections (and «صناديق التناغم») that can be sold on their own, once, for good. */
export const PACK_SECTIONS = ['football', 'artists', 'cities', 'cars', 'brands', 'harmony'] as const;
export const SUGGESTED_PACK_PRICE = 19;

/** Product ids in the App Store and Google Play, for the phone app (empty until it exists). */
export interface StoreIds {
  apple: string;
  google: string;
}

export interface PlanSetting extends StoreIds {
  enabled: boolean;
  priceMinor: number;
}
export type Plans = Record<PlanId, PlanSetting>;

export interface PackSetting extends StoreIds {
  enabled: boolean;
  priceMinor: number;
}
export type Packs = Record<string, PackSetting>;

/** The settings these need (kept small so the module does not depend on the whole Settings type). */
export interface OfferSettings {
  plans: Partial<Plans> | null;
  packs: Partial<Packs> | null;
  priceMinor: number;
  currency: string;
  vatEnabled: boolean;
  vatRate: number;
  vatNote: string;
  giftsEnabled: boolean;
}

/** The plans in use: saved ones, or the suggested prices (with the owner's old single price as the month). */
export function plansOf(s: Pick<OfferSettings, 'plans' | 'priceMinor' | 'currency'>): Plans {
  const out = {} as Plans;
  for (const id of PLAN_IDS) {
    const saved = s.plans?.[id];
    const suggested = id === 'month' && s.priceMinor > 0 ? s.priceMinor : toMinor(SUGGESTED_PRICES[id], s.currency);
    out[id] = { enabled: saved?.enabled ?? true, priceMinor: saved?.priceMinor ?? suggested, apple: saved?.apple ?? '', google: saved?.google ?? '' };
  }
  return out;
}

/** Section packs: off until the owner turns one on. */
export function packsOf(s: Pick<OfferSettings, 'packs' | 'currency'>): Packs {
  const out: Packs = {};
  for (const id of PACK_SECTIONS) {
    const saved = s.packs?.[id];
    out[id] = { enabled: saved?.enabled ?? false, priceMinor: saved?.priceMinor ?? toMinor(SUGGESTED_PACK_PRICE, s.currency), apple: saved?.apple ?? '', google: saved?.google ?? '' };
  }
  return out;
}

/** The tax inside a price that already includes it (0 when the tax is off). */
export function vatInside(priceMinor: number, s: Pick<OfferSettings, 'vatEnabled' | 'vatRate'>): number {
  if (!s.vatEnabled || s.vatRate <= 0) return 0;
  return Math.round((priceMinor * s.vatRate) / (100 + s.vatRate));
}

const CURRENCY_AR: Record<string, string> = { SAR: 'ريال', AED: 'درهم', KWD: 'دينار', BHD: 'دينار', QAR: 'ريال', OMR: 'ريال', JOD: 'دينار', EGP: 'جنيه', USD: 'دولار', EUR: 'يورو' };

/** "29 ريال", "4.5 دينار" */
export function priceText(minor: number, currency: string): string {
  const major = toMajor(minor, currency);
  const n = Number.isInteger(major) ? String(major) : major.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return `${n} ${CURRENCY_AR[currency] ?? currency}`;
}

/** What a coupon leaves to pay (percent 1–90; never below the smallest unit). */
export function discounted(priceMinor: number, percent: number): number {
  if (!percent) return priceMinor;
  return Math.max(1, Math.round((priceMinor * (100 - percent)) / 100));
}

export interface PublicPlan {
  id: PlanId;
  name: string;
  days: number;
  priceMinor: number;
  price: string;
  /** Price per day, to show the year's saving. */
  perDay: string;
  store: StoreIds;
}
export interface PublicPack {
  section: string;
  priceMinor: number;
  price: string;
  store: StoreIds;
}
export interface PublicOffer {
  currency: string;
  plans: PublicPlan[];
  packs: PublicPack[];
  gifts: boolean;
  /** "شامل ضريبة القيمة المضافة ١٥٪" or empty. */
  vatNote: string;
}

/** What players' devices see: enabled plans and packs with ready-made price text. */
export function publicOffer(s: OfferSettings): PublicOffer {
  const plans = plansOf(s);
  const packs = packsOf(s);
  return {
    currency: s.currency,
    plans: PLAN_IDS.filter((id) => plans[id].enabled && plans[id].priceMinor > 0).map((id) => ({
      id,
      name: PLAN_NAMES[id],
      days: PLAN_DAYS[id],
      priceMinor: plans[id].priceMinor,
      price: priceText(plans[id].priceMinor, s.currency),
      perDay: priceText(Math.round(plans[id].priceMinor / PLAN_DAYS[id]), s.currency),
      store: { apple: plans[id].apple, google: plans[id].google },
    })),
    packs: PACK_SECTIONS.filter((id) => packs[id].enabled && packs[id].priceMinor > 0).map((id) => ({
      section: id,
      priceMinor: packs[id].priceMinor,
      price: priceText(packs[id].priceMinor, s.currency),
      store: { apple: packs[id].apple, google: packs[id].google },
    })),
    gifts: s.giftsEnabled,
    vatNote: s.vatEnabled ? `${s.vatNote || 'شامل ضريبة القيمة المضافة'} ${s.vatRate}٪` : '',
  };
}
