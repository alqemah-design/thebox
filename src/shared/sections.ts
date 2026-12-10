// The «facts» sections: hidden things that are people (footballers, artists…) stored as a few facts,
// their answers worked out from them by code. This file is the one place the game, the content
// checks and the panel ask "which sections are there, and how does each work out its answers", so
// a new section (cities, films…) is a new entry in FACT_SECTIONS plus its own module.
import {
  ARTISTS, artistGroup, artistHint, artistItem, artistsContent, cleanArtistFacts, deriveArtistAnswers, type ArtistFacts,
} from './artists';
import { CITIES, cityGroup, cityHint, cityItem, citiesContent, cleanCityFacts, deriveCityAnswers, type CityFacts } from './cities';
import { FOOTBALL, cleanFacts, deriveAnswers, footballContent, footballHint, playerItem, type PlayerFacts } from './football';
import type { Attribute, Item, Question, SectionId } from './types';

/** How a facts section works. */
export interface FactSection {
  id: SectionId;
  /** Shown in the lobby and the panel. */
  name: string;
  icon: string;
  /** The hide screen: «خبّئ فناناً 🎤», and the search box hint. */
  hideTitle: string;
  placeholder: string;
  /** What one hidden item is called: «لاعب», «فنان». */
  one: string;
  /** Its generated properties and questions. */
  content(): { attributes: Attribute[]; questions: Question[] };
  /** Well-formed facts, or null. */
  clean(raw: unknown): object | null;
  /** Today's answers from the facts. */
  derive(facts: object, now?: Date): { yes: string[]; sometimes: string[] };
  /** An item with its answers (icon and category come from the facts). */
  item(p: { id: string; name: string; aliases: string[]; facts: object; hard?: boolean; disabled?: boolean }): Item;
  /** 💡 card text. */
  hint(facts: object, rng?: () => number): string;
  /** The panel's distribution groups. */
  group(facts: object): string;
}

export const FACT_SECTIONS: Record<'football' | 'artists' | 'cities', FactSection> = {
  football: {
    id: FOOTBALL,
    name: 'لاعبين',
    icon: '⚽',
    hideTitle: 'خبّئ لاعباً ⚽',
    placeholder: 'مثلاً: سالم الدوسري، ميسي…',
    one: 'لاعب',
    content: footballContent,
    clean: (raw) => cleanFacts(raw),
    derive: (f, now) => deriveAnswers(f as PlayerFacts, now),
    item: (p) => playerItem({ ...p, facts: p.facts as PlayerFacts }),
    hint: (f, rng) => footballHint(f as PlayerFacts, rng),
    group: (f) => (f as PlayerFacts).nation,
  },
  artists: {
    id: ARTISTS,
    name: 'فنانين',
    icon: '🎤',
    hideTitle: 'خبّئ فناناً 🎤',
    placeholder: 'مثلاً: محمد عبده، عادل إمام…',
    one: 'فنان',
    content: artistsContent,
    clean: (raw) => cleanArtistFacts(raw),
    derive: (f, now) => deriveArtistAnswers(f as ArtistFacts, now),
    item: (p) => artistItem({ ...p, facts: p.facts as ArtistFacts }),
    hint: (f, rng) => artistHint(f as ArtistFacts, rng),
    group: (f) => artistGroup(f as ArtistFacts),
  },
  cities: {
    id: CITIES,
    name: 'عواصم',
    icon: '🏙️',
    hideTitle: 'خبّئ عاصمة 🏙️',
    placeholder: 'مثلاً: الرياض، باريس…',
    one: 'عاصمة',
    content: citiesContent,
    clean: (raw) => cleanCityFacts(raw),
    derive: (f) => deriveCityAnswers(f as CityFacts),
    item: (p) => cityItem({ ...p, facts: p.facts as CityFacts }),
    hint: (f, rng) => cityHint(f as CityFacts, rng),
    group: (f) => cityGroup(f as CityFacts),
  },
};

/** Sections whose items are worked out from facts. */
export const FACT_SECTION_IDS = Object.keys(FACT_SECTIONS) as (keyof typeof FACT_SECTIONS)[];
/** Sections that hold content (items, properties, questions). */
export const CONTENT_SECTIONS: SectionId[] = ['general', 'football', 'artists', 'cities'];

export const factSection = (id: unknown): FactSection | undefined => FACT_SECTIONS[id as keyof typeof FACT_SECTIONS];
export { PLAYABLE_SECTIONS, isSectionId, sectionAccess } from './sectionLabels';

/** An item's answers for today, when it is worked out from facts (else null). */
export function derivedAnswers(item: Item, now?: Date): { yes: string[]; sometimes: string[] } | null {
  const def = item.facts ? factSection(item.section) : undefined;
  return def && item.facts ? def.derive(item.facts, now) : null;
}

/** Items with their facts' answers worked out again (the age changes every year). Others as they are. */
export function withDerivedAnswers(items: Item[], now?: Date): Item[] {
  return items.map((i) => {
    const a = derivedAnswers(i, now);
    return a ? { ...i, ...a } : i;
  });
}

