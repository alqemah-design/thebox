import { describe, expect, it } from 'vitest';
import {
  ARTISTS, COUNTRIES, artistHint, artistItem, artistsContent, cleanArtistFacts, deriveArtistAnswers, type ArtistFacts,
} from '../src/shared/artists';
import { DEFAULT_CONTENT, withBuiltInSections } from '../src/shared/builtinContent';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import { SectionItemError, newSectionItemId, setSectionItemDisabled, upsertSectionItem } from '../src/shared/sectionAdmin';
import { CONTENT_SECTIONS, FACT_SECTIONS, derivedAnswers, factSection } from '../src/shared/sections';
import { PLAYABLE_SECTIONS, SECTION_LABELS, isSectionId, sectionAccess } from '../src/shared/sectionLabels';
import { DEFAULTS, sectionSetting, validate } from '../src/server/settingsCore';
import { hintFor } from '../src/shared/gameEngine';

const NOW = new Date(Date.UTC(2026, 10, 30));
const abdu: ArtistFacts = { born: 1949, gender: 'm', country: 'sa', roles: ['singer', 'composer'], start: 1961 };

describe('artist facts', () => {
  it('keeps well-formed facts and drops the rest', () => {
    expect(cleanArtistFacts({ ...abdu, extra: 1, qid: 'Q123', checked: '2026-01' }, NOW)).toEqual({ ...abdu, qid: 'Q123', checked: '2026-01' });
    expect(cleanArtistFacts({ ...abdu, country: 'xx' }, NOW)).toBeNull();
    expect(cleanArtistFacts({ ...abdu, roles: ['dancer'] }, NOW)).toBeNull();
    expect(cleanArtistFacts({ ...abdu, gender: '' }, NOW)).toBeNull();
    expect(cleanArtistFacts({ ...abdu, born: 2024 }, NOW)).toBeNull();
    // A death before birth and a start before the age of 3 are dropped, not the artist.
    expect(cleanArtistFacts({ ...abdu, died: 1900, start: 1950 }, NOW)).toEqual({ born: 1949, gender: 'm', country: 'sa', roles: ['singer', 'composer'] });
  });

  it('works out the answers, the age for today', () => {
    const a = deriveArtistAnswers(abdu, NOW);
    expect(a.yes).toEqual(expect.arrayContaining(['ar_male', 'ar_role_singer', 'ar_role_composer', 'ar_alive', 'ar_age_o60', 'ar_born_pre1950', 'ar_start_pre1980', 'ar_arab', 'ar_reg_gulf', 'ar_cty_sa', 'ar_cont_as']));
    expect(a.yes).not.toContain('ar_role_actor');
    expect(a.yes).not.toContain('ar_foreign');
    // Twenty years later the same facts are still «over 60»; a young one moves bracket.
    const young: ArtistFacts = { born: 1997, gender: 'f', country: 'us', roles: ['singer', 'actor'] };
    expect(deriveArtistAnswers(young, NOW).yes).toEqual(expect.arrayContaining(['ar_female', 'ar_sing_act', 'ar_age_u30', 'ar_foreign', 'ar_cont_na']));
    expect(deriveArtistAnswers(young, new Date(Date.UTC(2040, 0, 1))).yes).toContain('ar_age_30_45');
  });

  it('a birth year near a bracket edge answers «sometimes»', () => {
    const a = deriveArtistAnswers({ ...abdu, born: 1996 }, NOW); // 29 or 30 this year
    expect(a.sometimes).toEqual(expect.arrayContaining(['ar_age_u30', 'ar_age_30_45']));
  });

  it('an unknown start answers «sometimes» over the plausible years', () => {
    const a = deriveArtistAnswers({ born: 1975, gender: 'm', country: 'eg', roles: ['actor'] }, NOW);
    expect(a.sometimes).toEqual(expect.arrayContaining(['ar_start_1980_99', 'ar_start_2000s']));
    // Egypt is a country question, not a region one.
    expect(a.yes).toContain('ar_cty_eg');
    expect(a.yes.some((x) => x.startsWith('ar_reg_'))).toBe(false);
  });

  it('a dead artist\'s age is their age when they died', () => {
    const a = deriveArtistAnswers({ born: 1950, died: 1977, gender: 'm', country: 'eg', roles: ['singer'] }, NOW);
    expect(a.yes).toEqual(expect.arrayContaining(['ar_dead']));
    expect([...a.yes, ...a.sometimes]).toContain('ar_age_u30');
  });

  it('every answer is a property of the section, and every property has one question', () => {
    const { attributes, questions } = artistsContent();
    const ids = new Set(attributes.map((x) => x.id));
    expect(attributes.length).toBeGreaterThan(60);
    expect(new Set(questions.map((q) => q.attr)).size).toBe(attributes.length);
    for (const c of Object.keys(COUNTRIES)) {
      const a = deriveArtistAnswers({ ...abdu, country: c }, NOW);
      for (const x of [...a.yes, ...a.sometimes]) expect(ids.has(x), x).toBe(true);
    }
    expect(attributes.every((a) => a.section === ARTISTS)).toBe(true);
  });

  it('builds an item with the flag and main role, and a hint that fits the gender', () => {
    const item = artistItem({ id: 'art_x', name: 'محمد عبده', aliases: [], facts: abdu }, NOW);
    expect(item.icon).toBe('🇸🇦');
    expect(item.category).toBe('مطربون');
    expect(item.section).toBe('artists');
    const hints = new Set(Array.from({ length: 3 }, (_, i) => artistHint({ ...abdu, gender: 'f', died: 2000 }, () => i / 3)));
    expect(hints).toEqual(new Set(['فنانة عربية', 'تُعرف بأنها مطربة', 'رحلت عن عالمنا']));
    // The 💡 card in an artists round uses the section's hint.
    expect(hintFor(item, () => 0.5)).toBe('يُعرف بأنه مطرب');
  });
});

