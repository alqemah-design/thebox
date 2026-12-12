// The «راسلنا» page (/contact), against wrangler dev with ADMIN_PASSWORD=test-pass on a fresh
// database: the owner's address never reaches the browser, a message sent from the page shows up in
// the admin tab «✉️ الرسائل», robots (the hidden field) are ignored, and the limits hold.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { URL_BASE } from './probes/wsclient.mjs';

const OWNER = 'owner-secret@albox.fun';
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const api = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(`${URL_BASE}/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json()) };
};
// Each call looks like it comes from its own address, so the per-address limit is tested on purpose only.
const rpc = async (event, payload, ip = '203.0.113.' + Math.floor(Math.random() * 200 + 1)) => {
  const res = await fetch(`${URL_BASE}/api/rpc/${event}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(payload) });
  return res.json();
};

const { token } = await api('/login', { method: 'POST', body: { password: 'test-pass' } });
check('admin login', !!token);
const saved = await api('/settings', { method: 'PUT', token, body: { contactEmail: OWNER } });
check('the owner saves a contact address', saved.ok, saved);

// --- The address stays on the server ---
const config = await rpc('app:config', {});
check('app:config does not include the contact address', config.ok && !('contactEmail' in config.config) && !JSON.stringify(config).includes(OWNER), config.config);
for (const path of ['/', '/contact', '/privacy', '/about']) {
  const text = await (await fetch(URL_BASE + path)).text();
  check(`${path}: no email address and no mailto in the HTML`, !text.includes('mailto:') && !text.includes(OWNER), path);
}

// --- The page without JavaScript ---
const html = await (await fetch(URL_BASE + '/contact')).text();
check('/contact: own title, description and canonical', html.includes('<title>راسلنا · الصندوق</title>') && html.includes('href="https://albox.fun/contact"') && /<meta name="description" content="راسل فريق لعبة الصندوق/.test(html));
check('/contact: the form is in the HTML, the button waits for the app', html.includes('<h1>راسلنا</h1>') && html.includes('name="message"') && /<button disabled="" class="btn primary" type="submit"/.test(html));
const sitemap = await (await fetch(URL_BASE + '/sitemap.xml')).text();
check('sitemap lists /contact', sitemap.includes('<loc>https://albox.fun/contact</loc>'));
const privacy = await (await fetch(URL_BASE + '/privacy')).text();
check('/privacy links to the form, the font is not from Google', privacy.includes('href="/contact"') && privacy.includes('href="/contact?topic=delete"') && !privacy.includes('Google Fonts'));
const about = await (await fetch(URL_BASE + '/about')).text();
check('/about names the maker and links to the form', about.includes('HueMood') && about.includes('href="/contact"'));
const home = await (await fetch(URL_BASE + '/')).text();
const ld = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const app = ld.find((b) => b['@type'] === 'WebApplication');
const org = ld.find((b) => b['@type'] === 'Organization');
check('structured data: HueMood as the creator, no email', app?.creator?.name === 'HueMood' && !org?.email && !JSON.stringify(ld).includes('@albox.fun"'), app?.creator);
check('footer links to «راسلنا»', home.includes('<a href="/contact">راسلنا</a>'));

// --- The server checks what it gets ---
const short = await rpc('contact:send', { message: 'قصير' });
check('too short a message is refused with a reason', !short.ok && /١٠ أحرف/.test(short.error), short);
const badEmail = await rpc('contact:send', { email: 'nope', message: 'رسالة طويلة بما يكفي' });
check('a wrong email is refused', !badEmail.ok && /البريد/.test(badEmail.error), badEmail);
const robot = await rpc('contact:send', { message: 'Buy cheap things now!!!', website: 'http://spam.example' });
check('a robot (hidden field filled) gets ok but nothing is stored', robot.ok);

// --- A visitor sends a message from the page (phone size) ---
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(URL_BASE + '/contact?topic=payment');
await page.waitForSelector('button[type="submit"]:not([disabled])');
check('the topic comes from the link', (await page.locator('select[name="topic"]').inputValue()) === 'payment');
await page.locator('button[type="submit"]').click();
check('an empty message shows a reason on the page', /١٠ أحرف/.test((await page.locator('[role="alert"]').textContent({ timeout: 3000 })) ?? ''));
await page.fill('input[name="name"]', 'سارة');
await page.fill('input[name="email"]', 'sara@example.com');
await page.fill('textarea[name="message"]', 'كيف أجدد اشتراكي الشهري؟\nشكراً لكم');
await page.locator('button[type="submit"]').click();
const done = await page.locator('.contact-sent').textContent({ timeout: 8000 }).catch(() => '');
check('the visitor sees that the message arrived', /وصلتنا رسالتك/.test(done) && /سنرد على بريدك/.test(done), done);
check('no horizontal scroll on a phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
check('no errors in the page', errors.length === 0, errors);

// --- The owner reads it in the panel ---
let list = await api('/messages?status=new', { token });
const mine = list.messages?.find((m) => m.email === 'sara@example.com');
check('the message is in «✉️ الرسائل» with its topic and text', list.ok && mine?.topic === 'payment' && mine.name === 'سارة' && mine.message === 'كيف أجدد اشتراكي الشهري؟\nشكراً لكم', list);
check('the robot message was not stored', !list.messages?.some((m) => m.message.includes('Buy cheap')));
check('the panel says mail forwarding is not set up (console mailer)', list.forwarding?.contactEmail === true && list.forwarding.mailer === false, list.forwarding);

const admin = await ctx.newPage();
admin.on('dialog', (d) => d.accept());
await admin.goto(URL_BASE + '/admin');
await admin.fill('input[type="password"]', 'test-pass');
await admin.keyboard.press('Enter');
await admin.getByRole('tab', { name: '✉️ الرسائل' }).click();
const card = admin.locator('.message-card', { hasText: 'كيف أجدد اشتراكي' });
await card.waitFor({ timeout: 8000 });
check('the admin tab shows the message and the sender to reply to', (await card.textContent()).includes('sara@example.com') && (await card.textContent()).includes('الاشتراك والدفع'));
check('the admin tab warns that messages do not reach the mailbox yet', await admin.getByText('الرسائل لا تصل لبريدك الآن').isVisible());
await card.getByRole('button', { name: '✓ تمّت' }).click();
await admin.waitForTimeout(800);
list = await api('/messages?status=done', { token });
check('«تمّت» moves it to the done list', list.messages?.some((m) => m.id === mine?.id) && list.counts.done >= 1, list.counts);
await admin.getByRole('tab', { name: /تمّت/ }).click();
await admin.locator('.message-card', { hasText: 'كيف أجدد اشتراكي' }).getByRole('button', { name: 'حذف' }).click();
await admin.waitForTimeout(800);
list = await api('/messages?status=all', { token });
check('the owner can delete it', list.ok && !list.messages.some((m) => m.id === mine?.id));
check('admin routes need the owner session', (await api('/messages')).status === 401);
await browser.close();

// --- Limits: 3 messages per address every 10 minutes ---
const ip = '198.51.100.9';
const sends = [];
for (let i = 0; i < 4; i++) sends.push(await rpc('contact:send', { message: `رسالة اختبار رقم ${i + 1}` }, ip));
check('a fourth message within 10 minutes is refused', sends.slice(0, 3).every((r) => r.ok) && !sends[3].ok && sends[3].code === 'rate_limited', sends.map((r) => r.ok));

console.log(failures ? `${failures} FAILED` : 'all contact checks passed');
process.exit(failures ? 1 : 0);
