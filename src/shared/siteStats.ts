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
  };
}
