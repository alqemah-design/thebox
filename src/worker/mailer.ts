// Sends sign-in codes by email.
// - MAILER=resend: sends through the Resend HTTP API (secret RESEND_API_KEY, var MAIL_FROM).
// - MAILER=console (default): writes the code to the Worker log only (`wrangler tail`), for testing.
import { topicName, type ContactMessage } from '../shared/contact';
/** The Worker variables the mailer reads (a subset of Env). */
export interface MailEnv {
  MAILER?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
}

export interface Mailer {
  /** True when codes really reach players' inboxes. */
  ready: boolean;
  kind: string;
  sendLoginCode(email: string, code: string): Promise<void>;
  /** A short test message from the admin panel. */
  sendTest(email: string): Promise<void>;
  /** The code of a gift the player bought, to pass on. */
  sendGift(email: string, code: string, planName: string): Promise<void>;
  /** The subscription ends soon (`until`: Arabic date text). */
  sendReminder(email: string, until: string, link: string): Promise<void>;
  /** A message from the «راسلنا» page, to the owner's contact address (replies go to the sender). */
  sendContact(to: string, m: ContactMessage, id: number): Promise<void>;
}

/** `message` is safe to show players; `detail` (the provider's answer) is for the admin panel. */
export class MailError extends Error {
  constructor(message: string, readonly detail = '') {
    super(message);
  }
}

/** Mail settings saved from the panel win over the Worker variables. */
export function mailEnvFrom(env: MailEnv, s: { mailProvider: string; mailApiKey: string; mailFrom: string }): MailEnv {
  if (s.mailProvider === 'resend') return { MAILER: 'resend', RESEND_API_KEY: s.mailApiKey, MAIL_FROM: s.mailFrom };
  return env;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const box = (inner: string) => `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7">${inner}</div>`;

export function createMailer(env: MailEnv, fetcher: typeof fetch = fetch): Mailer {
  const kind = (env.MAILER ?? 'console').trim().toLowerCase();
  if (kind === 'resend') {
    const key = env.RESEND_API_KEY ?? '';
    const from = env.MAIL_FROM ?? '';
    const send = async (to: string, subject: string, text: string, html: string, replyTo?: string) => {
      if (!key || !from) {
        console.error('mailer: resend needs an API key and a sender address');
        throw new MailError('تسجيل الدخول غير متاح حالياً، حاول لاحقاً', 'أدخل مفتاح Resend وعنوان المرسل أولاً');
      }
      let res: Response;
      try {
        res = await fetcher('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject, text, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
        });
      } catch (err) {
        console.error('resend unreachable', err);
        throw new MailError('تعذّر إرسال الرمز، حاول بعد قليل', 'تعذّر الوصول لخدمة Resend');
      }
      if (!res.ok) {
        const answer = (await res.text()).slice(0, 300);
        console.error('resend failed', res.status, answer);
        throw new MailError('تعذّر إرسال الرمز، حاول بعد قليل', `Resend ${res.status}: ${answer}`);
      }
    };
    return {
      kind,
      ready: !!key && !!from,
      sendLoginCode: (email, code) =>
        send(
          email,
          `رمز الدخول إلى الصندوق: ${code}`,
          `رمز الدخول إلى لعبة الصندوق: ${code}\n\nالرمز صالح لمدة 10 دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.`,
          box(`<p>رمز الدخول إلى لعبة <b>الصندوق</b>:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;direction:ltr;text-align:right">${code}</p>
<p style="color:#666">الرمز صالح لمدة 10 دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.</p>`),
        ),
      sendTest: (email) =>
        send(email, 'رسالة تجريبية من الصندوق ✅', 'البريد يعمل: رموز الدخول ستصل للاعبين.', box('<p>✅ البريد يعمل: رموز الدخول ستصل للاعبين.</p>')),
      sendGift: (email, code, planName) =>
        send(
          email,
          `🎁 كود هديتك في الصندوق: ${code}`,
          `شكراً لك! هذا كود هدية اشتراك ${planName} في لعبة الصندوق: ${code}\n\nأعطه لمن تريد: يفتح اللعبة، ويسجّل دخوله، ثم يضغط «عندي كود هدية» ويكتبه.`,
          box(`<p>شكراً لك! هذا كود هدية <b>اشتراك ${planName}</b> في لعبة الصندوق:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:3px;direction:ltr;text-align:right">${code}</p>
<p style="color:#666">أعطه لمن تريد: يفتح اللعبة، ويسجّل دخوله، ثم يضغط «عندي كود هدية» ويكتبه.</p>`),
        ),
      sendReminder: (email, until, link) =>
        send(
          email,
          'اشتراكك في الصندوق ينتهي قريباً ⏳',
          `اشتراكك في لعبة الصندوق ينتهي ${until}. جدّده من اللعبة لتستمر في اللعب بكل المزايا${link ? `: ${link}` : '.'}`,
          box(`<p>اشتراكك في لعبة <b>الصندوق</b> ينتهي <b>${until}</b>.</p>
<p>جدّده من اللعبة لتستمر في اللعب بكل المزايا. ما بقي من اشتراكك يُضاف إلى المدة الجديدة.</p>${link ? `
<p><a href="${link}">افتح الصندوق</a></p>` : ''}`),
        ),
      sendContact: (to, m, id) => {
        const who = [m.name, m.email].filter(Boolean).join(' · ') || 'بلا اسم ولا بريد';
        return send(
          to,
          `✉️ رسالة من الصندوق (${topicName(m.topic)}) #${id}`,
          `الموضوع: ${topicName(m.topic)}\nمن: ${who}\n\n${m.message}\n\n${m.email ? 'للرد: اضغط «رد» في بريدك.' : 'لم يكتب المرسل بريداً، فلا يمكن الرد عليه.'}`,
          box(`<p><b>الموضوع:</b> ${escapeHtml(topicName(m.topic))}<br><b>من:</b> ${escapeHtml(who)}</p>
<p style="white-space:pre-wrap;border-right:3px solid #ccc;padding-right:12px">${escapeHtml(m.message)}</p>
<p style="color:#666">${m.email ? 'للرد: اضغط «رد» في بريدك.' : 'لم يكتب المرسل بريداً، فلا يمكن الرد عليه.'} الرسالة محفوظة أيضاً في لوحة التحكم، تبويب «✉️ الرسائل».</p>`),
          m.email || undefined,
        );
      },
    };
  }
  return {
    kind: 'console',
    ready: false,
    async sendLoginCode(email, code) {
      console.log(`[login code] ${email}: ${code}`);
    },
    async sendTest() {
      throw new MailError('البريد غير مربوط', 'اختر Resend وأدخل المفتاح وعنوان المرسل');
    },
    async sendGift(email, code) {
      console.log(`[gift code] ${email}: ${code}`);
    },
    async sendReminder(email, until) {
      console.log(`[renewal reminder] ${email}: ${until}`);
    },
    async sendContact(_to, m, id) {
      console.log(`[contact message] #${id} (${m.topic})`);
    },
  };
}
