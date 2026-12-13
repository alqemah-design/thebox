import { describe, expect, it, vi } from 'vitest';
import { ContactError, readContact, topicName } from '../src/shared/contact';
import { createMailer } from '../src/worker/mailer';

describe('contact form («راسلنا»)', () => {
  it('keeps the fields, trimmed, with a known topic', () => {
    const m = readContact({ topic: 'payment', name: '  أبو  فهد ', email: ' Fahad@Example.COM ', message: '  سؤال عن الاشتراك الشهري\r\nوشكراً  ' });
    expect(m).toEqual({ topic: 'payment', name: 'أبو فهد', email: 'fahad@example.com', message: 'سؤال عن الاشتراك الشهري\nوشكراً' });
  });

  it('name and email are optional; an unknown topic becomes «other»', () => {
    const m = readContact({ topic: 'spam', message: 'اقتراح: قسم للأفلام' });
    expect(m).toMatchObject({ topic: 'other', name: '', email: '' });
    expect(topicName('delete')).toBe('حذف حسابي وبياناتي');
  });

  it('refuses a short or long message and a wrong email', () => {
    expect(() => readContact({ message: 'قصير' })).toThrow(ContactError);
    expect(() => readContact({ message: 'ا'.repeat(2001) })).toThrow(ContactError);
    expect(() => readContact({ email: 'not-an-email', message: 'رسالة طويلة بما يكفي' })).toThrow(ContactError);
    expect(readContact({ message: 'ا'.repeat(2000) }).message).toHaveLength(2000);
  });

  it('drops control characters and long runs of empty lines; cuts long names', () => {
    const m = readContact({ name: 'ن'.repeat(80) + '\u0007', message: 'سطر\u0000أول\n\n\n\n\nسطر ثانٍ' });
    expect([...m.name]).toHaveLength(60);
    expect(m.message).toBe('سطر أول\n\nسطر ثانٍ');
  });

  it('forwards to the owner with the sender as reply-to, and escapes the text', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }));
    const mailer = createMailer({ MAILER: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'Box <no-reply@albox.fun>' }, fetcher as unknown as typeof fetch);
    await mailer.sendContact('owner@albox.fun', { topic: 'problem', name: 'سارة', email: 'sara@example.com', message: 'الزر <b>لا يعمل</b> & الشاشة' }, 7);
    const body = JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.to).toEqual(['owner@albox.fun']);
    expect(body.reply_to).toBe('sara@example.com');
    expect(body.subject).toContain('#7');
    expect(body.subject).toContain('مشكلة في اللعبة');
    expect(body.html).toContain('&lt;b&gt;لا يعمل&lt;/b&gt; &amp; الشاشة');
    expect(body.html).not.toContain('<b>لا يعمل</b>');
    expect(body.text).toContain('الزر <b>لا يعمل</b>');
  });

  it('without the sender email there is no reply-to', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }));
    const mailer = createMailer({ MAILER: 'resend', RESEND_API_KEY: 'k', MAIL_FROM: 'f@x.co' }, fetcher as unknown as typeof fetch);
    await mailer.sendContact('owner@albox.fun', { topic: 'idea', name: '', email: '', message: 'اقتراح جميل جداً' }, 1);
    const body = JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.reply_to).toBeUndefined();
    expect(body.text).toContain('لا يمكن الرد');
  });
});
