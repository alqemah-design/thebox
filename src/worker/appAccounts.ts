// Phone app accounts: each account's anonymous id at RevenueCat, and deleting an account with its data.
// No Worker-only types here, so the unit tests run it on SQLite (tests/app.test.ts).

interface Db {
  prepare(sql: string): { bind(...v: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> } };
  batch(list: unknown[]): Promise<unknown>;
}

function randomHex(bytes: number) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Each account's id at RevenueCat: random, made on first use, so the stores never see an email. */
export class D1AppUsers {
  constructor(private db: Db, private now: () => number = Date.now) {}

  async idFor(email: string): Promise<string> {
    const found = await this.db.prepare('SELECT id FROM app_users WHERE email = ?').bind(email).first<{ id: string }>();
    if (found) return found.id;
    const id = `u_${randomHex(12)}`;
    await this.db.prepare('INSERT OR IGNORE INTO app_users (id, email, created_at) VALUES (?, ?, ?)').bind(id, email, this.now()).run();
    // Two first requests at once: both read back the one that was kept.
    return (await this.db.prepare('SELECT id FROM app_users WHERE email = ?').bind(email).first<{ id: string }>())?.id ?? id;
  }

  async emailFor(id: string): Promise<string | null> {
    return (await this.db.prepare('SELECT email FROM app_users WHERE id = ?').bind(id).first<{ email: string }>())?.email ?? null;
  }
}

/**
 * Delete an account and what is kept about it: sign-in sessions and codes, sections bought, reminders,
 * its RevenueCat id. Payment records are kept for the accounts (tax law) without the email.
 */
export async function deleteAccount(db: Db, email: string): Promise<void> {
  const gone = `deleted-${randomHex(8)}`;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE email = ?').bind(email),
    db.prepare('DELETE FROM login_codes WHERE email = ?').bind(email),
    db.prepare('DELETE FROM account_packs WHERE email = ?').bind(email),
    db.prepare('DELETE FROM account_reminders WHERE email = ?').bind(email),
    db.prepare('DELETE FROM app_users WHERE email = ?').bind(email),
    db.prepare('UPDATE orders SET email = ? WHERE email = ?').bind(gone, email),
    db.prepare('UPDATE gift_codes SET buyer_email = ? WHERE buyer_email = ?').bind(gone, email),
    db.prepare('UPDATE gift_codes SET redeemed_by = ? WHERE redeemed_by = ?').bind(gone, email),
    db.prepare('DELETE FROM accounts WHERE email = ?').bind(email),
  ]);
}