describe('the sections registry', () => {
  it('lists the facts sections and their labels', () => {
    expect(Object.keys(FACT_SECTIONS)).toEqual(['football', 'artists', 'cities', 'cars', 'brands']);
    expect(CONTENT_SECTIONS).toContain('artists');
    expect(PLAYABLE_SECTIONS).toContain('artists');
    expect(isSectionId('artists')).toBe(true);
    expect(isSectionId('planets')).toBe(false);
    expect(factSection('general')).toBeUndefined();
    expect(SECTION_LABELS.artists.one).toBe('فنان');
  });

  it('works out an item\'s answers through its section', () => {
    const item = artistItem({ id: 'art_x', name: 'x', aliases: [], facts: abdu }, NOW);
    expect(derivedAnswers({ ...item, yes: [] }, NOW)?.yes).toContain('ar_cty_sa');
    expect(derivedAnswers({ id: 'a', name: 'a', aliases: [], icon: 'x', category: 'x', yes: ['y'], sometimes: [] })).toBeNull();
  });

  it('reads a room\'s access to a section from its perks', () => {
    const perks = { paid: false, maxPlayers: 6, hardItemsLocked: false, presenterLocked: false, screens: 0, footballAvailable: true, footballLocked: true, sections: { artists: { available: true, locked: false } } };
    expect(sectionAccess(perks, 'artists')).toEqual({ available: true, locked: false });
    expect(sectionAccess(perks, 'football')).toEqual({ available: true, locked: true });
    expect(sectionAccess({ ...perks, sections: undefined }, 'artists').available).toBe(false);
  });
});

describe('section settings', () => {
  it('defaults to on and free, and saves a partial change', () => {
    expect(sectionSetting(DEFAULTS, 'artists')).toEqual({ enabled: true, paidOnly: false });
    const s = validate({ sections: { artists: { paidOnly: true } } }, DEFAULTS);
    expect(sectionSetting(s, 'artists')).toEqual({ enabled: true, paidOnly: true });
    const s2 = validate({ sections: { artists: { enabled: false } } }, s);
    expect(sectionSetting(s2, 'artists')).toEqual({ enabled: false, paidOnly: true });
  });

  it('ignores unknown sections and football (it has its own settings)', () => {
    const s = validate({ sections: { football: { enabled: false }, planets: { enabled: true } } }, DEFAULTS);
    expect(s.sections).toEqual({});
  });
});

