import { describe, expect, it } from 'vitest';
import { activeSeason, seasonOn, upcomingSeasons } from '../src/shared/look';
import { DEFAULTS, validate } from '../src/server/settingsCore';

// Noon UTC (3 pm in Riyadh) on a Gregorian day.
const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 12);

describe('automatic themes by date (Umm al-Qura, Saudi time)', () => {
  it('knows Ramadan, both Eids, the national day and summer', () => {
    expect(seasonOn(at(2027, 2, 8))).toBe('ramadan'); // 1 Ramadan 1448
    expect(seasonOn(at(2027, 3, 8))).toBe('ramadan'); // 30 Ramadan
    expect(seasonOn(at(2027, 3, 9))).toBe('eid'); // 1 Shawwal
    expect(seasonOn(at(2027, 3, 11))).toBe('eid'); // 3 Shawwal
    expect(seasonOn(at(2027, 3, 12))).toBeNull();
    expect(seasonOn(at(2027, 5, 15))).toBe('eid'); // 9 Dhu al-Hijjah, the day of Arafah
    expect(seasonOn(at(2027, 5, 19))).toBe('eid'); // 13 Dhu al-Hijjah
    expect(seasonOn(at(2027, 5, 20))).toBeNull();
    expect(seasonOn(at(2027, 9, 23))).toBe('national');
    expect(seasonOn(at(2027, 9, 25))).toBeNull();
    expect(seasonOn(at(2027, 7, 15))).toBe('summer');
    expect(seasonOn(at(2026, 12, 12))).toBeNull();
  });
  it('the day turns at midnight in Riyadh, not in London', () => {
    // 7 Feb 2027 at 21:30 UTC is already 8 Feb (1 Ramadan) at 00:30 in Riyadh.
    expect(seasonOn(Date.UTC(2027, 1, 7, 21, 30))).toBe('ramadan');
    expect(seasonOn(Date.UTC(2027, 1, 7, 20, 30))).toBeNull();
  });
  it('the owner\'s choice, unless automatic is on', () => {
    expect(activeSeason({ season: 'festive' }, at(2027, 2, 10))).toBe('festive');
    expect(activeSeason({ season: 'festive', seasonAuto: true }, at(2027, 2, 10))).toBe('ramadan');
    expect(activeSeason({ season: 'festive', seasonAuto: true }, at(2026, 12, 12))).toBe('none');
    expect(activeSeason({}, at(2027, 2, 10))).toBe('none');
  });
  it('lists the next occasions with their first and last days', () => {
    const next = upcomingSeasons(at(2026, 12, 12)).slice(0, 4);
    const day = (t: number) => new Date(t).toISOString().slice(0, 10);
    expect(next.map((x) => [x.season, day(x.from), day(x.to)])).toEqual([
      ['ramadan', '2027-02-08', '2027-03-08'],
      ['eid', '2027-03-09', '2027-03-11'],
      ['eid', '2027-05-15', '2027-05-19'],
      ['summer', '2027-07-01', '2027-08-31'],
    ]);
  });
  it('a setting off by default, kept by old saved settings', () => {
    expect(DEFAULTS.seasonAuto).toBe(false);
    expect(validate({ seasonAuto: true }, DEFAULTS).seasonAuto).toBe(true);
    const { seasonAuto, ...old } = DEFAULTS;
    expect(validate(old as Record<string, unknown>, DEFAULTS).seasonAuto).toBe(seasonAuto);
  });
});
