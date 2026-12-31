import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountStore } from '../src/server/accounts';
import { DEFAULTS, SettingsError, SettingsStore, envDefaults, harmonyPool, timingsFrom, validate } from '../src/server/settings';
import { lookOf } from '../src/shared/look';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'set-'));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('admin settings', () => {
  it('starts from environment variables', () => {
    expect(envDefaults({ REQUIRE_ACCOUNT: 'true', FREE_GAMES: '5' })).toMatchObject({ requireAccount: true, freeGames: 5 });
  });
  it('accepts a contact email or empty, rejects junk', () => {
    expect(validate({ contactEmail: ' Support@AlBox.fun ' }, DEFAULTS).contactEmail).toBe('support@albox.fun');
    expect(validate({ contactEmail: '' }, DEFAULTS).contactEmail).toBe('');
    expect(() => validate({ contactEmail: 'not-an-email' }, DEFAULTS)).toThrow(SettingsError);
  });

  it('validates every field and ignores unknown keys', () => {
    const next = validate({ freeGames: 10, freeMaxPlayers: 4, priceLabel: ' 19 ريال ', paymentUrl: 'https://pay.example.com/x', hacker: 1 }, DEFAULTS);
    expect(next).toMatchObject({ freeGames: 10, freeMaxPlayers: 4, priceLabel: '19 ريال', paymentUrl: 'https://pay.example.com/x' });
    expect(next).not.toHaveProperty('hacker');
    expect(() => validate({ freeGames: -1 }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ freeGames: 2.5 }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ freeMaxPlayers: 13 }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ freeMaxPlayers: 12 }, DEFAULTS).freeMaxPlayers).toBe(12);
    expect(() => validate({ paymentUrl: 'javascript:alert(1)' }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ paymentUrl: 'http://insecure.example.com' }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ announcement: 'x'.repeat(201) }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ requireAccount: 'yes' }, DEFAULTS).requireAccount).toBe(false); // only real booleans
  });
  it('payment key: kept when blank or masked, removed with null', () => {
    let s = validate({ paymentSecretKey: 'sk_live_REALKEY1234' }, DEFAULTS);
    expect(s.paymentSecretKey).toBe('sk_live_REALKEY1234');
    s = validate({ paymentSecretKey: 'sk_live_••••1234' }, s);
    expect(s.paymentSecretKey).toBe('sk_live_REALKEY1234');
    s = validate({ paymentSecretKey: '' }, s);
    expect(s.paymentSecretKey).toBe('sk_live_REALKEY1234');
    expect(validate({ paymentSecretKey: null }, s).paymentSecretKey).toBe('');
  });
  it('price follows the currency\'s decimals and site url must be https', () => {
    expect(validate({ price: 19.5 }, DEFAULTS).priceMinor).toBe(1950);
    expect(validate({ currency: 'KWD', price: 2 }, DEFAULTS).priceMinor).toBe(2000);
    expect(() => validate({ siteUrl: 'http://x.com' }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ siteUrl: 'https://x.com/path' }, DEFAULTS).siteUrl).toBe('https://x.com');
  });
  it('payment settings survive a restart (price, currency, key)', () => {
    const file = path.join(tmp(), 'settings.json');
    new SettingsStore(file, DEFAULTS).update({ paymentProvider: 'moyasar', paymentSecretKey: 'sk_test_abc1234', currency: 'KWD', price: 4.5 });
    expect(new SettingsStore(file, DEFAULTS).get()).toMatchObject({ paymentProvider: 'moyasar', paymentSecretKey: 'sk_test_abc1234', currency: 'KWD', priceMinor: 4500 });
  });
  it('saves and survives a restart', () => {
    const file = path.join(tmp(), 'settings.json');
    new SettingsStore(file, DEFAULTS).update({ freeGames: 7, maintenance: true });
    expect(new SettingsStore(file, DEFAULTS).get()).toMatchObject({ freeGames: 7, maintenance: true });
  });
});

