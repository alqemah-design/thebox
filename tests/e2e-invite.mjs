// A player who closed the app while still in room A (no «خروج») then opens an invite to room B:
// they must land on B's invite page, not back in A, and their seat in A must be given up.
import { createRequire } from 'node:module';
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const step = (m) => console.log('✓', m);
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });

// Room A: a host over the socket, our player joins through the page.
const hostA = new Client();
hostA.st = null; hostA.on('state:update', (s) => (hostA.st = s));
const { code: A } = await hostA.call('room:create', { name: 'مضيف أ', avatar: 'box01' });
let p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(`${URL_BASE}/?room=${A}`);
await p.getByLabel('اسمك').fill('ريم');
await p.getByRole('button', { name: 'دخول' }).click();
await p.getByText('غرفة الانتظار').waitFor();
await p.close(); // closes the app without pressing «خروج»: the session stays saved
step('player joined room A and closed the app without leaving');

// Reopening the plain site still brings them back to A (normal reconnect).
p = await ctx.newPage();
await p.goto(URL_BASE);
await p.getByText('غرفة الانتظار').waitFor();
await p.getByTestId('room-code').getByText(A).waitFor();
await p.close();
step('reopening the app without an invite returns to room A (reconnect still works)');

// Room B invite wins.
const hostB = new Client();
const { code: B } = await hostB.call('room:create', { name: 'مضيف ب', avatar: 'box02' });
p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(`${URL_BASE}/?room=${B}`);
await p.getByText('أنت مدعو للعب').waitFor();
await sleep(1500);
if (await p.getByText('غرفة الانتظار').count()) throw new Error('went back to the old room instead of the invite');
await p.getByRole('button', { name: 'دخول' }).click();
await p.getByText('غرفة الانتظار').waitFor();
await p.getByTestId('room-code').getByText(B).waitFor();
step('opening an invite to room B shows B\'s invite page and joins B');

// The old seat in A was given up.
await sleep(800);
const inA = hostA.st.players.filter((x) => !x.left).map((x) => x.name);
if (inA.includes('ريم')) throw new Error(`player still seated in room A: ${inA}`);
step('the player\'s seat in room A was given up');

await browser.close();
hostA.ws?.close(); hostB.ws?.close();
if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
console.log('E2E invite passed');
process.exit(0);
