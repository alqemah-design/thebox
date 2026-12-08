import { describe, expect, it } from 'vitest';
import { type ContentPack } from '../src/shared/content';
import type { PlayerFacts } from '../src/shared/football';
import { DEFAULT_CONTENT } from '../src/shared/builtinContent';
import { checkContent, tidyContent } from '../src/shared/contentCheck';
import { PlayerError, keepServerFootball, monthOf, newPlayerId, setPlayerDisabled, upsertPlayer } from '../src/shared/footballAdmin';
import { needsCheck } from '../client/src/AdminFootball';

const NOW = new Date(Date.UTC(2026, 10, 30));
const salemFacts = { born: 2003, nation: 'sa', pos: ['mid' as const], club: 'al_hilal', clubs: ['al_hilal'] };

describe('adding and editing footballers', () => {
  it('adds a new player with a fresh id, today\'s check date and worked-out answers', () => {
    const { pack, item } = upsertPlayer(DEFAULT_CONTENT, { name: '  مصعب الجوير ', aliases: ['الجوير', 'مصعب الجوير', ''], facts: salemFacts }, NOW, () => 0.5);
    expect(item.id).toMatch(/^fb_p[a-z0-9]{6}$/);
    expect(item.name).toBe('مصعب الجوير');
    expect(item.aliases).toEqual(['الجوير']);
    expect(item.facts?.checked).toBe('2026-11');
    expect(item.yes).toEqual(expect.arrayContaining(['fb_nat_sa', 'fb_now_al_hilal', 'fb_age_u25']));
    expect(item.icon).toBe('🇸🇦');
    expect(pack.items).toHaveLength(DEFAULT_CONTENT.items.length + 1);
    expect(checkContent(tidyContent(pack)).errors).toEqual([]);
  });

  it('edits a player in place (a transfer is one change)', () => {
    const messi = DEFAULT_CONTENT.items.find((i) => i.id === 'fb_messi')!;
    const { pack, item } = upsertPlayer(DEFAULT_CONTENT, { id: 'fb_messi', name: messi.name, aliases: messi.aliases, facts: { ...(messi.facts as PlayerFacts), club: 'barcelona' } }, NOW);
    expect(pack.items).toHaveLength(DEFAULT_CONTENT.items.length);
    expect(item.yes).toContain('fb_now_barcelona');
    expect(item.yes).not.toContain('fb_now_inter_miami');
    expect(pack.items.find((i) => i.id === 'fb_messi')).toBe(item);
  });

  it('refuses missing facts, unknown ids and names another player uses', () => {
    expect(() => upsertPlayer(DEFAULT_CONTENT, { name: '', aliases: [], facts: salemFacts }, NOW)).toThrow(PlayerError);
    expect(() => upsertPlayer(DEFAULT_CONTENT, { name: 'لاعب', aliases: [], facts: { ...salemFacts, nation: 'zz' } }, NOW)).toThrow(/ناقصة/);
    expect(() => upsertPlayer(DEFAULT_CONTENT, { id: 'fb_nobody', name: 'لاعب', aliases: [], facts: salemFacts }, NOW)).toThrow(/غير موجود/);
    expect(() => upsertPlayer(DEFAULT_CONTENT, { name: 'لاعب جديد', aliases: ['ميسي'], facts: salemFacts }, NOW)).toThrow(/ليونيل ميسي/);
    // An everyday item may share a name with a player (they are in different sections).
    expect(() => upsertPlayer(DEFAULT_CONTENT, { name: 'قطة', aliases: [], facts: salemFacts }, NOW)).not.toThrow();
  });

  it('archives and brings back a player', () => {
    const archived = setPlayerDisabled(DEFAULT_CONTENT, 'fb_messi', true);
    expect(archived.items.find((i) => i.id === 'fb_messi')?.disabled).toBe(true);
    // Archived names are free for another player.
    expect(() => upsertPlayer(archived, { name: 'ميسي الصغير', aliases: ['ميسي'], facts: salemFacts }, NOW)).not.toThrow();
    expect(setPlayerDisabled(archived, 'fb_messi', false).items.find((i) => i.id === 'fb_messi')?.disabled).toBeUndefined();
    expect(() => setPlayerDisabled(DEFAULT_CONTENT, 'spoon', true)).toThrow(PlayerError);
  });

  it('saving the content tab keeps the footballers as they are on the server', () => {
    const { pack: server } = upsertPlayer(DEFAULT_CONTENT, { name: 'لاعب جديد', aliases: [], facts: salemFacts }, NOW);
    // The content tab was opened before the player was added, and renames a spoon.
    const fromTab: ContentPack = { ...DEFAULT_CONTENT, items: DEFAULT_CONTENT.items.map((i) => (i.id === 'spoon' ? { ...i, name: 'ملعقة كبيرة' } : i)) };
    const saved = keepServerFootball(fromTab, server);
    expect(saved.items.find((i) => i.id === 'spoon')?.name).toBe('ملعقة كبيرة');
    expect(saved.items.some((i) => i.name === 'لاعب جديد')).toBe(true);
  });

  it('flags playing footballers not checked for six months', () => {
    expect(needsCheck({ ...salemFacts }, NOW)).toBe(true);
    expect(needsCheck({ ...salemFacts, checked: '2026-06' }, NOW)).toBe(false);
    expect(needsCheck({ ...salemFacts, checked: '2026-05' }, NOW)).toBe(true);
    expect(needsCheck({ ...salemFacts, retired: 2025 }, NOW)).toBe(false);
    expect(monthOf(NOW)).toBe('2026-11');
    expect(newPlayerId(() => 0)).toBe('fb_p000000');
  });
});
