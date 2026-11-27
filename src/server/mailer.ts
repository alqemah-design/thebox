// Sends login codes. Only a console mailer exists for now: the code is printed in the server log.
// To go live, add a sender here for an email provider and select it with MAILER=<name>.

export interface Mailer {
  sendLoginCode(email: string, code: string): Promise<void>;
}

const consoleMailer: Mailer = {
  async sendLoginCode(email, code) {
    console.log(`[login code] ${email}: ${code}`);
  },
};

export function createMailer(kind: string): Mailer {
  if (kind === 'console') return consoleMailer;
  throw new Error(`Unknown MAILER "${kind}". Only "console" is available until an email provider is added.`);
}
