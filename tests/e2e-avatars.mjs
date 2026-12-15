// The 20 characters and the fixes from the team's play session, end to end, against wrangler dev with
// ADMIN_PASSWORD=test-pass on a fresh database: the picker (women in the first row, moving, still for
// reduced motion, no 256px picture on phones), the lobby (moving avatars, the count with the robot),
// a round against the robot (still avatars on the boxes, the only box picked for a guess, no unrelated
// «did you mean»), the TV (256px still pictures) and the tour's «التالي» button that stays in place.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { sleep, URL_BASE } from './probes/wsclient.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`); };
const { token } = await (await fetch(`${URL_BASE}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-pass' }) })).json();
const settings = (body) => fetch(`${URL_BASE}/api/admin/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then((r) => r.json());
await settings({ cardsEnabled: false, askSeconds: 60, guessSeconds: 60, revealSeconds: 5, botEnabled: true }).then((r) => { if (!r.ok) throw new Error(JSON.stringify(r)); });

const browser = await chromium.launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const big = new Set(); // 256px avatar pictures a phone downloaded
const phone = async (opts = {}) => {
  const p = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'ar', ...opts })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => { if (/\/avatars\/box\d+(-anim)?\.webp$/.test(r.url())) big.add(r.url()); });
  return p;
};
const srcOf = (loc) => loc.evaluate((img) => img.currentSrc || img.src);

// --- The picker on the home page ---
const host = await phone();
await host.goto(`${URL_BASE}/`);
await host.getByLabel('اسمك').fill('سارة');
const choices = host.locator('.start-card .avatars .avatar');
const homeList = host.getByTestId('home-avatars');
check('the list of characters is folded until opened (no pictures fetched)', (await choices.count()) === 0 && !(await homeList.getAttribute('open')));
await homeList.locator('summary').click();
check('20 characters to choose from', (await choices.count()) === 20, await choices.count());
const firstFour = await choices.evaluateAll((bs) => bs.slice(0, 4).map((b) => b.getAttribute('aria-label')));
check('a woman in the first row (men and women in turn)', firstFour.join() === 'الماكر,الدلوعة,أبو شماغ,المطفوقة', firstFour);
const dalooah = host.getByRole('button', { name: 'الدلوعة', exact: true });
await dalooah.click();
await host.waitForFunction(() => document.readyState === 'complete');
const dalooahImg = dalooah.locator('img');
await host.waitForFunction((el) => /-anim/.test(el.currentSrc || el.src), await dalooahImg.elementHandle(), { timeout: 5000 }).catch(() => {});
check('the chosen woman moves in the picker (small moving copy)', /\/avatars\/box13-128-anim\.webp$/.test(await srcOf(dalooahImg)), await srcOf(dalooahImg));
const other = host.getByRole('button', { name: 'المطفوقة', exact: true }).locator('img');
check('the others stay still in the picker', /\/avatars\/box14-128\.webp$/.test(await srcOf(other)), await srcOf(other));
check('…and the folded list shows the chosen one', (await homeList.locator('summary').innerText()).includes('الدلوعة'));
const calm = await phone({ reducedMotion: 'reduce' });
await calm.goto(`${URL_BASE}/`);
await calm.getByTestId('home-avatars').locator('summary').click();
const calmBtn = calm.getByRole('button', { name: 'الدلوعة', exact: true });
await calmBtn.click();
await calm.waitForFunction(() => document.readyState === 'complete');
const calmImg = calmBtn.locator('img');
check('with less motion asked for, the still picture', /\/avatars\/box13-128\.webp$/.test(await srcOf(calmImg)), await srcOf(calmImg));
if (shots) await host.screenshot({ path: `${shots}/avatars-picker.png`, fullPage: false });

// --- The lobby: moving avatars, the count with the robot ---
await host.getByRole('button', { name: /إنشاء|أنشئ/ }).first().click();
await host.getByText('غرفة الانتظار').waitFor();
const code = (await host.getByTestId('room-code').textContent()).trim();
const mine = host.locator('.player-list li').first().locator('img.avatar-img');
check('my character moves in the lobby', /box13-128-anim\.webp$/.test(await srcOf(mine)), await srcOf(mine));
await host.getByTestId('add-bot').click();
await host.getByTestId('bot-player').waitFor();
const count = (await host.getByTestId('player-count').textContent()).trim();
check(`the count includes the robot («${count}»)`, /^اللاعبون \(2\/\d+\)، منهم روبوت$/.test(count), count);
check('…and agrees with «ready»', /جاهز 2 من 2/.test(await host.getByTestId('ready-count').textContent()));
if (shots) await host.screenshot({ path: `${shots}/avatars-lobby.png` });

