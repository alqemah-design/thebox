import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountError, AccountStore, CODE_RESEND_MS, CODE_TTL_MS, MAX_CODE_ATTEMPTS } from '../src/server/accounts';

let clock = 1_000_000;
const now = () => clock;
const dirs: string[] = [];
const store = (free = 3) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'acc-'));
  dirs.push(dir);
  return { s: new AccountStore(path.join(dir, 'accounts.json'), free, now), file: path.join(dir, 'accounts.json') };
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const signIn = (s: AccountStore, email = 'Fahad@Example.com') => {
  const { code } = s.requestCode(email);
  return s.verifyCode(email, code);
};

describe('email sign-in', () => {
  it('signs in with the emailed code and remembers the session', () => {
    const { s } = store();
    const { token, account } = signIn(s);
    expect(account).toEqual({ email: 'fahad@example.com', gamesStarted: 0, freeLeft: 3, paid: false });
    expect(s.fromToken(token)?.email).toBe('fahad@example.com');
    expect(s.fromToken('nope')).toBeNull();
  });
  it('rejects bad emails, wrong codes, expired codes and too many attempts', () => {
    const { s } = store();
    expect(() => s.requestCode('not-an-email')).toThrow(AccountError);
    const { code } = s.requestCode('a@b.co');
    expect(() => s.verifyCode('a@b.co', code === '000000' ? '111111' : '000000')).toThrow('الرمز غير صحيح');
    for (let i = 1; i < MAX_CODE_ATTEMPTS; i++) expect(() => s.verifyCode('a@b.co', 'x')).toThrow(AccountError);
    expect(() => s.verifyCode('a@b.co', code)).toThrow('محاولات كثيرة');

    clock += CODE_RESEND_MS;
    const second = s.requestCode('a@b.co');
    clock += CODE_TTL_MS + 1;
    expect(() => s.verifyCode('a@b.co', second.code)).toThrow('انتهت صلاحية');
  });
  it('limits how often a code can be requested', () => {
    const { s } = store();
    s.requestCode('a@b.co');
    expect(() => s.requestCode('a@b.co')).toThrow('انتظر');
  });
  it('keeps accounts and sessions after a restart', () => {
    const { s, file } = store();
    const { token } = signIn(s);
    s.recordGame('fahad@example.com');
    const reloaded = new AccountStore(file, 3, now);
    expect(reloaded.fromToken(token)).toMatchObject({ gamesStarted: 1, freeLeft: 2 });
  });
});

describe('free games and paid access', () => {
  it('allows 3 free games, then requires payment', () => {
    const { s } = store(3);
    signIn(s);
    for (let i = 0; i < 3; i++) s.recordGame('fahad@example.com');
    expect(() => s.recordGame('fahad@example.com')).toThrow(expect.objectContaining({ code: 'payment_required' }));
  });
  it('paid access lifts the limit until it expires', () => {
    const { s } = store(0);
    signIn(s);
    s.grantPaid('fahad@example.com', 30);
    expect(() => s.recordGame('fahad@example.com')).not.toThrow();
    clock += 31 * 24 * 60 * 60 * 1000;
    expect(() => s.assertCanPlay('fahad@example.com')).toThrow(AccountError);
  });
});