describe('accounts follow the live settings', () => {
  it('free games change immediately for everyone', () => {
    let free = 3;
    const s = new AccountStore(null, () => free);
    const { code } = s.requestCode('a@b.co');
    s.verifyCode('a@b.co', code);
    s.recordGame('a@b.co');
    expect(s.view('a@b.co').freeLeft).toBe(2);
    free = 1;
    expect(s.view('a@b.co').freeLeft).toBe(0);
    expect(() => s.recordGame('a@b.co')).toThrow();
    expect(s.summary()).toMatchObject({ accounts: 1, paid: 0, exhausted: 1, gamesStarted: 1 });
  });
  it('grant, list and revoke', () => {
    const s = new AccountStore(null, 3);
    s.grantPaid('new@b.co', 30);
    expect(s.isPaid('new@b.co')).toBe(true);
    expect(s.list('new')[0]).toMatchObject({ email: 'new@b.co', paid: true });
    s.revokePaid('new@b.co');
    expect(s.isPaid('new@b.co')).toBe(false);
    expect(() => s.revokePaid('nobody@b.co')).toThrow();
  });
});

describe('the reading pause after the answers and the single-box suggestions', () => {
  it('the reading pause is 5 to 45 seconds; the guess time keeps its 10 to 180', async () => {
    const { timingsFrom } = await import('../src/server/settingsCore');
    expect(DEFAULTS.revealSeconds).toBe(5);
    expect(validate({ revealSeconds: 5 }, DEFAULTS).revealSeconds).toBe(5);
    expect(validate({ revealSeconds: 45 }, DEFAULTS).revealSeconds).toBe(45);
    expect(() => validate({ revealSeconds: 4 }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ revealSeconds: 46 }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ guessSeconds: 10 }, DEFAULTS).guessSeconds).toBe(10);
    expect(validate({ guessSeconds: 180 }, DEFAULTS).guessSeconds).toBe(180);
    expect(() => validate({ guessSeconds: 5 }, DEFAULTS)).toThrow(SettingsError);
    const t = timingsFrom({ ...DEFAULTS, guessSeconds: 120, revealSeconds: 20 });
    expect(t.guessMs).toBe(120_000);
    expect(t.revealMs).toBe(20_000);
    // A saved file from before this setting has none: the pause is the minimum.
    const { revealSeconds: _gone, ...old } = DEFAULTS;
    expect(timingsFrom(old as typeof DEFAULTS).revealMs).toBe(5_000);
  });

  it('suggestions in «تحدي الصندوق الواحد» have their own switch', () => {
    expect(DEFAULTS.challengeSuggestions).toBe(true);
    const off = validate({ challengeSuggestions: false }, DEFAULTS);
    expect(off.challengeSuggestions).toBe(false);
    expect(off.guessSuggestions).toBe(true);
  });
});

describe('the look and the computer player', () => {
  it('start as before: no season, a dark TV, the computer player on', () => {
    expect(DEFAULTS.season).toBe('none');
    expect(DEFAULTS.tvMode).toBe('dark');
    expect(DEFAULTS.botEnabled).toBe(true);
  });
  it('take only the known seasons and TV modes', () => {
    for (const season of ['ramadan', 'eid', 'national', 'summer', 'festive', 'none'] as const) expect(validate({ season }, DEFAULTS).season).toBe(season);
    expect(() => validate({ season: 'xmas' }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ tvMode: 'light' }, DEFAULTS).tvMode).toBe('light');
    expect(validate({ tvMode: 'auto' }, DEFAULTS).tvMode).toBe('auto');
    expect(() => validate({ tvMode: 'blue' }, DEFAULTS)).toThrow(SettingsError);
    expect(validate({ botEnabled: false }, DEFAULTS).botEnabled).toBe(false);
  });
  it('the base theme: classic by default, lagoon, emerald or najd by choice, nothing else; sent with the look', () => {
    expect(DEFAULTS.theme).toBe('classic');
    expect(validate({ theme: 'lagoon' }, DEFAULTS).theme).toBe('lagoon');
    expect(validate({ theme: 'emerald' }, DEFAULTS).theme).toBe('emerald');
    expect(validate({ theme: 'najd' }, DEFAULTS).theme).toBe('najd');
    expect(() => validate({ theme: 'pink' }, DEFAULTS)).toThrow(SettingsError);
    expect(lookOf({ theme: 'lagoon' }).theme).toBe('lagoon');
    expect(lookOf({}).theme).toBe('classic');
    // A season, while on, is sent too: the devices let it dress the game instead of the base theme.
    expect(lookOf({ theme: 'lagoon', season: 'eid' })).toMatchObject({ theme: 'lagoon', season: 'eid' });
  });
  it('settings saved before they existed get the defaults', () => {
    const { season, theme, tvMode, botEnabled, ...old } = DEFAULTS;
    const loaded = validate(old as Record<string, unknown>, DEFAULTS);
    expect([loaded.season, loaded.theme, loaded.tvMode, loaded.botEnabled]).toEqual([season, theme, tvMode, botEnabled]);
  });
});

