// Technical settings read from environment variables. Business settings (prices, free games,
// limits) live in settings.ts and are changed from the admin panel.

export const config = {
  /** Where accounts are saved (JSON file). Use a persistent disk in production. */
  accountsFile: process.env.ACCOUNTS_FILE ?? 'data/accounts.json',
  /** Where payment orders are saved. */
  ordersFile: process.env.ORDERS_FILE ?? 'data/orders.json',
  /** Where admin-panel settings are saved. */
  settingsFile: process.env.SETTINGS_FILE ?? 'data/settings.json',
  /** How login codes are sent: "console" (printed in the server log, for testing) until an email provider is added. */
  mailer: process.env.MAILER ?? 'console',
  /** Password for the admin panel at /admin. When empty, the admin panel is switched off. */
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
};