describe('the built-in artists', () => {
  const artists = DEFAULT_CONTENT.items.filter((i) => i.section === 'artists');

  it('are in the default content, valid and told apart', () => {
    expect(artists.length).toBeGreaterThan(0);
    for (const a of artists) expect(cleanArtistFacts(a.facts, NOW), a.name).not.toBeNull();
    expect(checkContent(tidyContent(DEFAULT_CONTENT)).errors).toEqual([]);
  });

  it('are added to content saved before the section existed, without touching the owner\'s changes', () => {
    const old = {
      ...DEFAULT_CONTENT,
      items: DEFAULT_CONTENT.items.filter((i) => i.section !== 'artists').map((i) => (i.id === 'spoon' ? { ...i, name: 'ملعقة المالك' } : i)),
      attributes: DEFAULT_CONTENT.attributes.filter((a) => a.section !== 'artists'),
      questions: DEFAULT_CONTENT.questions.filter((q) => q.section !== 'artists'),
    };
    const next = withBuiltInSections(old);
    expect(next.items.filter((i) => i.section === 'artists')).toHaveLength(artists.length);
    expect(next.questions.some((q) => q.section === 'artists')).toBe(true);
    expect(next.items.find((i) => i.id === 'spoon')?.name).toBe(old.items.find((i) => i.id === 'spoon')?.name);
  });
});

describe('adding and editing artists from the panel', () => {
  const input = { name: '  مطرب الاختبار ', aliases: ['مطرب التجربة', 'مطرب الاختبار', ''], facts: { born: 1969, gender: 'm', country: 'sa', roles: ['singer'] } };

  it('adds one with a fresh id, today\'s check date and its answers', () => {
    const { pack, item } = upsertSectionItem(DEFAULT_CONTENT, 'artists', input, NOW, () => 0.5);
    expect(item.id).toMatch(/^art_n[a-z0-9]{6}$/);
    expect(item.name).toBe('مطرب الاختبار');
    expect(item.aliases).toEqual(['مطرب التجربة']);
    expect((item.facts as ArtistFacts).checked).toBe('2026-11');
    expect(item.yes).toEqual(expect.arrayContaining(['ar_role_singer', 'ar_cty_sa']));
    expect(pack.items).toHaveLength(DEFAULT_CONTENT.items.length + 1);
    expect(checkContent(tidyContent(pack)).errors).toEqual([]);
  });

  it('edits in place, archives and brings back', () => {
    const { pack, item } = upsertSectionItem(DEFAULT_CONTENT, 'artists', input, NOW);
    const edited = upsertSectionItem(pack, 'artists', { ...input, id: item.id, facts: { ...input.facts, roles: ['singer', 'actor'] } }, NOW);
    expect(edited.pack.items).toHaveLength(pack.items.length);
    expect(edited.item.yes).toContain('ar_sing_act');
    const archived = setSectionItemDisabled(edited.pack, 'artists', item.id, true);
    expect(archived.items.find((i) => i.id === item.id)?.disabled).toBe(true);
    expect(setSectionItemDisabled(archived, 'artists', item.id, false).items.find((i) => i.id === item.id)?.disabled).toBeUndefined();
  });

  it('refuses missing facts, a taken name, football and unknown sections', () => {
    expect(() => upsertSectionItem(DEFAULT_CONTENT, 'artists', { ...input, facts: { born: 1969 } }, NOW)).toThrow(SectionItemError);
    expect(() => upsertSectionItem(DEFAULT_CONTENT, 'artists', { ...input, name: '' }, NOW)).toThrow(SectionItemError);
    const { pack } = upsertSectionItem(DEFAULT_CONTENT, 'artists', input, NOW);
    expect(() => upsertSectionItem(pack, 'artists', { ...input, name: 'غيره', aliases: ['مطرب التجربة'] }, NOW)).toThrow(/مستخدم/);
    expect(() => upsertSectionItem(DEFAULT_CONTENT, 'football', input, NOW)).toThrow(SectionItemError);
    expect(() => upsertSectionItem(DEFAULT_CONTENT, 'general', input, NOW)).toThrow(SectionItemError);
    expect(() => upsertSectionItem(DEFAULT_CONTENT, 'artists', { ...input, id: 'art_missing' }, NOW)).toThrow(SectionItemError);
  });

  it('makes ids that fit the content rules', () => {
    expect(newSectionItemId('artists', () => 0)).toBe('art_n000000');
  });
});