describe('the background music', () => {
  it('starts allowed at 40%', () => {
    expect([DEFAULTS.music, DEFAULTS.musicVolume]).toEqual([true, 40]);
  });
  it('can be turned off, and its volume stays within 5–100', () => {
    expect(validate({ music: false }, DEFAULTS).music).toBe(false);
    expect(validate({ musicVolume: 75 }, DEFAULTS).musicVolume).toBe(75);
    expect(() => validate({ musicVolume: 0 }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ musicVolume: 120 }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ musicVolume: 33.5 }, DEFAULTS)).toThrow(SettingsError);
  });
  it('is sent with the look, with the defaults for settings saved before it existed', () => {
    const { music, musicVolume, ...old } = DEFAULTS;
    expect(lookOf(old)).toMatchObject({ music: true, musicVolume: 40 });
    expect(lookOf({ ...DEFAULTS, music: false, musicVolume: 70 })).toMatchObject({ season: 'none', tvMode: 'dark', music: false, musicVolume: 70 });
    expect(lookOf({ musicVolume: 999 }).musicVolume).toBe(100);
    void music; void musicVolume;
  });
});

describe('«صناديق التناغم» settings', () => {
  it('start free and on, 30 seconds a box, the game\'s own categories', () => {
    expect([DEFAULTS.harmonyEnabled, DEFAULTS.harmonyPaidOnly, DEFAULTS.harmonySeconds, DEFAULTS.harmonyCategories]).toEqual([true, false, 30, null]);
    expect(timingsFrom(DEFAULTS).harmonyWriteMs).toBe(30_000);
  });
  it('a box stays open 15–45 seconds', () => {
    expect(validate({ harmonySeconds: 20 }, DEFAULTS).harmonySeconds).toBe(20);
    expect(timingsFrom({ ...DEFAULTS, harmonySeconds: 45 }).harmonyWriteMs).toBe(45_000);
    expect(() => validate({ harmonySeconds: 10 }, DEFAULTS)).toThrow(SettingsError);
    expect(() => validate({ harmonySeconds: 60 }, DEFAULTS)).toThrow(SettingsError);
  });
  it('the owner\'s categories: one per line, cleaned, no repeats, 10 to 200', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `فئة ${i + 1}`);
    expect(validate({ harmonyCategories: ['  وجبة  ', 'وجبة', ...ten].join('\n') }, DEFAULTS).harmonyCategories).toEqual(['وجبة', ...ten]);
    expect(validate({ harmonyCategories: ten }, DEFAULTS).harmonyCategories).toEqual(ten);
    expect(validate({ harmonyCategories: null }, DEFAULTS).harmonyCategories).toBeNull();
    expect(() => validate({ harmonyCategories: ten.slice(0, 9) }, DEFAULTS)).toThrow('10 على الأقل');
    expect(() => validate({ harmonyCategories: [...ten, 'ا'.repeat(25)] }, DEFAULTS)).toThrow('فئة طويلة');
    expect(() => validate({ harmonyCategories: Array.from({ length: 201 }, (_, i) => `ف${i}`) }, DEFAULTS)).toThrow('200');
    expect(harmonyPool(DEFAULTS)).toEqual([]);
    expect(harmonyPool({ harmonyCategories: ten })).toEqual(ten);
  });
  it('settings saved before harmony existed: on, free, 30 seconds', () => {
    const { harmonyEnabled, harmonyPaidOnly, harmonySeconds, harmonyCategories, ...old } = DEFAULTS;
    const loaded = validate(old as Record<string, unknown>, DEFAULTS);
    expect([loaded.harmonyEnabled, loaded.harmonyPaidOnly, loaded.harmonySeconds, loaded.harmonyCategories]).toEqual([harmonyEnabled, harmonyPaidOnly, harmonySeconds, harmonyCategories]);
    expect(timingsFrom(old as typeof DEFAULTS).harmonyWriteMs).toBe(30_000);
  });
});
