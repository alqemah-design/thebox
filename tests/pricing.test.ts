import { describe, expect, it } from 'vitest';
import { compareRows } from '../src/shared/pricing';
import { DEFAULTS, publicTiers, type Settings } from '../src/server/settingsCore';

const all = () => true;
const tiers = (over: Partial<Settings> = {}, playable: (id: string) => boolean = all) => publicTiers({ ...DEFAULTS, ...over }, playable, 12);
const row = (rows: ReturnType<typeof compareRows>, start: string) => rows.find((r) => r.label.includes(start));

describe('subscription page: free against subscriber', () => {
  it('the defaults: free and unlimited for now, every section open', () => {
    const t = tiers();
    expect(t.requireAccount).toBe(false);
    expect(t.sections.map((s) => s.id)).toEqual(['general', 'football', 'artists', 'cities', 'cars', 'brands', 'free']);
    expect(t.sections.every((s) => !s.locked)).toBe(true);
    const rows = compareRows(t);
    expect(row(rows, 'عدد الألعاب')).toEqual({ label: '🎲 عدد الألعاب', free: '3 ألعاب مجاناً', paid: 'بلا حدود' });
    expect(row(rows, 'اللاعبون')).toEqual({ label: '👥 اللاعبون في الغرفة', free: 'حتى 12 لاعباً', paid: 'حتى 12 لاعباً' });
    expect(row(rows, 'التلفزيون')?.free).toBe(true);
  });

  it('follows the owner: two free games, smaller rooms, locked sections and features', () => {
    const t = tiers({
      requireAccount: true, freeGames: 2, freeMaxPlayers: 6, footballPaidOnly: true, presenterPaidOnly: true, cardsPaidOnly: true,
      hardItemsPaidOnly: true, harmonyPaidOnly: true, sections: { cars: { enabled: true, paidOnly: true }, brands: { enabled: false, paidOnly: false } },
    });
    const rows = compareRows(t);
    expect(row(rows, 'عدد الألعاب')?.free).toBe('لعبتان مجاناً');
    expect(row(rows, 'اللاعبون')?.free).toBe('حتى 6 لاعبين');
    for (const label of ['قسم لاعبين', 'قسم سيارات', 'صناديق التناغم', 'كروت القوة', 'الأشياء الصعبة', 'التلفزيون']) {
      expect(row(rows, label), label).toMatchObject({ free: false, paid: true });
    }
    expect(row(rows, 'قسم عام')).toMatchObject({ free: true, paid: true });
    expect(row(rows, 'قسم براندات')).toBeUndefined(); // turned off: not in the lobby, not on the page
  });

  it('leaves out what is off or has no content', () => {
    const t = tiers({ footballEnabled: false, harmonyEnabled: false, cardsEnabled: false, botEnabled: false, freeEnabled: false }, (id) => id !== 'cities');
    expect(t.sections.map((s) => s.id)).toEqual(['general', 'artists', 'cars', 'brands']);
    const labels = compareRows(t).map((r) => r.label).join();
    for (const gone of ['لاعبين', 'عواصم', 'التناغم', 'كروت', 'الروبوت', 'اللعب الحر']) expect(labels).not.toContain(gone);
  });

  it('no free games: the free column says so', () => {
    expect(row(compareRows(tiers({ requireAccount: true, freeGames: 0 })), 'عدد الألعاب')?.free).toBe(false);
  });
});
