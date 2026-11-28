import { describe, expect, it, vi } from 'vitest';
import { createMailer, mailEnvFrom, MailError, type MailEnv } from '../src/worker/mailer';

const env = (vars: MailEnv) => vars;

describe('mailer', () => {
  it('console mailer is the default and is not ready for real players', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const m = createMailer(env({}));
    expect(m.kind).toBe('console');
    expect(m.ready).toBe(false);
    await m.sendLoginCode('a@b.co', '123456');
    expect(log).toHaveBeenCalledWith('[login code] a@b.co: 123456');
    log.mockRestore();
  });

  it('resend mailer sends the code with the key and sender', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }));
    const m = createMailer(env({ MAILER: 'resend', RESEND_API_KEY: 're_x', MAIL_FROM: 'Box <no-reply@albox.fun>' }), fetcher as unknown as typeof fetch);
    expect(m.ready).toBe(true);
    await m.sendLoginCode('a@b.co', '654321');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer re_x');
    const body = JSON.parse(String(init.body));
    expect(body.to).toEqual(['a@b.co']);
    expect(body.from).toBe('Box <no-reply@albox.fun>');
    expect(body.text).toContain('654321');
  });

  it('resend mailer reports missing configuration and provider failures', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(createMailer(env({ MAILER: 'resend' })).ready).toBe(false);
    await expect(createMailer(env({ MAILER: 'resend' })).sendLoginCode('a@b.co', '1')).rejects.toBeInstanceOf(MailError);
    const failing = vi.fn(async () => new Response('bad', { status: 422 }));
    const m = createMailer(env({ MAILER: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'f@x.co' }), failing as unknown as typeof fetch);
    await expect(m.sendLoginCode('a@b.co', '1')).rejects.toBeInstanceOf(MailError);
    const offline = vi.fn(async () => { throw new TypeError('network'); });
    const m2 = createMailer(env({ MAILER: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'f@x.co' }), offline as unknown as typeof fetch);
    await expect(m2.sendTest('a@b.co')).rejects.toBeInstanceOf(MailError);
    err.mockRestore();
  });

  it('settings saved in the panel win over the Worker variables', () => {
    const fromEnv = { MAILER: 'console' };
    expect(mailEnvFrom(fromEnv, { mailProvider: 'none', mailApiKey: '', mailFrom: '' })).toBe(fromEnv);
    expect(createMailer(mailEnvFrom(fromEnv, { mailProvider: 'resend', mailApiKey: 're_1', mailFrom: 'a@b.co' })).ready).toBe(true);
  });
});