// --- The TV: 256px still pictures ---
const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar' })).newPage();
tv.on('pageerror', (e) => errors.push(e.message));
await tv.goto(`${URL_BASE}/tv?room=${code}`);
await tv.locator('main.tv:not(.tv-start)').waitFor();

// --- A round against the robot ---
await host.getByRole('button', { name: /ابدأ/ }).click();
await host.getByLabel('مثلاً: ملعقة، سيارة، قطة…').fill('مسطرة');
await host.getByRole('button', { name: /مسطرة.*خبّئه/ }).first().click();
await host.getByText('دورك!').waitFor({ timeout: 20_000 }).catch(async (e) => { await host.screenshot({ path: '/tmp/claude-0/-home-user-thebox/8abae402-16a8-5283-9699-0d059e6ad6cc/scratchpad/fail.png' }); throw e; });
const boxImg = host.locator('.box-name img.avatar-img').first();
check('on the boxes, the still small picture', /box13-128\.webp$/.test(await srcOf(boxImg)), await srcOf(boxImg));
const tag = await host.locator('.gift-tag image').first().getAttribute('href');
check('the box tag too', /box13-128\.webp$/.test(tag ?? ''), tag);
await host.getByLabel('سؤالك').fill('هل هو معدن');
await host.getByRole('button', { name: 'اسأل' }).click();
await host.getByRole('button', { name: /نعم$/ }).first().click();
await host.getByRole('button', { name: '🎯 خمّن صندوق' }).click();
await host.getByTestId('guess-target').waitFor();
check('one box left to guess: it is picked, no «which box?»', (await host.locator('.guess-targets').count()) === 0 && /الروبوت/.test(await host.getByTestId('guess-target').textContent()));
check('…and no «change the box» link', (await host.getByTestId('guess-target').getByRole('button', { name: 'غيّر الصندوق' }).count()) === 0);
const guess = host.getByLabel('اكتب تخمينك…');
await guess.fill('كفر');
await host.getByTestId('no-match').waitFor();
check('«كفر»: no list of unrelated things', (await host.locator('.picker .choice').count()) === 0);
if (shots) await host.screenshot({ path: `${shots}/avatars-no-match.png` });
await guess.fill('سيارت');
await host.locator('.picker .choice').first().waitFor();
check('«سيارت»: the car is offered', /سيارة/.test(await host.locator('.picker .choice').first().textContent()));
await guess.fill('دياية');
await host.getByText('وجدناه 👇').waitFor();
check('«دياية» (dialect) is the chicken', /دجاجة/.test(await host.locator('.picker .choice').first().textContent()));

const tvImgs = await tv.locator('main.tv img.avatar-img').evaluateAll((is) => is.map((i) => i.currentSrc || i.src));
check('the TV shows 256px still pictures', tvImgs.some((s) => /box13\.webp$/.test(s)) && tvImgs.every((s) => !/-anim|-128/.test(s)), tvImgs);
if (shots) await tv.screenshot({ path: `${shots}/avatars-tv.png` });

const phoneBig = [...big].filter((u) => !u.includes('-128'));
check('phones never download the 256px pictures', phoneBig.length === 0, phoneBig);

// --- The tour: «التالي» keeps its place and size ---
const t = await phone();
await t.goto(`${URL_BASE}/`);
await t.getByRole('button', { name: /جولة تعريفية/ }).first().click();
const next = t.getByTestId('tour').getByRole('button', { name: 'التالي' });
const steps = await t.getByTestId('tour').locator('.tour-dots button').count();
const at = [];
await sleep(500); // the dialog's opening animation
for (let i = 0; i < steps - 1; i++) {
  const b = await next.boundingBox();
  at.push([Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]);
  await next.click();
  await sleep(500);
}
const lastBtn = await t.getByTestId('tour').getByRole('button', { name: /يلا نلعب/ }).boundingBox();
at.push([Math.round(lastBtn.x), Math.round(lastBtn.y), Math.round(lastBtn.width), Math.round(lastBtn.height)]);
check('the tour\'s «التالي» stays in the same place and size', at.every((p) => p.join() === at[0].join()), at);
check('…with «السابق» beside it after the first step', await t.getByTestId('tour').getByRole('button', { name: 'السابق' }).isVisible());

check('no page errors', errors.length === 0, errors);
await browser.close();
console.log(failures ? `E2E avatars failed (${failures})` : 'E2E avatars passed');
process.exit(failures ? 1 : 0);
