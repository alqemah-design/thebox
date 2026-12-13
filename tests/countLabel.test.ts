import { describe, expect, it } from 'vitest';
import { countLabel, nounFor } from '../src/shared/countLabel';

describe('countLabel', () => {
  it('writes the forms the owner chose', () => {
    expect(countLabel(1, 'لاعب')).toBe('لاعب واحد');
    expect(countLabel(2, 'لاعب')).toBe('لاعبان');
    expect(countLabel(3, 'لاعب')).toBe('3 لاعبين');
    expect(countLabel(10, 'لاعب')).toBe('10 لاعبين');
    expect(countLabel(11, 'لاعب')).toBe('11 لاعباً');
    expect(countLabel(99, 'لاعب')).toBe('99 لاعباً');
    expect(countLabel(100, 'لاعب')).toBe('100 لاعب');
  });

  it('follows the last two digits past a hundred', () => {
    expect(countLabel(101, 'سؤال')).toBe('101 سؤال');
    expect(countLabel(102, 'سؤال')).toBe('102 سؤال');
    expect(countLabel(105, 'سؤال')).toBe('105 أسئلة');
    expect(countLabel(1319, 'شيء')).toBe('1319 شيئاً');
    expect(countLabel(1300, 'شيء')).toBe('1300 شيء');
  });

  it('handles feminine nouns', () => {
    expect(countLabel(1, 'جولة')).toBe('جولة واحدة');
    expect(countLabel(2, 'جولة')).toBe('جولتان');
    expect(countLabel(5, 'جولة')).toBe('5 جولات');
    expect(countLabel(11, 'جولة')).toBe('11 جولة');
  });

  it('writes the dual after a preposition or as an object', () => {
    expect(countLabel(2, 'لاعب', { oblique: true })).toBe('لاعبَين');
    expect(countLabel(2, 'شاشة', { oblique: true })).toBe('شاشتَين');
    expect(countLabel(3, 'لاعب', { oblique: true })).toBe('3 لاعبين');
  });

  it('only uses Latin digits', () => {
    for (const n of [0, 3, 12, 250, 1999]) expect(countLabel(n, 'نقطة')).toMatch(/^[0-9]+ /);
  });

  it('gives the bare noun for a number shown elsewhere', () => {
    expect(nounFor(4, 'صندوق')).toBe('صناديق');
    expect(nounFor(30, 'ثانية')).toBe('ثانية');
    expect(nounFor(0, 'لاعب')).toBe('لاعب');
  });
});
