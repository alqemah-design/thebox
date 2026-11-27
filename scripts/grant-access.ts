// Gives an account paid access by hand, until the payment provider is connected.
// Usage: npx tsx scripts/grant-access.ts someone@example.com 30
import path from 'node:path';
import { AccountStore } from '../src/server/accounts';
import { config } from '../src/server/config';

const [email, days = '30'] = process.argv.slice(2);
if (!email) {
  console.error('Usage: npx tsx scripts/grant-access.ts <email> [days]');
  process.exit(1);
}
const store = new AccountStore(path.resolve(config.accountsFile), config.freeGames);
const view = store.grantPaid(email, Number(days));
console.log(`${view.email}: paid access for ${days} days`, view);
