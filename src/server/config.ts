// Settings read from environment variables. Everything here can be changed on the host without code changes.

const flag = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').toLowerCase());

export const config = {
  /**
   * When true, creating a room needs an account (email + one-time code), each account gets
   * FREE_GAMES free games, and after that starting a game needs a paid account.
   * Off by default: anyone can create rooms for free.
   */
  requireAccount: flag(process.env.REQUIRE_ACCOUNT),
  freeGames: Math.max(0, Number(process.env.FREE_GAMES ?? 3)),
  /** Page where a player pays / subscribes. Shown on the paywall when set. */
  paymentUrl: process.env.PAYMENT_URL ?? '',
  /** Where accounts are saved (JSON file). Use a persistent disk in production. */
  accountsFile: process.env.ACCOUNTS_FILE ?? 'data/accounts.json',
  /** How login codes are sent: "console" (printed in the server log, for testing) until an email provider is added. */
  mailer: process.env.MAILER ?? 'console',
};

/** What the browser is allowed to know about the settings. */
export const publicConfig = () => ({
  requireAccount: config.requireAccount,
  freeGames: config.freeGames,
  paymentUrl: config.paymentUrl,
});
