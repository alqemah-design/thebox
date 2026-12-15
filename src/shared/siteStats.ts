// The numbers the public pages quote (things per section, questions, harmony categories), counted
// from content/ and the section modules when the site is built (vite.config.ts → __SITE_STATS__),
// so no page ever states a number by hand. Not imported by the game itself: it pulls in all content.
import items from '../../content/items.json';
import questions from '../../content/questions.json';
import players from '../../content/football/players.json';
import artists from '../../content/artists/artists.json';
import cities from '../../content/cities/cities.json';
import cars from '../../content/cars/cars.json';
import brands from '../../content/brands/brands.json';
import { HARMONY_CATEGORIES } from './harmony';
import { FACT_SECTIONS } from './sections';
import { DEFAULTS, sectionSetting } from '../server/settingsCore';
import { PLAN_IDS, PLAN_NAMES, packsOf, plansOf, priceText, type PlanId } from '../server/plans';

export type CountedSection = 'general' | 'football' | 'artists' | 'cities' | 'cars' | 'brands';

export interface SiteStats {
  /** Hidden things per section (built-in content, without disabled ones). */
  items: Record<CountedSection, number>;
  /** Ready questions per section. */
  questions: Record<CountedSection, number>;
  totalItems: number;
  totalQuestions: number;
  /** Sections in the lobby, free play included. */
  sections: number;
  harmonyCategories: number;
  /**
   * Prices and what is free, as the game starts out (src/server/plans.ts and the default settings in
   * src/server/settingsCore.ts). The owner can change them in the admin panel: then change them in
   * those files too, so the public pages say the same.
   */
  offer: {
    plans: { id: PlanId; name: string; price: string }[];
    /** One section pack, bought once. */
    pack: string;
    /** Sections (and «صناديق التناغم») locked to subscribers. */
    paid: Record<CountedSection | 'harmony', boolean>;
  };
}

const live = (list: object[]) => list.filter((x) => !(x as { disabled?: boolean }).disabled).length;

export function siteStats(): SiteStats {
  const counted = {
    general: { items: live(items), questions: live(questions) },
    football: { items: live(players), questions: FACT_SECTIONS.football.content().questions.length },
    artists: { items: live(artists), questions: FACT_SECTIONS.artists.content().questions.length },
    cities: { items: live(cities), questions: FACT_SECTIONS.cities.content().questions.length },
    cars: { items: live(cars), questions: FACT_SECTIONS.cars.content().questions.length },
    brands: { items: live(brands), questions: FACT_SECTIONS.brands.content().questions.length },
  };
  const ids = Object.keys(counted) as CountedSection[];
  const pick = (k: 'items' | 'questions') => Object.fromEntries(ids.map((id) => [id, counted[id][k]])) as Record<CountedSection, number>;
  const sum = (r: Record<CountedSection, number>) => ids.reduce((n, id) => n + r[id], 0);
  const itemsBy = pick('items');
  const questionsBy = pick('questions');
  return {
    items: itemsBy,
    questions: questionsBy,
    totalItems: sum(itemsBy),
    totalQuestions: sum(questionsBy),
    sections: ids.length + 1,
    harmonyCategories: HARMONY_CATEGORIES.length,
    offer: siteOffer(),
  };
}

function siteOffer(): SiteStats['offer'] {
  const plans = plansOf(DEFAULTS);
  const locked = (paidOnly: boolean) => DEFAULTS.requireAccount && paidOnly;
  return {
    plans: PLAN_IDS.filter((id) => plans[id].enabled).map((id) => ({ id, name: PLAN_NAMES[id], price: priceText(plans[id].priceMinor, DEFAULTS.currency) })),
    pack: priceText(packsOf(DEFAULTS).football.priceMinor, DEFAULTS.currency),
    paid: {
      general: false,
      football: locked(DEFAULTS.footballEnabled && DEFAULTS.footballPaidOnly),
      artists: locked(sectionSetting(DEFAULTS, 'artists').paidOnly),
      cities: locked(sectionSetting(DEFAULTS, 'cities').paidOnly),
      cars: locked(sectionSetting(DEFAULTS, 'cars').paidOnly),
      brands: locked(sectionSetting(DEFAULTS, 'brands').paidOnly),
      harmony: locked(DEFAULTS.harmonyPaidOnly),
    },
  };
}
