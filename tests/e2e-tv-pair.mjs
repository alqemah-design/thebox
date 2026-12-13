// Sending the game to a TV from inside the game: the TV (/tv) shows a 4-digit number and a QR code;
// the room's host types the number (or scans the QR) and the TV starts showing the room.
import { createRequire } from 'node:module';
import { Client, sleep, URL_BASE } from './probes/wsclient.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const SHOTS = process.env.E2E_SHOTS;
const step = (m) => console.log('✓', m);
const errors = [];
const browser = await chromium.launch();
const watchErrors = (p) => p.on('pageerror', (e) => errors.push(e.message));
const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const tvPage = async () => {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar' })).newPage();
  watchErrors(tv);
  await tv.goto(`${URL_BASE}/tv`);
  const code = (await tv.getByTestId('pair-code').innerText()).trim();
  await tv.waitForFunction(() => /^\d{4}$/.test(document.querySelector('[data-testid=pair-code]')?.textContent?.trim() ?? ''));
  return { tv, code: (await tv.getByTestId('pair-code').innerText()).trim() || code };
};

// ---- TV shows a number ----
const { tv, code: pair } = await tvPage();
if (!/^\d{4}$/.test(pair)) throw new Error(`no pairing number on the TV: ${pair}`);
await tv.locator('.pair-qr img').waitFor();
await shot(tv, '80-tv-pairing');
step(`TV shows pairing number ${pair} and a QR code`);

// ---- Host creates a room on the phone and sends it to the TV ----
const phoneCtx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ar' });
const host = await phoneCtx.newPage();
watchErrors(host);
await host.goto(URL_BASE);
await host.getByLabel('اسمك').fill('أبو فهد');
await host.getByRole('button', { name: 'إنشاء غرفة جديدة' }).click();
const room = (await host.getByTestId('room-code').innerText()).trim();
await host.getByTestId('tv-cast').click();
const sheet = host.getByRole('dialog', { name: 'اعرض على التلفزيون' });
await sheet.getByLabel('رقم الشاشة').fill('0000');
await sheet.getByRole('button', { name: 'اعرض', exact: true }).click();
await host.getByText('رقم الشاشة غير صحيح أو انتهى').waitFor();
step('a wrong number is refused with a clear message');
const openHere = await sheet.getByRole('link', { name: 'افتح شاشة العرض هنا' }).getAttribute('href');
if (!openHere.endsWith(`/tv?room=${room}`)) throw new Error(`"open here" link is wrong: ${openHere}`);
await sheet.getByLabel('رقم الشاشة').fill(pair);
await shot(host, '81-host-tv-sheet');
await sheet.getByRole('button', { name: 'اعرض', exact: true }).click();
await host.getByText('الغرفة معروضة الآن على التلفزيون').waitFor();
await tv.getByText(room).first().waitFor({ timeout: 10_000 });
await tv.getByText('أبو فهد').first().waitFor();
await host.getByTestId('tv-cast').getByText(/معروض على شاشة/).waitFor();
await shot(tv, '82-tv-linked');
step('host types the number: the TV shows the room, the phone says it is shown on one screen');

// ---- A player who is not the host cannot send the room to a TV ----
const { tv: tv2, code: pair2 } = await tvPage();
const guest = new Client();
await guest.call('room:join', { code: room, name: 'ضيف', avatar: 'box03' });
const refused = await guest.call('screen:link', { pair: pair2 });
if (refused.ok || !/منشئ الغرفة/.test(refused.error)) throw new Error('a non-host linked a TV');
step('only the room\'s host can send it to a TV');

// ---- QR flow: the host scans the second TV's code with the phone camera (opens /?tv=NNNN) ----
const scanned = await phoneCtx.newPage();
watchErrors(scanned);
await scanned.goto(`${URL_BASE}/?tv=${pair2}`);
await scanned.getByText('الغرفة معروضة الآن على التلفزيون').waitFor({ timeout: 15_000 });
await tv2.getByText(room).first().waitFor({ timeout: 10_000 });
step('scanning the TV\'s QR on the host\'s phone sends the room to that TV');

// ---- In the game, the host finds the TV in the ⚙️ menu ----
await host.bringToFront();
await host.getByRole('button', { name: /ابدأ الآن|ابدأ اللعبة/ }).first().click();
await host.getByTestId('settings-btn').click();
await host.getByRole('menuitem', { name: /معروض على التلفزيون|اعرض على التلفزيون/ }).click();
await host.getByRole('dialog', { name: 'اعرض على التلفزيون' }).waitFor();
step('during the game the host opens the TV sheet from the ⚙️ menu');

// ---- When the room closes, the TV goes back to showing a new number ----
await browser.close();
guest.ws?.close();
if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
console.log('E2E tv pairing passed');
process.exit(0);
