// Sends sign-in codes by email.
// - MAILER=resend: sends through the Resend HTTP API (secret RESEND_API_KEY, var MAIL_FROM).
// - MAILER=console (default): writes the code to the Worker log only (`wrangler tail`), for testing.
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

const box = (inner: string) => `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7">${inner}</div>`;

export function createMailer(env: MailEnv, fetcher: typeof fetch = fetch): Mailer {
  const kind = (env.MAILER ?? 'console').trim().toLowerCase();
  if (kind === 'resend') {
    const key = env.RESEND_API_KEY ?? '';
    const from = env.MAIL_FROM ?? '';
    const send = async (to: string, subject: string, text: string, html: string) => {
      if (!key || !from) {
        console.error('mailer: resend needs an API key and a sender address');
        throw new MailError('تسجيل الدخول غير متاح حالياً، حاول لاحقاً', 'أدخل مفتاح Resend وعنوان المرسل أولاً');
      }
      let res: Response;
      try {
        res = await fetcher('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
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
          `رمز الدخول إلى لعبة الصندوق: ${code}\n\nالرمز صالح لمدة ١٠ دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.`,
          box(`<p>رمز الدخول إلى لعبة <b>الصندوق</b>:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;direction:ltr;text-align:right">${code}</p>
<p style="color:#666">الرمز صالح لمدة ١٠ دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.</p>`),
        ),
      sendTest: (email) =>
        send(email, 'رسالة تجريبية من الصندوق ✅', 'البريد يعمل: رموز الدخول ستصل للاعبين.', box('<p>✅ البريد يعمل: رموز الدخول ستصل للاعبين.</p>')),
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
  };
}
