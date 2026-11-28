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
}

export class MailError extends Error {}

export function createMailer(env: MailEnv, fetcher: typeof fetch = fetch): Mailer {
  const kind = (env.MAILER ?? 'console').trim().toLowerCase();
  if (kind === 'resend') {
    const key = env.RESEND_API_KEY ?? '';
    const from = env.MAIL_FROM ?? '';
    return {
      kind,
      ready: !!key && !!from,
      async sendLoginCode(email, code) {
        if (!key || !from) {
          console.error('mailer: MAILER=resend needs the RESEND_API_KEY secret and the MAIL_FROM variable');
          throw new MailError('تسجيل الدخول غير متاح حالياً، حاول لاحقاً');
        }
        const res = await fetcher('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            from,
            to: [email],
            subject: `رمز الدخول إلى الصندوق: ${code}`,
            text: `رمز الدخول إلى لعبة الصندوق: ${code}\n\nالرمز صالح لمدة ١٠ دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.`,
            html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:16px;line-height:1.7">
<p>رمز الدخول إلى لعبة <b>الصندوق</b>:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;direction:ltr;text-align:right">${code}</p>
<p style="color:#666">الرمز صالح لمدة ١٠ دقائق. إذا لم تطلبه فتجاهل هذه الرسالة.</p></div>`,
          }),
        });
        if (!res.ok) {
          console.error('resend failed', res.status, (await res.text()).slice(0, 300));
          throw new MailError('تعذّر إرسال الرمز، حاول بعد قليل');
        }
      },
    };
  }
  return {
    kind: 'console',
    ready: false,
    async sendLoginCode(email, code) {
      console.log(`[login code] ${email}: ${code}`);
    },
  };
}
