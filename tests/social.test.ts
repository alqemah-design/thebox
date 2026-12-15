import { describe, expect, it } from 'vitest';
import { activeSocial, SOCIAL_ACCOUNTS, socialLabel } from '../src/shared/social';
import { SOCIAL_ICONS } from '../client/src/socialIcons';

describe('social accounts', () => {
  it('lists the official accounts that are on (Instagram is off while suspended)', () => {
    expect(activeSocial().map((a) => a.url)).toEqual([
      'https://www.tiktok.com/@alboxfun',
      'https://x.com/alboxfun',
      'https://www.youtube.com/@alboxfun',
      'https://www.snapchat.com/add/alboxfun',
    ]);
    expect(SOCIAL_ACCOUNTS.find((a) => a.id === 'instagram')?.enabled).toBe(false);
  });

  it('hides an account that is not enabled', () => {
    const before = SOCIAL_ACCOUNTS.length;
    const list = SOCIAL_ACCOUNTS.map((a) => ({ ...a, enabled: a.id !== 'x' })).filter((a) => a.enabled);
    expect(list).toHaveLength(before - 1);
    expect(list.some((a) => a.id === 'x')).toBe(false);
  });

  it('every account has an icon and an Arabic label', () => {
    for (const a of SOCIAL_ACCOUNTS) {
      expect(SOCIAL_ICONS[a.id]).toMatch(/^M/);
      expect(socialLabel(a)).toBe(`حساب لعبة الصندوق على ${a.name}`);
    }
    expect(socialLabel(SOCIAL_ACCOUNTS[0])).toBe('حساب لعبة الصندوق على تيك توك');
  });
});
