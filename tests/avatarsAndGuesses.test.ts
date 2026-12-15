import { describe, expect, it } from 'vitest';
import { AVATAR_ORDER, IMAGE_AVATARS, avatarUrl, isMovingAvatar } from '../src/shared/avatars';
import { DEFAULT_AVATARS } from '../src/shared/sanitize';
import { DEFAULT_CONTENT, mergeBuiltInFixes, withNewAvatars } from '../src/shared/builtinContent';
import { partsToPack, packToParts } from '../src/shared/contentParts';
import { tidyContent } from '../src/shared/contentCheck';
import { matchItems, suggestItems } from '../src/shared/matcher';
import { countLabel } from '../src/shared/countLabel';
import type { ContentPack } from '../src/shared/content';
import { existsSync } from 'node:fs';

const FIRST = ['box01', 'box02', 'box03', 'box04', 'box05', 'box06', 'box07', 'box08', 'box09', 'box10', 'box11', 'box12'];
const WOMEN = ['box13', 'box14', 'box15', 'box16', 'box17', 'box18', 'box19', 'box20'];

describe('the 20 characters', () => {
  it('keeps the old ids and adds 8 women, men and women in turn', () => {
    expect(Object.keys(IMAGE_AVATARS)).toHaveLength(20);
    for (const id of [...FIRST, ...WOMEN]) expect(id.length).toBeLessThanOrEqual(8);
    expect(AVATAR_ORDER.slice(0, 4)).toEqual(['box01', 'box13', 'box02', 'box14']);
    expect(DEFAULT_AVATARS).toEqual(AVATAR_ORDER);
    expect(IMAGE_AVATARS.box13).toBe('الدلوعة');
    expect(IMAGE_AVATARS.box20).toBe('المطنقرة');
  });

  it('still pictures by default, moving ones only when asked, 128px unless big', () => {
    expect(avatarUrl('box13')).toBe('/avatars/box13.webp');
    expect(avatarUrl('box13', { small: true })).toBe('/avatars/box13-128.webp');
    expect(avatarUrl('box13', { small: true, moving: true })).toBe('/avatars/box13-128-anim.webp');
    expect(avatarUrl('box01', { small: true, moving: true })).toBe('/avatars/box01-128.webp'); // no moving copy
    expect(avatarUrl('🦁')).toBe('');
    expect(WOMEN.every(isMovingAvatar)).toBe(true);
    for (const id of Object.keys(IMAGE_AVATARS)) {
      for (const opts of [{}, { small: true }, { moving: true }, { small: true, moving: true }]) {
        expect(existsSync(`client/public${avatarUrl(id, opts)}`), avatarUrl(id, opts)).toBe(true);
      }
    }
  });
});

describe('saved content gets the new characters once', () => {
  const saved = (avatars: string[], knownAvatars?: string[]): ContentPack => ({ ...DEFAULT_CONTENT, version: 3, avatars, ...(knownAvatars ? { knownAvatars } : { knownAvatars: undefined }) });

  it('content saved before them: the women join, in the game order, emoji avatars after', () => {
    const out = withNewAvatars(saved([...FIRST, '🦁']));
    expect(out.avatars).toEqual([...AVATAR_ORDER, '🦁']);
    expect(out.knownAvatars).toEqual(expect.arrayContaining(WOMEN));
  });

  it('characters the owner removed stay removed', () => {
    const old = withNewAvatars(saved(FIRST.filter((a) => a !== 'box03')));
    expect(old.avatars).not.toContain('box03');
    const removed = withNewAvatars(saved(AVATAR_ORDER.filter((a) => a !== 'box15'), AVATAR_ORDER));
    expect(removed.avatars).not.toContain('box15');
  });

  it('a save from the panel remembers every character, and survives the database', () => {
    const tidy = tidyContent(saved(AVATAR_ORDER.filter((a) => a !== 'box15')));
    expect(tidy.knownAvatars).toEqual(expect.arrayContaining(AVATAR_ORDER));
    const back = partsToPack([...packToParts(tidy)].flatMap(([part, chunks]) => chunks.map((json, chunk) => ({ part, chunk, json, version: 4 }))));
    expect(back.knownAvatars).toEqual(tidy.knownAvatars);
    expect(withNewAvatars(back).avatars).not.toContain('box15');
  });
});

describe('guessing', () => {
  const general = DEFAULT_CONTENT.items.filter((i) => !i.section);
  const suggest = (t: string) => suggestItems(matchItems(t, general)).map((i) => i.name);

  it('no list of unrelated things when nothing is close', () => {
    expect(suggest('كفر')).toEqual([]);
    expect(suggest('بيبسي')).toEqual([]);
  });

  it('close names are still offered', () => {
    expect(suggest('سيارت')[0]).toBe('سيارة');
    expect(suggest('بورتقال')[0]).toBe('برتقالة');
    expect(suggest('تيلفزيون')[0]).toBe('تلفزيون');
  });

  it('dialect names and misspellings find the thing', () => {
    for (const [typed, name] of [['دياية', 'دجاجة'], ['خاولي', 'منشفة'], ['بنكة', 'مروحة'], ['كندشن', 'مكيف'], ['قنفة', 'كنب'], ['سچين', 'سكين'], ['برقر', 'برجر'], ['تلاجه', 'ثلاجة']] as const) {
      expect(matchItems(typed, general, 1)[0].value.name, typed).toBe(name);
      expect(matchItems(typed, general, 1)[0].score, typed).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('«apply the fixes» adds the new other names to saved items, not the ones removed before', () => {
    const car = DEFAULT_CONTENT.items.find((i) => i.id === 'car')!;
    const pack: ContentPack = {
      ...DEFAULT_CONTENT,
      baseRevision: 9,
      items: DEFAULT_CONTENT.items.map((i) => (i.id === 'car' ? { ...i, aliases: ['سياره'] } : i.id === 'cat' ? { ...i, aliases: [...i.aliases.filter((a) => a !== 'قطو'), 'قطو'] } : i)),
    };
    const out = mergeBuiltInFixes(pack).pack;
    const merged = out.items.find((i) => i.id === 'car')!;
    expect(merged.aliases).toEqual(['سياره', 'سيارت', 'سيارات', 'عربيات']); // «عربية» was removed by the owner earlier: not back
    expect(car.aliases).toContain('عربية');
    expect(out.items.find((i) => i.id === 'cat')!.aliases.filter((a) => a === 'قطو')).toHaveLength(1);
  });
});

it('counts robots the Arabic way', () => {
  expect(countLabel(2, 'روبوت')).toBe('روبوتان');
});
