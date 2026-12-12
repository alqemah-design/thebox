// The «راسلنا» form (/contact): its topics and limits, shared by the page and the Worker.
// The owner's contact address is never sent to the browser: the Worker stores each message and
// forwards it by email.

export const CONTACT_TOPICS = [
  ['idea', 'اقتراح أو فكرة'],
  ['problem', 'مشكلة في اللعبة'],
  ['payment', 'الاشتراك والدفع'],
  ['delete', 'حذف حسابي وبياناتي'],
  ['other', 'موضوع آخر'],
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number][0];

export const CONTACT_LIMITS = { name: 60, email: 254, messageMin: 10, messageMax: 2000 } as const;

export interface ContactMessage {
  topic: ContactTopic;
  name: string;
  email: string;
  message: string;
}

/** `message` is safe to show the sender. */
export class ContactError extends Error {}

const oneLine = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The form's fields, checked and trimmed. Throws ContactError with a reason the sender can fix. */
export function readContact(p: Record<string, unknown>): ContactMessage {
  const topic = CONTACT_TOPICS.find(([id]) => id === p.topic)?.[0] ?? 'other';
  const name = oneLine(p.name, CONTACT_LIMITS.name);
  const email = oneLine(p.email, CONTACT_LIMITS.email).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new ContactError('البريد غير صحيح. اكتبه كاملاً أو اتركه فارغاً');
  // Keep line breaks, drop other control characters.
  const message = String(p.message ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if ([...message].length < CONTACT_LIMITS.messageMin) throw new ContactError('اكتب رسالتك (١٠ أحرف على الأقل)');
  if ([...message].length > CONTACT_LIMITS.messageMax) throw new ContactError('الرسالة طويلة: ٢٠٠٠ حرف كحد أقصى');
  return { topic, name, email, message };
}

export const topicName = (id: string) => CONTACT_TOPICS.find(([t]) => t === id)?.[1] ?? id;
