// The site's own pages for search engines and visitors: how to play, one page per section, free
// play, harmony, the TV guide and «about». Built as plain HTML by scripts/prerender.mjs only: the
// game's script is not loaded on them, so they may use all the content (names, questions) without
// making the game's download any bigger. Every example and number is read from the content, so a
// page never names a thing the game does not have.
import type { ReactNode } from 'react';
import items from '../../content/items.json';
import generalQuestions from '../../content/questions.json';
import players from '../../content/football/players.json';
import artists from '../../content/artists/artists.json';
import cities from '../../content/cities/cities.json';
import cars from '../../content/cars/cars.json';
import brands from '../../content/brands/brands.json';
import { FACT_SECTIONS } from '../../src/shared/sections';
import { HARMONY_CATEGORIES } from '../../src/shared/harmony';
import { DECK_CARDS } from '../../src/shared/cards';
import { GUESS_POINTS, SOMETIMES_POINTS, WIN_POINTS, YES_POINTS } from '../../src/shared/stats';
import { ANSWER_MS, ASK_MS, BOT_HUMANS_LIMIT, BOT_MAX, CARD_TIME_MS, GUESS_MS, HIDE_MS, JUDGE_MS, MAX_PLAYERS, MIN_TURNS, OFFLINE_TURN_MS, REVEAL_MS, TURNS_PER_PLAYER } from '../../src/shared/gameEngine';
import { arNum } from '../../src/shared/arNumbers';
import { countLabel, roundCountLabel, type Noun } from '../../src/shared/countLabel';
import type { SectionId } from '../../src/shared/types';
import { PAGES, SiteFooter, TV_ACTION, TV_GUIDE, sectionPage } from './Landing';
import site from '../../site.config.json';
import { BrandBox } from './Brand';

export { GUIDE_PATHS } from '../../src/shared/guidePages';

const STATS = __SITE_STATS__;

export interface InfoPage {
  path: string;
  /** <title>: 50–60 characters, with the page's keyword. */
  title: string;
  /** Meta description: 120–155 characters. */
  description: string;
  /** The one H1, with the keyword. */
  h1: string;
  /** Its name in the breadcrumb trail. */
  crumb: string;
  /** Link preview picture (public/og) and its text. */
  og: string;
  ogAlt: string;
  /** Source files whose last commit dates the page in sitemap.xml. */
  files: string[];
  /** «العب هذا القسم الآن» and where it goes. */
  play: { href: string; label: string };
  /** Other pages linked at the end (at least two). */
  related: { href: string; text: string }[];
  body: () => ReactNode;
}

/* ---------------- Examples from the content ---------------- */

type Named = { name: string; icon?: string; category?: string };
const names = (list: Named[]) => new Set(list.map((x) => x.name));
/** The names from `wanted` the content has (in that order), topped up from the content itself. */
function present(wanted: string[], list: Named[], count: number): string[] {
  const have = names(list);
  const out = wanted.filter((n) => have.has(n));
  for (const x of list) {
    if (out.length >= count) break;
    if (!out.includes(x.name)) out.push(x.name);
  }
  return out.slice(0, count);
}
/** The questions from `wanted` a section really asks (exact wording), topped up from the section. */
function asked(wanted: string[], all: string[], count: number): string[] {
  const have = new Set(all);
  const out = wanted.filter((q) => have.has(q));
  for (const q of all) {
    if (out.length >= count) break;
    if (!out.includes(q)) out.push(q);
  }
  return out.slice(0, count);
}
const sectionQuestions = (id: keyof typeof FACT_SECTIONS) => FACT_SECTIONS[id].content().questions.map((q) => q.text);
const GENERAL_Q = (generalQuestions as { text: string }[]).map((q) => q.text);

const GENERAL_ITEMS = (items as (Named & { disabled?: boolean })[]).filter((i) => !i.disabled);
const isHard = (i: Named) => String(i.category).includes('صعبة');
/** Everyday things from the general section (those the content has), with their icons. */
const GENERAL_PICKS = ['ملعقة', 'ثلاجة', 'جوال', 'تمر', 'كبسة', 'دلة', 'جمل', 'نخلة', 'مكيف', 'تلفزيون', 'مسواك', 'شماغ', 'سيارة', 'قطة', 'فراولة', 'مكنسة', 'شمس', 'شاورما', 'بشت', 'كنغر'];
function generalExamples(count: number): string[] {
  const easy = GENERAL_ITEMS.filter((i) => !isHard(i));
  const icon = new Map(easy.map((i) => [i.name, i.icon]));
  return present(GENERAL_PICKS, easy, count).map((n) => `${icon.get(n) ?? ''} ${n}`.trim());
}
/** «Hard» things, quoted and joined: «سحاب بنطلون» و«هيل». */
const hardExamples = (count: number) =>
  present(['سحاب بنطلون', 'مغناطيس ثلاجة', 'كيس شاي', 'هيل'], GENERAL_ITEMS.filter(isHard), count).map((n) => `«${n}»`).join(' و');

/* ---------------- Small pieces ---------------- */

const Chips = ({ list }: { list: string[] }) => (
  <ul className="chips">{list.map((x) => <li key={x}>{x}</li>)}</ul>
);
const Questions = ({ list }: { list: string[] }) => (
  <ul className="q-list">{list.map((q) => <li key={q}>{q}</li>)}</ul>
);
const ITEM_NOUN: Record<Exclude<SectionId, 'free'>, Noun> = {
  general: 'شيء', football: 'لاعب', artists: 'فنان', cities: 'عاصمة', cars: 'موديل', brands: 'براند',
};
/** «1319 شيئاً»، «120 سؤالاً»: the section's count with its noun. */
const count = (id: Exclude<SectionId, 'free'>) => countLabel(STATS.items[id], ITEM_NOUN[id]);
const qcount = (id: Exclude<SectionId, 'free'>) => countLabel(STATS.questions[id], 'سؤال');
const playSection = (id: SectionId) => `/?play=${id}#start`;
const PLAY_LABEL = 'العب هذا القسم الآن 🚀';

const OTHER_SECTIONS = (except: SectionId) =>
  (['general', 'football', 'artists', 'cities', 'cars', 'brands'] as SectionId[])
    .filter((id) => id !== except)
    .map((id) => ({ href: sectionPage(id), text: SECTION_PAGE_NAMES[id] }));
const SECTION_PAGE_NAMES: Record<SectionId, string> = {
  general: 'القسم العام: أشياء البيت والحياة',
  football: 'لعبة تخمين لاعبي كرة القدم',
  artists: 'لعبة تخمين المشاهير والفنانين',
  cities: 'لعبة الدول والعواصم',
  cars: 'لعبة تخمين السيارات',
  brands: 'لعبة تخمين الماركات',
  free: 'اللعب الحر بدون حدود',
};

/** How a section round goes, the same in every section (only the examples change). */
const RoundSteps = ({ one, example, question }: { one: string; example: string; question: string }) => (
  <ol className="info-steps">
    <li>صاحب الغرفة يختار القسم في غرفة الانتظار، وكل لاعب يخبّئ {one} في صندوقه بدون ما يشوفه أحد، مثل «{example}».</li>
    <li>بالدور، كل واحد يكتب سؤالاً بكلامه مثل «{question}»، والإجابة تظهر فوق كل صندوق: نعم أو لا أو أحياناً.</li>
    <li>من يعرف وش في صندوق أحد يخمّنه. التخمين الصح يكشف الصندوق ويطلّع صاحبه، والغلط يخسّرك دورك الجاي.</li>
    <li>آخر صندوق ما انكشف يفوز بالجولة، وتنجمع النقاط لكل السهرة.</li>
  </ol>
);

/** Free or for subscribers (with the prices), as the game starts out: see SiteStats.offer. */
const night = () => STATS.offer.plans.find((p) => p.id === 'night') ?? STATS.offer.plans[0];
const priceLine = (id: keyof typeof STATS.offer.paid) =>
  STATS.offer.paid[id]
    ? `🔒 هذا القسم للمشتركين: اشتراك ${night().name} بـ ${night().price} يفتح كل الأقسام لصاحب الغرفة، أو اشترِ هذا القسم وحده بـ ${STATS.offer.pack} مرة واحدة. ومن يدعوهم يلعبون مجاناً.`
    : '✅ هذا القسم مجاني: تلعبونه بدون اشتراك ولا دفع.';

/** Getting a room going on a section, the same words on every section page. */
const SectionStart = ({ name, id }: { name: string; id: keyof typeof STATS.offer.paid }) => (
  <>
    <h2>قبل ما تبدأ</h2>
    <p className="info-price" data-testid="section-price">{priceLine(id)}</p>
    <p>
      ما تحتاج تحميل ولا تسجيل. افتح الموقع من الجوال واضغط «إنشاء غرفة جديدة»، ثم أرسل رابط الدعوة في القروب، وكل من يفتحه يدخل
      الغرفة مباشرة. في غرفة الانتظار اختر «{name}» من الأقسام، أو اضغط زر «العب هذا القسم الآن» في هذه الصفحة فيُختار القسم أول ما
      تنشئ الغرفة.
    </p>
  </>
);

/** The ways to play a section, with the cards: the same on every section page. */
const SectionModes = ({ one }: { one: string }) => (
  <>
    <h2>طرق اللعب في هذا القسم</h2>
    <p>
      تقدرون تلعبونه بالطريقة الكلاسيكية: كل لاعب يخبّي {one} في صندوقه، وآخر صندوق ما انكشف يفوز. أو بطريقة «تحدي الصندوق الواحد»:
      اللعبة تخبّي {one} في صندوق واحد، والكل يتسابق عليه، وأول من يخمّن صح يفوز. وإذا شغّل صاحب الغرفة كروت المساعدة، يسحب كل لاعب
      كرتاً سرياً مثل 💡 التلميح أو 🔍 السؤال السري أو 🔒 قفل الصندوق. التفاصيل كاملة في <a href={PAGES.howToPlay}>طريقة اللعب</a>.
    </p>
  </>
);

/** A short made-up round: who hid what, then two questions and what came up over the boxes. */
const Example = ({ children }: { children: ReactNode }) => (
  <>
    <h2>مثال على جولة</h2>
    <p>{children}</p>
  </>
);

/** «60 ثانية»: a timer from the game's code, in seconds. */
const seconds = (ms: number) => countLabel(Math.round(ms / 1000), 'ثانية');
/** The turn limit for a few room sizes, as the game works it out: «3 لاعبين: 20 دوراً، …». */
const turnLimit = (players: number) => Math.max(MIN_TURNS, players * TURNS_PER_PLAYER);
const turnExamples = () => [3, 4, MAX_PLAYERS].map((n) => `${countLabel(n, 'لاعب')}: ${countLabel(turnLimit(n), 'دور')}`).join('، ');
/** A worked example of one player's points, added up with the game's own values. */
const POINTS_EXAMPLE = (() => {
  const yes = 4, sometimes = 2, guesses = 1;
  const total = yes * YES_POINTS + sometimes * SOMETIMES_POINTS + guesses * GUESS_POINTS + WIN_POINTS;
  return {
    total,
    text: `سارة سألت 3 أسئلة، فجاء «نعم» فوق ${countLabel(yes, 'صندوق')} و«أحياناً» فوق ${countLabel(sometimes, 'صندوق', { oblique: true })} (${arNum(yes)}×${arNum(YES_POINTS)} + ${arNum(sometimes)}×${arNum(SOMETIMES_POINTS)} = ${arNum(yes * YES_POINTS + sometimes * SOMETIMES_POINTS)})، وكشفت صندوقاً واحداً (${arNum(GUESS_POINTS)})، وفازت بالجولة (${arNum(WIN_POINTS)}): المجموع ${countLabel(total, 'نقطة')}.`,
  };
})();

/* ---------------- The pages ---------------- */

const howToPlay: InfoPage = {
  path: PAGES.howToPlay,
  title: 'طريقة لعب لعبة الصندوق: القواعد والأمثلة خطوة بخطوة',
  description: 'طريقة لعب لعبة الصندوق بالتفصيل: إنشاء الغرفة، إخفاء الشيء، أمثلة على الأسئلة، كروت المساعدة، وطريقة الفوز وحساب النقاط في كل جولة.',
  h1: 'طريقة لعب لعبة الصندوق',
  crumb: 'طريقة اللعب',
  og: '/og/how-to-play.jpg',
  ogAlt: 'طريقة لعب لعبة الصندوق خطوة بخطوة',
  files: ['client/src/InfoPages.tsx', 'src/shared/stats.ts', 'src/shared/cards.ts'],
  play: { href: '/#start', label: 'ابدأ اللعب الآن 🚀' },
  related: [
    { href: PAGES.harmony, text: 'صناديق التناغم: طريقة لعب مختلفة' },
    { href: sectionPage('general'), text: SECTION_PAGE_NAMES.general },
    { href: PAGES.tvGuide, text: TV_GUIDE },
  ],
  body: () => (
    <>
      <p className="info-lead">
        الصندوق لعبة أسئلة وتخمين جماعية تلعبونها من الجوال بدون تحميل: كل لاعب يخبّئ شيئاً في صندوقه، وبالأسئلة والتخمين تحاولون
        تكشفون صناديق بعض. هذا الملخص، وتحته كل القواعد والأوقات والنقاط كما هي في اللعبة.
      </p>

      <ol className="info-summary" aria-label="اللعبة في 3 خطوات">
        <li><strong>خبّئ</strong> شيئاً في صندوقك بدون ما يشوفه أحد.</li>
        <li><strong>اسأل</strong> سؤالاً بكلامك، والإجابة تظهر فوق كل الصناديق.</li>
        <li><strong>خمّن</strong> وش في صندوق غيرك، وآخر صندوق ما انكشف يفوز.</li>
      </ol>
      <figure className="video-slot" data-testid="video-slot">
        <div className="video-frame" role="img" aria-label="مكان فيديو طريقة اللعب">🎬</div>
        <figcaption>فيديو قصير (30 ثانية) يشرح اللعبة: قريباً هنا.</figcaption>
      </figure>

      <h2>الغرفة واللاعبون</h2>
      <p>
        من لاعبَين إلى {countLabel(MAX_PLAYERS, 'لاعب')}، كل واحد من جواله. واحد منكم يضغط «إنشاء غرفة جديدة» ويرسل رابط الدعوة أو الكود
        (4 أحرف إنجليزية)، وفي غرفة الانتظار يختار القسم وطريقة اللعب ويشغّل كروت المساعدة إذا حب. وإذا كنتم أقل من
        {' '}{countLabel(BOT_HUMANS_LIMIT, 'شخص', { oblique: true })}، يضيف «🤖 الروبوت» (حتى {arNum(BOT_MAX)}) يخبّي ويسأل معكم.
      </p>

      <h2>1. الإخفاء</h2>
      <p>
        عند كل لاعب {seconds(HIDE_MS)} يكتب فيها اسم شيء من القسم ويخبّيه، واللعبة تقترح عليه وهو يكتب. ولو خلص الوقت قبل ما يختار،
        تختار له اللعبة شيئاً عشوائياً. لا أحد يشوف صندوقك غيرك، حتى شاشة التلفزيون. في القسم العام مثلاً {count('general')}، مثل:
      </p>
      <Chips list={generalExamples(6)} />
      <p>
        <strong>ما معنى 🔥؟</strong> وأنت تخبّي تظهر لك «🔥 تبي تصعّبها؟»: أشياء أقل شهرة مثل {hardExamples(3)}، أسئلتها تحيّر أكثر
        ويصعب على الباقين يكشفونها. اختيارها لك، ولا تغيّر النقاط.
      </p>

      <h2>2. السؤال</h2>
      <p>
        في دورك عندك {seconds(ASK_MS)} تكتب سؤالاً واحداً بكلامك، بالفصحى أو باللهجة، واللعبة تختار أقرب سؤال عندها. الإجابة تظهر فوق
        كل الصناديق في نفس اللحظة: ✅ نعم، ❌ لا، 🤷 أحياناً. وكل معلومة تُسأل مرة وحدة في الجولة، فلو أعدت نفس السؤال بكلام ثاني
        تنبّهك اللعبة. أمثلة من القسم العام ({qcount('general')}):
      </p>
      <Questions list={asked(['هل هو كائن حي؟', 'هل يؤكل؟', 'هل يوجد في المطبخ؟', 'هل يعمل بالكهرباء؟'], GENERAL_Q, 4)} />

      <h2>3. التخمين أو التمرير</h2>
      <p>
        بعد سؤالك يقرأ الكل الإجابات {seconds(REVEAL_MS)}، ثم عندك {seconds(GUESS_MS)} تختار: تخمّن صندوق لاعب، أو تمرّر الدور. التخمين
        الصح يكشف الصندوق ويطلّع صاحبه من الجولة، والتخمين الغلط يخسّرك دورك الجاي. ولو خلص وقتك ينتقل الدور للي بعدك، ولو كان اللاعب
        غير متصل يُتخطى دوره بعد {seconds(OFFLINE_TURN_MS)}.
      </p>
      <p>
        <strong>من انكشف صندوقه:</strong> يطلع من الأدوار، فما يسأل ولا يخمّن، لكنه يتابع الجولة للنهاية وتبقى له نقاطه.
      </p>

      <h2>نهاية الجولة والتعادل</h2>
      <p>
        آخر صندوق ما انكشف يفوز. وللجولة حد من الأدوار: {countLabel(TURNS_PER_PLAYER, 'دور')} لكل لاعب، وعلى الأقل {countLabel(MIN_TURNS, 'دور')}
        {' '}({turnExamples()}). وتنتهي الجولة أيضاً إذا انسألت كل أسئلة القسم. إذا انتهت الأدوار وبقي أكثر من صندوق مغلق، فهو
        <strong> تعادل</strong>: كل من بقي صندوقه مغلقاً يفوز معاً.
      </p>

      <h2>النقاط</h2>
      <ul>
        <li>الفوز بالجولة (أو التعادل): {countLabel(WIN_POINTS, 'نقطة')}.</li>
        <li>كل صندوق تكشفه بتخمين صحيح: {countLabel(GUESS_POINTS, 'نقطة')}.</li>
        <li>كل سؤال تسأله: {countLabel(YES_POINTS, 'نقطة')} عن كل صندوق غيرك جاوب «نعم»، و{countLabel(SOMETIMES_POINTS, 'نقطة')} عن كل «أحياناً».</li>
      </ul>
      <p>
        <strong>مثال:</strong> {POINTS_EXAMPLE.text} والنقاط تنجمع لكل السهرة إذا لعبتم أكثر من جولة في نفس الغرفة.
      </p>

      <h2 id="challenge">تحدي الصندوق الواحد</h2>
      <p>
        اللعبة تخبّي شيئاً عشوائياً في صندوق واحد، والكل يسأل عنه بالدور بنفس الأوقات. أول من يخمّن صح يفوز، والتخمين الغلط يخسّرك دورك
        الجاي. وإذا انتهت الأدوار وما أحد عرفه، يفوز الصندوق وما فيه فائز.
      </p>

      <h2>كروت المساعدة</h2>
      <p>
        إذا شغّلها صاحب الغرفة، يسحب كل لاعب وهو يخبّي كرتاً سرياً من {countLabel(DECK_CARDS.length, 'كرت', { oblique: true })} (ومن ما سحب
        يجيه كرت عشوائي)، ويستخدمه مرة وحدة في دوره. وبعد ما يستخدمه يبقى له {seconds(CARD_TIME_MS)} على الأقل لسؤاله:
      </p>
      <ul>
        {DECK_CARDS.map((c) => <li key={c.id}>{c.icon} {c.title}: {c.text}.</li>)}
      </ul>

      <h2>اللعب الحر</h2>
      <p>
        تكتبون أي شيء تخبّونه وأي سؤال، بدون قائمة. أصحاب الصناديق يجاوبون عن صناديقهم بأنفسهم خلال {seconds(ANSWER_MS)}، ومن يُخمَّن صندوقه
        يحكم بنفسه صح أو غلط خلال {seconds(JUDGE_MS)}. وإذا ما حكم في الوقت، لا ينحسب التخمين على صاحبه.
      </p>

      <h2>نصائح للفوز</h2>
      <ul>
        <li>ابدأ بأسئلة عامة تقسم الصناديق نصين، مثل «هل هو كائن حي؟»، ثم ضيّق.</li>
        <li>تابع إجابات صناديق الآخرين على أسئلتهم، فهي معلومات مجانية لك.</li>
        <li>لا تستعجل: سؤال زيادة أحسن من تخمين طايش يخسّرك دورك.</li>
      </ul>
    </>
  ),
};

const general: InfoPage = {
  path: sectionPage('general'),
  title: 'لعبة عشرين سؤال بالعربي: خمّن الشيء المخبأ في الصندوق',
  description: `لعبة عشرين سؤال بالعربي مع العائلة والأصدقاء: ${count('general')} من البيت والمطبخ والحيوانات، وأسئلة بلهجتك تظهر إجاباتها فوق كل صندوق. العبها من الجوال.`,
  h1: 'لعبة عشرين سؤال بالعربي',
  crumb: 'القسم العام',
  og: '/og/general.jpg',
  ogAlt: 'لعبة عشرين سؤال بالعربي في القسم العام من لعبة الصندوق',
  files: ['client/src/InfoPages.tsx', 'content/items.json', 'content/questions.json'],
  play: { href: playSection('general'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, ...OTHER_SECTIONS('general').slice(0, 3)],
  body: () => (
    <>
      <p className="info-lead">
        تذكرون لعبة «عشرين سؤال»؟ واحد يفكر في شيء، والباقين يسألون أسئلة جوابها نعم أو لا حتى يعرفونه. القسم العام في الصندوق هو
        نفس الفكرة بس للمجموعة كاملة: كل واحد يخبّي شيئاً في صندوقه، وكل سؤال يجاوب عن كل الصناديق مرة وحدة.
      </p>
      <h2>وش الأشياء اللي تقدر تخبّيها؟</h2>
      <p>
        في القسم {count('general')} من الحياة اليومية: من البيت والمطبخ والسوق والمدرسة، والحيوانات والأكل والمواصلات. وهذه
        عشرون منها:
      </p>
      <Chips list={generalExamples(20)} />
      <p>
        والأشياء مقسّمة إلى فئات مثل الحيوانات والطعام والفواكه والخضار والمطبخ والأجهزة والأثاث والملابس والمواصلات، وفيه فئة «أشياء
        صعبة 🔥» لمن يبي يحيّر الكل.
      </p>
      <h2>أمثلة على الأسئلة</h2>
      <p>
        اللعبة فيها {qcount('general')}، وتفهم سؤالك لو كتبته بطريقتك: «ينأكل؟» أو «نلقاه في المطبخ؟» أو «يشتغل
        بالكهرباء؟». من أسئلتها:
      </p>
      <Questions list={asked(['هل هو كائن حي؟', 'هل يؤكل؟', 'هل يُلبس؟', 'هل يوجد في المطبخ؟', 'هل يعمل بالكهرباء؟', 'هل هو ساخن أو يعطي حرارة؟', 'هل نجده في المزرعة؟', 'هل يوضع في الجيب؟', 'هل له علاقة برمضان أو العيد؟', 'هل نأخذه معنا للكشتة أو البر؟', 'هل هو من التراث؟', 'هل نراه في السماء؟'], GENERAL_Q, 12)} />
      <h2>كيف تُلعب الجولة؟</h2>
      <RoundSteps one="شيئاً" example="جوال" question="هل يؤكل؟" />
      <Example>
        سارة خبّأت «جوال»، وفهد خبّأ «تمر»، ونورة خبّأت «قطة». سألت سارة «هل يؤكل؟» فطلعت «نعم» فوق صندوق فهد و«لا» فوق صندوق
        نورة. سأل فهد «هل هو كائن حي؟» فطلعت «نعم» فوق صندوق نورة و«لا» فوق صندوق سارة. وبعدها سألت نورة «هل يعمل بالكهرباء؟»
        وطلعت «نعم» فوق صندوق سارة. صار عند الكل خيوط كافية، وأول من يتجرأ ويخمّن صح يكشف صندوقاً.
      </Example>
      <SectionStart name="عام" id="general" />
      <SectionModes one="شيئاً" />
      <h2>ليش يحبها الكبار والصغار؟</h2>
      <p>
        الأسئلة بسيطة والأشياء معروفة للكل، فالأطفال يلعبون مع الكبار بنفس القوة، وفي نفس الوقت يتعلمون يفكرون بالتصنيف: حي أو
        جماد، يؤكل أو لا، في البيت أو خارجه. والضحك يبدأ لما يجي «أحياناً» على سؤال واضح، أو لما أحد يخبّي شيئاً صغيراً ويصمد
        للنهاية. ولمن يبي تحدي أكبر، فيه أشياء صعبة 🔥 مثل {hardExamples(3)}.
      </p>
    </>
  ),
};

const football: InfoPage = {
  path: sectionPage('football'),
  title: 'لعبة تخمين لاعبين كرة القدم: من هو اللاعب في الصندوق؟',
  description: `لعبة تخمين لاعبين كرة القدم بالعربي: ${count('football')} من السعودية والعرب والعالم، واسأل عن النادي والمركز والجنسية والبطولات حتى تعرف اللاعب المخبأ.`,
  h1: 'لعبة تخمين لاعبين كرة القدم',
  crumb: 'قسم اللاعبين',
  og: '/og/football.jpg',
  ogAlt: 'لعبة تخمين لاعبين كرة القدم في لعبة الصندوق',
  files: ['client/src/InfoPages.tsx', 'content/football/players.json', 'src/shared/football.ts'],
  play: { href: playSection('football'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, ...OTHER_SECTIONS('football').slice(0, 3)],
  body: () => {
    const qs = sectionQuestions('football');
    const famous = present(['سالم الدوسري', 'ماجد عبدالله', 'سامي الجابر', 'ياسر القحطاني', 'محمد الدعيع', 'ليونيل ميسي', 'كريستيانو رونالدو', 'محمد صلاح', 'كريم بنزيمة', 'رياض محرز', 'نيمار', 'بيليه', 'دييغو مارادونا', 'زين الدين زيدان', 'كيليان مبابي', 'إيرلينغ هالاند'], players, 16);
    return (
      <>
        <p className="info-lead">
          تحب الكورة وتعرف اللاعبين بالاسم؟ في قسم اللاعبين كل واحد يخبّي لاعب كرة قدم في صندوقه، حالي أو معتزل، والباقين يسألون عن
          ناديه ومركزه وجنسيته وبطولاته حتى يكشفونه.
        </p>
        <h2>لاعبون من السعودية والعالم</h2>
        <p>في القسم {count('football')}، من نجوم الدوري السعودي والمنتخب إلى أساطير العالم. منهم:</p>
        <Chips list={famous} />
        <h2>أسئلة عن النادي والمركز والجنسية</h2>
        <p>
          القسم فيه {qcount('football')}، وإجاباتها محسوبة من معلومات كل لاعب، حتى العمر يتحدّث كل يوم. من الأسئلة:
        </p>
        <Questions list={asked(['هل هو سعودي؟', 'هل هو لاعب عربي؟', 'هل ما زال يلعب حالياً؟', 'هل لعب في الدوري السعودي؟', 'هل يلعب الآن في الهلال؟', 'هل يلعب الآن في النصر؟', 'هل لعب لريال مدريد؟', 'هل لعب لبرشلونة؟', 'هل هو حارس مرمى؟', 'هل هو مهاجم؟', 'هل يلعب بالقدم اليسرى (أعسر)؟', 'هل لعب في كأس العالم؟', 'هل فاز بكأس العالم؟', 'هل فاز بالكرة الذهبية؟', 'هل عمره أكبر من 30 سنة؟'], qs, 15)} />
        <h2>كيف تُلعب الجولة؟</h2>
        <RoundSteps one="لاعباً" example={famous[0] ?? 'سالم الدوسري'} question="هل لعب في الدوري السعودي؟" />
        <Example>
          فهد خبّأ «سالم الدوسري»، وسارة خبّأت «كريستيانو رونالدو»، ونورة خبّأت «محمد صلاح». سألت نورة «هل هو سعودي؟» فطلعت «نعم»
          فوق صندوق فهد و«لا» فوق صندوق سارة. سأل فهد «هل لعب في الدوري السعودي؟» فطلعت «نعم» فوق صندوق سارة و«لا» فوق صندوق
          نورة. الحين سارة تعرف إن صندوق فهد لاعب سعودي، وتحتاج سؤالاً أو سؤالين عن المركز أو النادي قبل ما تخمّن.
        </Example>
        <SectionStart name="لاعبين" id="football" />
        <SectionModes one="لاعباً" />
        <h2>لمن يناسب هذا القسم؟</h2>
        <p>
          لكل من يتابع الدوري ويتناقش في المباريات: الشباب في الاستراحة، أو العائلة وقت المباراة الكبيرة. واللي ما يتابع كثير يقدر
          يلعب بعد، لأن الأسئلة العامة مثل الجنسية والمركز تكفي توصلك لأشهر الأسماء.
        </p>
        <h2>نصيحة للمشجعين</h2>
        <p>
          ابدأ بالجنسية أو «هل ما زال يلعب حالياً؟»، فهي تقسم الصناديق بسرعة، ثم انتقل للأندية والمراكز. وخلك ذكي في اختيار لاعبك:
          لاعب معروف لكن تنقّل بين أندية كثيرة يحيّرهم أكثر.
        </p>
      </>
    );
  },
};

const artistsPage: InfoPage = {
  path: sectionPage('artists'),
  title: 'لعبة تخمين المشاهير والفنانين: مطربين وممثلين عرب وعالميين',
  description: `لعبة تخمين المشاهير والفنانين: ${count('artists')} من المطربين والممثلين العرب والعالميين. اسأل عن البلد والمهنة والعمر وبداية المشوار حتى تعرف الفنان المخبأ.`,
  h1: 'لعبة تخمين المشاهير والفنانين',
  crumb: 'قسم الفنانين',
  og: '/og/artists.jpg',
  ogAlt: 'لعبة تخمين المشاهير والفنانين في لعبة الصندوق',
  files: ['client/src/InfoPages.tsx', 'content/artists/artists.json', 'src/shared/artists.ts'],
  play: { href: playSection('artists'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, ...OTHER_SECTIONS('artists').slice(0, 3)],
  body: () => {
    const qs = sectionQuestions('artists');
    const famous = present(['محمد عبده', 'عبدالمجيد عبدالله', 'راشد الماجد', 'أم كلثوم', 'فيروز', 'عبد الحليم حافظ', 'عمرو دياب', 'كاظم الساهر', 'نانسي عجرم', 'حسين الجسمي', 'أحلام الشامسي', 'عادل إمام', 'ناصر القصبي', 'شاكيرا', 'مايكل جاكسون', 'توم كروز'], artists, 16);
    return (
      <>
        <p className="info-lead">
          قسم الفنانين للي يعرفون الأغاني والمسلسلات والأفلام: كل لاعب يخبّي مطرباً أو ممثلاً في صندوقه، والباقين يسألون عن بلده
          ومهنته وعمره حتى يعرفونه. مناسب جداً للسهرات العائلية لأن كل جيل يعرف نجومه.
        </p>
        <h2>فنانون من كل الأجيال</h2>
        <p>في القسم {count('artists')} من العرب والعالم، من عمالقة الطرب إلى نجوم اليوم. منهم:</p>
        <Chips list={famous} />
        <h2>أسئلة عن البلد والمهنة والعمر</h2>
        <p>فيه {qcount('artists')}، والعمر محسوب من تاريخ الميلاد فيتحدّث تلقائياً. من الأسئلة:</p>
        <Questions list={asked(['هل هي امرأة؟', 'هل هو مطرب؟', 'هل هو ممثل؟', 'هل هو كوميدي؟', 'هل هو مقدم برامج؟', 'هل هو عربي؟', 'هل هو سعودي؟', 'هل هو مصري؟', 'هل هو على قيد الحياة؟', 'هل عمره بين 30 و45 سنة؟', 'هل وُلد في الثمانينات؟', 'هل بدأ مسيرته قبل 1980؟', 'هل كان عضواً في فرقة؟'], qs, 13)} />
        <h2>كيف تُلعب الجولة؟</h2>
        <RoundSteps one="فناناً" example={famous[0] ?? 'محمد عبده'} question="هل هو مطرب؟" />
        <Example>
          فهد خبّأ «محمد عبده»، وسارة خبّأت «أم كلثوم»، ونورة خبّأت «عادل إمام». سألت نورة «هل هي امرأة؟» فطلعت «نعم» فوق صندوق
          سارة و«لا» فوق صندوق فهد. سأل فهد «هل هو مصري؟» فطلعت «نعم» فوق صندوقي سارة ونورة. وبعدها سألت سارة «هل هو مطرب؟» وطلعت
          «نعم» فوق صندوق فهد و«لا» فوق صندوق نورة، فصار واضح إن نورة خبّت فناناً مصرياً مو مطرب.
        </Example>
        <SectionStart name="فنانين" id="artists" />
        <SectionModes one="فناناً" />
        <h2>لمن يناسب هذا القسم؟</h2>
        <p>
          للجمعات العائلية اللي فيها أكثر من جيل: الأب يعرف فنانين الطرب القديم، والأبناء يعرفون نجوم اليوم، وكل واحد يتحدى الثاني في
          جيله. ومناسب لمحبي المسلسلات والأفلام لأن الممثلين والكوميديين لهم حصة كبيرة.
        </p>
        <h2>فكرة للجمعة</h2>
        <p>
          خلّوا الكبار يخبّون فنانين زمان والصغار فنانين اليوم، وشوفوا مين يكشف جيل الثاني أول. وإذا الجولة طالت، سؤال «هل وُلد في
          الثمانينات؟» أو «هل بدأ مسيرته قبل 1980؟» يحسمها.
        </p>
        <p>
          وتذكّر إن الفنان ممكن يكون مطرباً وممثلاً بنفس الوقت، فلا تستبعد أحداً من أول «نعم». والأسئلة عن العمر محسوبة من سنة الميلاد،
          فتتغير إجاباتها مع الوقت بدون ما أحد يعدّلها.
        </p>
      </>
    );
  },
};

const citiesPage: InfoPage = {
  path: sectionPage('cities'),
  title: 'لعبة الدول والعواصم: خمّن العاصمة من القارة واللغة والبحر',
  description: `لعبة الدول والعواصم بالعربي: ${count('cities')} من كل القارات. اسأل عن القارة واللغة والبحر وعدد السكان حتى تعرف العاصمة المخبأة في الصندوق.`,
  h1: 'لعبة الدول والعواصم',
  crumb: 'قسم العواصم',
  og: '/og/cities.jpg',
  ogAlt: 'لعبة الدول والعواصم في لعبة الصندوق',
  files: ['client/src/InfoPages.tsx', 'content/cities/cities.json', 'src/shared/cities.ts'],
  play: { href: playSection('cities'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, ...OTHER_SECTIONS('cities').slice(0, 3)],
  body: () => {
    const qs = sectionQuestions('cities');
    const list = present(['الرياض', 'القاهرة', 'الدوحة', 'الرباط', 'بغداد', 'باريس', 'لندن', 'روما', 'طوكيو', 'بكين', 'نيودلهي', 'أنقرة', 'برازيليا', 'أوتاوا', 'كانبرا', 'نيروبي'], cities, 16);
    return (
      <>
        <p className="info-lead">
          لعبة الدول والعواصم في الصندوق تجمع المتعة والمعلومة: كل لاعب يخبّي عاصمة دولة في صندوقه، والباقين يسألون عن القارة واللغة
          والبحر وعدد السكان حتى يعرفونها. لعبة ممتعة للعائلة، وتعلّم الصغار جغرافيا العالم بدون ما يحسون.
        </p>
        <h2>عواصم من كل القارات</h2>
        <p>في القسم {count('cities')}، من عواصم الخليج والعالم العربي إلى أبعد جزيرة في المحيط. منها:</p>
        <Chips list={list} />
        <h2>أسئلة عن القارة واللغة والبحر</h2>
        <p>فيه {qcount('cities')}، تبدأ عامة ثم تضيق حتى الدولة نفسها. من الأسئلة:</p>
        <Questions list={asked(['هل هي في آسيا؟', 'هل هي في أفريقيا؟', 'هل هي في أوروبا؟', 'هل هي في الخليج؟', 'هل لغتهم الرسمية العربية؟', 'هل لغتهم الرسمية الإنجليزية؟', 'هل لغتهم الرسمية الفرنسية؟', 'هل هي على البحر؟', 'هل دولتها تطل على البحر المتوسط؟', 'هل يمر بها نهر؟', 'هل دولتها جزيرة أو جزر؟', 'هل يسكنها أكثر من مليون نسمة؟', 'هل دولتها في الاتحاد الأوروبي؟', 'هل كانت دولتها جزءاً من الاتحاد السوفيتي؟'], qs, 14)} />
        <h2>كيف تُلعب الجولة؟</h2>
        <RoundSteps one="عاصمة" example={list[0] ?? 'الرياض'} question="هل هي في آسيا؟" />
        <Example>
          فهد خبّأ «الرياض»، وسارة خبّأت «طوكيو»، ونورة خبّأت «القاهرة». سألت نورة «هل هي في آسيا؟» فطلعت «نعم» فوق صندوقي فهد
          وسارة. سأل فهد «هل يمر بها نهر؟» فطلعت «نعم» فوق صندوقي سارة ونورة. وبعدها سألت سارة «هل لغتهم الرسمية العربية؟» وطلعت
          «نعم» فوق صندوقي فهد ونورة. كل سؤال يضيّق الدائرة، والتخمين صار قريب.
        </Example>
        <SectionStart name="عواصم" id="cities" />
        <SectionModes one="عاصمة" />
        <h2>لمن يناسب هذا القسم؟</h2>
        <p>
          للعائلات اللي تبي لعبة فيها فائدة، وللطلاب اللي يذاكرون الجغرافيا، ولكل من يحب السفر ويعرف المدن. والأطفال يتعلمون مع كل جولة
          أسماء عواصم جديدة ومكانها في الخريطة بدون ما يحسون إنها مذاكرة.
        </p>
        <h2>نصيحة</h2>
        <p>
          ابدأ بالقارة، ثم اللغة، ثم البحر، فهذه الثلاثة تقسم العواصم بسرعة. وإذا تبي تحيّرهم، اختر عاصمة تختلف عن أشهر مدينة في
          دولتها، مثل {present(['أنقرة', 'كانبرا', 'أوتاوا', 'برازيليا'], cities, 2).map((n) => `«${n}»`).join(' أو ')}.
        </p>
        <p>
          وانتبه لأسئلة مثل «هل دولتها جزيرة أو جزر؟» و«هل يسكنها أكثر من مليون نسمة؟»، فهي تفرّق بين عواصم في نفس القارة ونفس
          اللغة. وبعد كل جولة، خذوا دقيقة تتكلمون عن العاصمة اللي انكشفت: وين مكانها، ووش أشهر شيء فيها. هنا تصير اللعبة درس جغرافيا
          ممتع بدون ما أحد ينتبه.
        </p>
      </>
    );
  },
};

const carsPage: InfoPage = {
  path: sectionPage('cars'),
  title: 'لعبة تخمين السيارات: من الموديل المخبأ في الصندوق؟',
  description: `لعبة تخمين السيارات للشباب والعائلة: ${count('cars')} من أشهر السيارات. اسأل عن الشركة والبلد والشكل والمحرك حتى تعرف السيارة المخبأة.`,
  h1: 'لعبة تخمين السيارات',
  crumb: 'قسم السيارات',
  og: '/og/cars.jpg',
  ogAlt: 'لعبة تخمين السيارات في لعبة الصندوق',
  files: ['client/src/InfoPages.tsx', 'content/cars/cars.json', 'src/shared/cars.ts'],
  play: { href: playSection('cars'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, ...OTHER_SECTIONS('cars').slice(0, 3)],
  body: () => {
    const qs = sectionQuestions('cars');
    const list = present(['لاندكروزر', 'كامري', 'باترول', 'هايلكس', 'كورولا', 'شاص', 'لكزس LX', 'جي كلاس', 'موستنج', 'تاهو', 'يوكن', 'سوناتا', 'أكسنت', 'جي تي آر', 'كابرس', 'تسلا موديل 3'], cars, 16);
    return (
      <>
        <p className="info-lead">
          تفرّق بين اللاندكروزر والباترول من صوت المكينة؟ قسم السيارات لك: كل لاعب يخبّي موديل سيارة في صندوقه، والباقين يسألون عن
          الشركة والبلد والشكل والمحرك حتى يعرفونها. وهو من أحلى الأقسام في الاستراحة مع الشباب.
        </p>
        <h2>موديلات يعرفها الكل</h2>
        <p>في القسم {count('cars')} من السيارات المعروفة في شوارعنا وفي العالم. منها:</p>
        <Chips list={list} />
        <h2>أسئلة عن الشركة والشكل والمحرك</h2>
        <p>فيه {qcount('cars')}، من بلد الصنع إلى نوع الوقود. من الأسئلة:</p>
        <Questions list={asked(['هل هي يابانية؟', 'هل هي ألمانية؟', 'هل هي أمريكية؟', 'هل هي كورية؟', 'هل هي من تويوتا؟', 'هل فيها دفع رباعي؟', 'هل هي ونيت (بيك أب)؟', 'هل هي سيدان (صالون بأربعة أبواب)؟', 'هل هي سيارة عائلية؟', 'هل هي سيارة فخمة؟', 'هل هي سيارة رياضية؟', 'هل هي كهربائية؟', 'هل هي هجينة (هايبرد)؟', 'هل تُستخدم كثيراً تاكسي أو في تطبيقات التوصيل؟'], qs, 14)} />
        <h2>كيف تُلعب الجولة؟</h2>
        <RoundSteps one="سيارة" example={list[0] ?? 'لاندكروزر'} question="هل فيها دفع رباعي؟" />
        <Example>
          فهد خبّأ «لاندكروزر»، وسارة خبّأت «كامري»، ونورة خبّأت «موستنج». سألت نورة «هل هي يابانية؟» فطلعت «نعم» فوق صندوقي فهد
          وسارة. سأل فهد «هل هي أمريكية؟» فطلعت «نعم» فوق صندوق نورة. وبعدها سألت سارة «هل فيها دفع رباعي؟» وطلعت «نعم» فوق صندوق
          فهد، فصار الكل يدور على سيارة يابانية بدفع رباعي.
        </Example>
        <SectionStart name="سيارات" id="cars" />
        <SectionModes one="سيارة" />
        <h2>لمن يناسب هذا القسم؟</h2>
        <p>
          لعشاق السيارات والطلعات والمعارض، وللشباب في الاستراحة والكشتات. والأسئلة عن البلد والشكل سهلة حتى على اللي ما يعرف كثير في
          السيارات، فالكل يقدر يشارك.
        </p>
        <h2>نصيحة</h2>
        <p>
          ابدأ ببلد الصنع ثم الشكل (سيدان، ونيت، جيب)، فهي تقسم السيارات بسرعة. وإذا تبي تحيّرهم، خبّ سيارة شركتها تصنع أشكالاً كثيرة.
        </p>
        <p>
          وبعد ما تعرف الشركة والشكل، أسئلة الاستخدام تحسم الموضوع: «هل هي سيارة عائلية؟» و«هل تُستخدم كثيراً تاكسي أو في تطبيقات
          التوصيل؟» و«هل هي سيارة فخمة؟». ولا تنسى إن فيه سيارات كلاسيكية توقف إنتاجها، فلا تفترض إن كل السيارات جديدة. والأحلى لما
          أحد يخبّي سيارة أبوه القديمة والكل يتذكر معها مشاوير زمان.
        </p>
      </>
    );
  },
};

const brandsPage: InfoPage = {
  path: sectionPage('brands'),
  title: 'لعبة تخمين الماركات: براندات سعودية وعالمية في الصندوق',
  description: `لعبة تخمين الماركات: ${count('brands')}، سعودية وعالمية، من المطاعم والبنوك والملابس والتقنية. اسأل عن المجال والبلد والسعر والشعار حتى تعرف الماركة.`,
  h1: 'لعبة تخمين الماركات',
  crumb: 'قسم البراندات',
  og: '/og/brands.jpg',
  ogAlt: 'لعبة تخمين الماركات في لعبة الصندوق',
  files: ['client/src/InfoPages.tsx', 'content/brands/brands.json', 'src/shared/brands.ts'],
  play: { href: playSection('brands'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, ...OTHER_SECTIONS('brands').slice(0, 3)],
  body: () => {
    const qs = sectionQuestions('brands');
    const list = present(['المراعي', 'البيك', 'مكتبة جرير', 'STC', 'مصرف الراجحي', 'هنقرستيشن', 'أرامكو', 'نادك', 'أبل', 'سامسونج', 'نايكي', 'أديداس', 'ماكدونالدز', 'ستاربكس', 'تويوتا', 'إيكيا'], brands, 16);
    return (
      <>
        <p className="info-lead">
          كل يوم نشوف عشرات الشعارات: في السوق والجوال والشارع. قسم البراندات يحوّلها للعبة: كل لاعب يخبّي ماركة في صندوقه، والباقين
          يسألون عن مجالها وبلدها وسعرها وشعارها حتى يعرفونها.
        </p>
        <h2>ماركات سعودية وعالمية</h2>
        <p>في القسم {count('brands')}، أغلبها نعرفه من حياتنا اليومية في السعودية والخليج. منها:</p>
        <Chips list={list} />
        <h2>أسئلة عن المجال والبلد والشعار</h2>
        <p>فيه {qcount('brands')}، من نوع النشاط إلى لون الشعار. من الأسئلة:</p>
        <Questions list={asked(['هل هي سعودية؟', 'هل هي أمريكية؟', 'هل هي مطعم أو وجبات سريعة؟', 'هل تبيع ملابس؟', 'هل هي بنك أو بطاقات دفع؟', 'هل تصنع جوالات؟', 'هل هي تطبيق أو موقع إنترنت؟', 'هل هي ماركة فخمة وغالية؟', 'هل شعارها أحمر؟', 'هل في شعارها حيوان؟', 'هل اسمها حروف أو اختصار؟', 'هل يستخدمها كثير من الناس يومياً؟'], qs, 12)} />
        <h2>كيف تُلعب الجولة؟</h2>
        <RoundSteps one="ماركة" example={list[0] ?? 'المراعي'} question="هل هي سعودية؟" />
        <Example>
          فهد خبّأ «المراعي»، وسارة خبّأت «أبل»، ونورة خبّأت «البيك». سألت نورة «هل هي سعودية؟» فطلعت «نعم» فوق صندوق فهد و«لا» فوق
          صندوق سارة. سأل فهد «هل هي مطعم أو وجبات سريعة؟» فطلعت «لا» فوق صندوق سارة و«نعم» فوق صندوق نورة. وبعدها سألت سارة «هل
          تبيع ملابس؟» وطلعت «لا» فوق صندوق فهد، فبدأت الدائرة تضيق على براند سعودي مو مطعم ولا ملابس.
        </Example>
        <SectionStart name="براندات" id="brands" />
        <SectionModes one="ماركة" />
        <h2>لمن يناسب هذا القسم؟</h2>
        <p>
          لكل الأعمار، لأن الماركات حولنا كل يوم: في الثلاجة وفي الجوال وفي الشارع. والصغار يعرفون شعارات أكثر مما تتوقع، فلا تستغرب
          إذا كشفوا صندوقك قبل الكبار.
        </p>
        <h2>نصيحة</h2>
        <p>
          اسأل عن المجال أولاً (أكل، ملابس، بنك، تقنية)، ثم البلد، ثم الشعار. وأسئلة الشعار مثل «هل شعارها أحمر؟» تفاجئ الكل، لأننا
          نشوف الشعارات كل يوم لكن ما ننتبه لألوانها.
        </p>
        <p>
          وفكّر في سعر الماركة ومكانها: «هل هي ماركة فخمة وغالية؟» يفرّق بين الماركات العادية والفخمة بسؤال واحد، و«هل يستخدمها كثير
          من الناس يومياً؟» يكشف الماركات اللي في كل بيت. وإذا وصلت لماركتين متشابهتين، اسأل عن الشعار أو الاسم قبل ما تخمّن، فالتخمين
          الغلط يكلّفك دورك.
        </p>
      </>
    );
  },
};

const freePlay: InfoPage = {
  path: PAGES.freePlay,
  title: 'لعبة أسئلة جماعية بدون حدود: اللعب الحر في لعبة الصندوق',
  description: 'لعبة أسئلة جماعية بدون حدود: في اللعب الحر تخبّي أي شيء يخطر في بالك وتسأل أي سؤال، واللاعبون يجاوبون عن صناديقهم بأنفسهم. مثالية للجمعات.',
  h1: 'لعبة أسئلة جماعية بدون حدود',
  crumb: 'اللعب الحر',
  og: '/og/free-play.jpg',
  ogAlt: 'اللعب الحر: لعبة أسئلة جماعية بدون حدود',
  files: ['client/src/InfoPages.tsx'],
  play: { href: playSection('free'), label: PLAY_LABEL },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, { href: sectionPage('general'), text: 'القسم العام بأسئلة جاهزة' }, { href: PAGES.harmony, text: 'صناديق التناغم' }],
  body: () => (
    <>
      <p className="info-lead">
        أحياناً تبي تخبّي شيئاً مو موجود في أي قائمة: اسم صاحبك، أكلة أمك المشهورة، أو موقف صار في الرحلة. اللعب الحر صُمّم لهذا:
        تخبّي أي شيء تكتبه، وتسأل أي سؤال، بدون قوائم ولا حدود.
      </p>
      <h2>وش الفرق عن باقي الأقسام؟</h2>
      <p>
        في الأقسام الثانية اللعبة تعرف الأشياء وتجاوب عنها بنفسها. في اللعب الحر اللعبة ما تعرف وش في صناديقكم، فكل لاعب يجاوب عن
        صندوقه بنفسه: يوصله السؤال ويختار نعم أو لا أو أحياناً، والإجابات تظهر للكل فوق الصناديق مثل العادة. وعند التخمين، صاحب
        الصندوق يحكم إذا كان التخمين صح.
      </p>
      <h2>أفكار تخبّونها</h2>
      <ul>
        <li>ناس تعرفونها كلكم: الجد، المدرس، جار الاستراحة.</li>
        <li>أماكن وذكريات: مطعم تحبونه، مدينة سافرتوا لها، يوم العيد.</li>
        <li>أي شيء من مسلسل أو فيلم أو لعبة شاهدتوها مع بعض.</li>
      </ul>
      <h2>كيف تُلعب؟</h2>
      <ol className="info-steps">
        <li>صاحب الغرفة يختار «اللعب الحر» من الأقسام في غرفة الانتظار.</li>
        <li>كل لاعب يكتب أي شيء يخبّيه في صندوقه.</li>
        <li>بالدور، كل واحد يكتب سؤالاً بكلامه، وكل لاعب يجاوب عن صندوقه.</li>
        <li>من يخمّن صندوق أحد، صاحب الصندوق يقول صح أو غلط. وآخر صندوق ما انكشف يفوز.</li>
      </ol>
      <h2>أسئلة تنفع في اللعب الحر</h2>
      <ul>
        <li>هل هو شخص؟ هل نعرفه كلنا؟ هل هو من العائلة؟</li>
        <li>هل هو مكان؟ هل رحناه مع بعض؟ هل هو داخل السعودية؟</li>
        <li>هل له علاقة بالأكل؟ هل هو شيء نستخدمه كل يوم؟</li>
        <li>هل صار قبل أكثر من سنة؟ هل له علاقة بالعيد أو رمضان؟</li>
      </ul>
      <p>ابدأ بالأسئلة العامة مثل «شخص أو مكان أو شيء؟» ثم ضيّق، مثل ما تسوي في أي لعبة تخمين.</p>
      <h2>مثال على جولة</h2>
      <p>
        فهد خبّأ «جدي»، وسارة خبّأت «رحلة أبها»، ونورة خبّأت «كيكة أمي». سألت نورة «هل هو شخص؟»: جاوب فهد «نعم» وجاوبت سارة «لا». سأل
        فهد «هل له علاقة بالأكل؟»: جاوبت نورة «نعم» وسارة «أحياناً»، والكل ضحك لأن الرحلة كانت كلها مطاعم. اللي يعرف تفاصيل حياتكم
        أكثر يفوز، وهذا اللي يخلي اللعب الحر ممتع بين الأهل والأصدقاء القريبين.
      </p>

      <h2>قاعدة الأمانة</h2>
      <p>
        بما إن كل واحد يجاوب عن صندوقه، اللعبة تعتمد على أمانتكم. والجميل إن هذا يفتح باب الضحك: لما أحد يجاوب «أحياناً» على سؤال
        غريب، الكل يبي يعرف وش اللي في صندوقه!
      </p>
      <h2>قواعد تتفقون عليها قبل البداية</h2>
      <ul>
        <li>هل مسموح تخبّون أسماء أشخاص من الجمعة نفسها، أو لازم من خارجها؟</li>
        <li>وش معنى «أحياناً»؟ الأفضل تستخدمونها لما تكون الإجابة فعلاً تعتمد على الموقف.</li>
        <li>كم تفصيلة لازم تكون صح عشان ينحسب التخمين؟ مثلاً «رحلة أبها» أو يكفي «أبها».</li>
      </ul>
      <h2>متى تختار اللعب الحر؟</h2>
      <p>
        إذا لعبتوا الأقسام الجاهزة كثير وتبون شيئاً جديداً، أو إذا كانت الجمعة لها موضوع خاص مثل العيد أو رحلة أو تخرج. وتقدرون
        تحددون موضوعاً قبل الجولة، مثل «أكلات» أو «أماكن زرناها»، عشان تكون الأسئلة أسهل. وإذا تبون لعبة جماعية ما تحتاج أي معلومات،
        جربوا <a href={PAGES.harmony}>صناديق التناغم</a>.
      </p>
    </>
  ),
};

const harmony: InfoPage = {
  path: PAGES.harmony,
  title: 'لعبة توافق الأفكار للجمعات: صناديق التناغم في الصندوق',
  description: `لعبة توافق الأفكار للجمعات: صناديق بفئات مثل وجبة ولاعب ومدينة، والكل يكتب أول شيء يجي في باله. ${countLabel(STATS.harmonyCategories, 'فئة')}، وكل ما تطابقتوا زادت نقاطكم.`,
  h1: 'لعبة توافق الأفكار للجمعات',
  crumb: 'صناديق التناغم',
  og: '/og/harmony.jpg',
  ogAlt: 'صناديق التناغم: لعبة توافق الأفكار للجمعات',
  files: ['client/src/InfoPages.tsx', 'src/shared/harmony.ts'],
  play: { href: '/?play=harmony#start', label: 'العب صناديق التناغم الآن 🚀' },
  related: [{ href: PAGES.howToPlay, text: 'طريقة لعب الكلاسيكي' }, { href: PAGES.freePlay, text: 'اللعب الحر' }, { href: PAGES.tvGuide, text: TV_GUIDE }],
  body: () => (
    <>
      <p className="info-lead">
        «صناديق التناغم» طريقة لعب مختلفة في الصندوق: ما فيه أسئلة ولا تخمين، بل سؤال واحد: كم مرة بتفكرون نفس التفكير؟ كل صندوق له
        فئة، والكل يكتب أول شيء يجي في باله، وبعدين تنفتح الصناديق ونشوف مين تطابق مع مين.
      </p>
      <h2>كيف تُلعب؟</h2>
      <ol className="info-steps">
        <li>صاحب الغرفة يختار «صناديق التناغم» من طرق اللعب، ويحدد عدد الصناديق (5 أو 7 أو 10).</li>
        <li>كل صندوق له فئة مثل «وجبة» أو «لاعب كرة» أو «مدينة»، والكل يكتب جوابه بسرعة قبل ما يخلص الوقت.</li>
        <li>الصناديق تنفتح واحد واحد، وتظهر إجابات الكل مع بعض. اللي كتبوا نفس الشيء يتجمعون.</li>
        <li>كل لاعب ياخذ نقطة عن كل لاعب ثاني كتب نفس جوابه، وفي النهاية تظهر الألقاب.</li>
      </ol>
      <h2>مثال سريع</h2>
      <p>
        صندوق فئته «وجبة»: فهد كتب «كبسة»، وسارة كتبت «كبسة»، ونورة كتبت «مندي». ينفتح الصندوق: فهد وسارة متطابقين، فكل واحد منهم
        ياخذ نقطة، ونورة ما تاخذ شيء. الصندوق اللي بعده فئته «مدينة»: الثلاثة كتبوا «الرياض»، فكل واحد ياخذ نقطتين لأنه تطابق مع
        اثنين. وهكذا حتى آخر صندوق، وبعدها تظهر النتائج والألقاب.
      </p>
      <h2>الفئات</h2>
      <p>فيها {countLabel(STATS.harmonyCategories, 'فئة')} جاهزة، وصاحب الغرفة يقدر يغيّر أي فئة أو يخلطها. منها:</p>
      <Chips list={HARMONY_CATEGORIES.slice(0, 18)} />
      <h2>الألقاب في النهاية (3 لاعبين أو أكثر)</h2>
      <ul>
        <li>👯 التوأم: أكثر اثنين تطابقت إجاباتهم، مع نسبة التوافق بينهم.</li>
        <li>🤝 روح الجماعة: صاحب أعلى نقاط، اللي يفكر مثل الأغلبية.</li>
        <li>🦄 المختلف: اللي تفكيره ما يشبه أحد (مع 3 لاعبين أو أكثر).</li>
      </ul>
      <p>وإذا كنتم اثنين بس، ما فيه ألقاب ولا فائز: تظهر نسبة تناغمكم (كم صندوق كتبتم فيه نفس الإجابة) مع جملة تقييم، من «بداية تناغم» إلى «توأم روح».</p>
      <h2>وش الفرق عن الصندوق الكلاسيكي؟</h2>
      <p>
        في الكلاسيكي كل واحد يحاول يكشف صناديق الباقين، يعني فيه منافسة وفيه خاسر. في التناغم الكل يكتب بنفس الوقت، والهدف إنك
        تفكر مثل الآخرين مو إنك تغلبهم، فالجو أهدأ وأضحك. ما فيه أسئلة ولا تخمين ولا أدوار، فيقدر يلعبها حتى اللي يحس إن ألعاب
        الأسئلة صعبة عليه، والجولة تخلص بسرعة.
      </p>
      <h2>أدوات صاحب الغرفة</h2>
      <ul>
        <li>يختار عدد الصناديق، ويخلط الفئات إذا ما عجبته، أو يكتب فئة من عنده مثل «شيء في مجلسنا» أو «اسم مدرس».</li>
        <li>وقت فتح الصناديق، إذا كتب اثنين نفس الشيء بطريقتين مختلفتين مثل «برجر» و«همبرقر»، يقدر يجمع الإجابتين فتنحسب متطابقة.</li>
        <li>هو اللي ينتقل للصندوق اللي بعده، فيعطي الكل وقت يضحكون ويتناقشون قبل ما يكملون.</li>
      </ul>
      <h2>فئات تكتبونها بأنفسكم</h2>
      <p>
        أحلى جولات التناغم هي اللي فئاتها من حياتكم: «أكلة الوالدة المشهورة»، «أكثر واحد يتأخر»، «مكان الطلعة الجاية». هذي الفئات
        تخلي التطابق أصعب والضحك أكثر، لأن كل واحد يشوف الموضوع من زاويته.
      </p>
      <h2>نصائح للتطابق</h2>
      <ul>
        <li>اكتب أول شيء يجي في بالك، لا تفكر كثير: الأغلبية عادة تكتب الجواب المشهور.</li>
        <li>فكّر في اللي حولك: في جمعة سعودية، «القهوة» أقرب من «الشاي» في فئة «مشروب».</li>
        <li>انتبه للكتابة: اللعبة تتسامح مع اختلافات بسيطة في الكتابة، لكن الاسم المختلف تماماً ما يتطابق.</li>
      </ul>
      <h2>ليش تناسب الجمعات؟</h2>
      <p>
        ما تحتاج معلومات ولا ذكاء خاص، فالكل يلعب بنفس القوة من الجد للأحفاد. والضحك الحقيقي يجي لما تنفتح الصناديق: ليش كتبت
        «كبسة» وكلنا كتبنا «مندي»؟ ومين اللي كتب نفس جوابك في كل صندوق؟ جربوها على التلفزيون والكل يشوف
        الإجابات مع بعض (<a href={PAGES.tvGuide}>{TV_GUIDE}</a>).
      </p>
      <p>
        وتنفع مع الأعداد الكبيرة: كل ما زاد عدد اللاعبين زادت فرص التطابق والمفاجآت. وجولة كاملة بعشر صناديق تاخذ دقائق قليلة، فتقدرون
        تلعبونها بين جولات الصندوق الكلاسيكي أو في آخر السهرة.
      </p>
    </>
  ),
};

const tvGuide: InfoPage = {
  path: PAGES.tvGuide,
  title: 'ألعاب جماعية على شاشة التلفزيون: اعرض لعبة الصندوق للكل',
  description: 'ألعاب جماعية على شاشة التلفزيون: افتح لعبة الصندوق على متصفح التلفزيون أو اللابتوب، واربطها برقم من جوالك، والكل يلعب من جواله وهو يتابع الشاشة.',
  h1: 'ألعاب جماعية على شاشة التلفزيون',
  crumb: 'اللعب على التلفزيون',
  og: '/og/tv-guide.jpg',
  ogAlt: 'لعبة الصندوق على شاشة التلفزيون',
  files: ['client/src/InfoPages.tsx', 'client/src/Screen.tsx', 'client/src/TvCast.tsx'],
  play: { href: '/tv', label: TV_ACTION },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب كاملة' }, { href: PAGES.harmony, text: 'صناديق التناغم على التلفزيون' }, { href: '/', text: 'ابدأ غرفة من الجوال' }],
  body: () => (
    <>
      <p className="info-lead">
        أحلى طريقة تلعبون فيها الصندوق في المجلس: الصناديق والأسئلة على شاشة التلفزيون الكبيرة، وكل واحد يلعب من جواله. الشاشة تعرض
        اللعبة فقط، وما تكشف صندوق أحد أبداً.
      </p>
      <h2>اللي تحتاجه</h2>
      <ul>
        <li>تلفزيون ذكي فيه متصفح، أو لابتوب موصول بالتلفزيون، أو أي شاشة فيها متصفح.</li>
        <li>جوال لكل لاعب، وإنترنت على الأجهزة كلها.</li>
      </ul>
      <h2>الخطوات</h2>
      <ol className="info-steps">
        <li>افتح متصفح التلفزيون واكتب albox.fun/tv. يظهر لك رقم من 4 أرقام ورمز QR.</li>
        <li>من جوال صاحب الغرفة: امسح رمز QR بكاميرا الجوال، أو أنشئ الغرفة واضغط «📺 اعرض على التلفزيون» واكتب الرقم الظاهر.</li>
        <li>تنتقل الشاشة للغرفة مباشرة، ويظهر عليها رمز QR ثاني يمسحه باقي اللاعبين ليدخلون الغرفة.</li>
        <li>العبوا كالعادة من الجوالات، والأسئلة والإجابات تظهر على التلفزيون للكل.</li>
      </ol>
      <h2>طرق ثانية للعرض</h2>
      <p>
        إذا متصفح جوالك يدعم Chromecast تقدر ترسل اللعبة للتلفزيون مباشرة من نفس الزر. وإذا عندك لابتوب موصول بالشاشة، افتح منه
        صفحة العرض وخله على الشاشة. لا تعكس شاشة جوالك على التلفزيون، لأنها بتكشف صندوقك للكل!
      </p>
      <p>
        وصاحب الغرفة يلعب من جواله مثل الباقين، فالتلفزيون مجرد شاشة عرض. يعني ما يحتاج أحد يجلس جنب التلفزيون أو يتحكم فيه أثناء
        اللعب، والشاشة تتحدث لحالها مع كل سؤال وإجابة.
      </p>
      <h2>وش يظهر على الشاشة؟</h2>
      <ul>
        <li>في غرفة الانتظار: رمز QR للانضمام، وأسماء اللاعبين وشخصياتهم ومن هو جاهز.</li>
        <li>أثناء اللعب: الصناديق كلها، والسؤال الحالي، والإجابات فوق كل صندوق، ودور مين الحين.</li>
        <li>بعد كل جولة: الفائز والترتيب والنقاط المجمعة للسهرة.</li>
        <li>في صناديق التناغم: الفئة، وبعدها إجابات الكل مع بعض لما ينفتح الصندوق.</li>
      </ul>
      <p>وما يظهر عليها أبداً وش في صندوق أي لاعب قبل ما ينكشف، فالكل يقدر يشوف الشاشة بدون خوف.</p>
      <h2>أفكار للعب على الشاشة</h2>
      <ul>
        <li>في العزايم والعيد: حطوا الشاشة في المجلس، وخلوا الكبار يتابعون ويشجعون حتى لو ما لعبوا.</li>
        <li>في الاستراحة مع الشباب: <a href={sectionPage('football')}>قسم اللاعبين</a> أو <a href={sectionPage('cars')}>السيارات</a> على الشاشة الكبيرة يشعل المنافسة.</li>
        <li>مع الأطفال: <a href={sectionPage('general')}>القسم العام</a> سهل، والصور والإجابات الكبيرة تساعدهم يتابعون.</li>
      </ul>
      <h2>إذا ما اشتغلت</h2>
      <ul>
        <li>تأكد إن الرقم المكتوب هو نفس الرقم الظاهر على التلفزيون، فالرقم يتجدد كل فترة.</li>
        <li>إذا كان متصفح التلفزيون قديماً جداً، جرب لابتوب موصولاً بالشاشة أو جهاز بث فيه متصفح حديث.</li>
        <li>إذا انقطع الإنترنت عن التلفزيون، أعد فتح الصفحة واربطها من جديد، واللعبة نفسها تكمل من الجوالات بدون ما تتأثر.</li>
      </ul>
      <h2>ليش التلفزيون يفرق؟</h2>
      <p>
        لما تكون الإجابات على الشاشة الكبيرة، الكل يشوف ردود فعل بعض، وتصير اللعبة مثل برنامج مسابقات في المجلس. وهي مناسبة جداً
        لصناديق التناغم، لأن لحظة فتح الصناديق تصير أمام الكل. وحتى في الأقسام العادية، الشاشة تعرض الأسئلة والإجابات فوق كل صندوق
        والترتيب بعد كل جولة، فالكبار اللي ما يحبون يدققون في الجوال يتابعون بسهولة.
      </p>
    </>
  ),
};

const about: InfoPage = {
  path: PAGES.about,
  title: 'لعبة الصندوق Albox: لعبة جماعية عربية للعائلة والأصدقاء',
  description: 'تعرّف على لعبة الصندوق Albox: لعبة أسئلة وتخمين جماعية عربية تُلعب من الجوال بدون تحميل، صُنعت لتجمع العائلة والأصدقاء على شاشة وحدة.',
  h1: 'لعبة الصندوق Albox',
  crumb: 'عن الصندوق',
  og: '/og/about.jpg',
  ogAlt: 'لعبة الصندوق Albox',
  files: ['client/src/InfoPages.tsx', 'site.config.json'],
  play: { href: '/#start', label: 'ابدأ اللعب الآن 🚀' },
  related: [{ href: PAGES.howToPlay, text: 'طريقة اللعب' }, { href: PAGES.privacy, text: 'الخصوصية والشروط' }, { href: '/', text: 'الصفحة الرئيسية' }],
  body: () => (
    <>
      <p className="info-lead">
        الصندوق (Albox) لعبة أسئلة وتخمين جماعية بالعربي، تُلعب من متصفح الجوال بدون تحميل، ومعها شاشة للتلفزيون. هدفها بسيط: لعبة
        تجمع العائلة والأصدقاء في السهرة، يلعبها الكبير والصغير، بلغتنا ولهجتنا.
      </p>
      <h2>ليش صنعنا الصندوق؟</h2>
      <p>
        أغلب ألعاب الجمعات الإلكترونية بالإنجليزي، أو تحتاج تحميل وتسجيل لكل لاعب. أردنا لعبة تفتحها بلمسة، وترسل رابطها في القروب،
        وخلال دقيقة الكل يلعب. وأردنا أسئلة تفهم «ينأكل؟» و«نلقاه في المطبخ؟»، وأقساماً من حياتنا: من الكبسة إلى سالم الدوسري.
      </p>
      <h2>وش فيها اليوم؟</h2>
      <ul>
        <li>{countLabel(STATS.sections, 'قسم')} فيها {roundCountLabel(STATS.totalItems, 'شيء')} و{roundCountLabel(STATS.totalQuestions, 'سؤال')}.</li>
        <li>ثلاث طرق لعب: الكلاسيكي، وتحدي الصندوق الواحد، وصناديق التناغم.</li>
        <li>من لاعبَين إلى {countLabel(MAX_PLAYERS, 'لاعب')}، مع شاشة تلفزيون وكروت مساعدة.</li>
      </ul>
      <p>ونضيف أشياء وأسئلة جديدة باستمرار، كثير منها من اقتراحات اللاعبين أنفسهم.</p>
      <h2>لمن صُنعت؟</h2>
      <p>
        للعائلة في جمعة الويكند، وللأصدقاء في الاستراحة، ولزملاء العمل في الفعاليات، ولأي مجموعة تبي تضحك مع بعض. تشتغل على أي جوال
        فيه متصفح، آيفون أو أندرويد، فما يحتاج أحد يحمّل شيئاً أو ينشئ حساباً ليلعب.
      </p>
      <h2>كيف نجهّز المحتوى؟</h2>
      <p>
        كل شيء في اللعبة له إجابات مراجعة على كل سؤال. وفي أقسام اللاعبين والفنانين والعواصم والسيارات والبراندات، نحفظ معلومات كل
        اسم (مثل الجنسية والنادي وسنة الميلاد)، واللعبة تحسب الإجابات منها، فالعمر مثلاً يتحدّث كل يوم بدون تدخل. والكلمات اللي يكتبها
        اللاعبون ولا تعرفها اللعبة نراجعها ونضيف المناسب منها.
      </p>
      <h2>خصوصيتك</h2>
      <p>
        ما تحتاج حساباً لتلعب، ولا نطلب منك أكثر من اسم تختاره للعب. وتفاصيل ما نحفظه وما لا نحفظه موجودة في
        <a href={PAGES.privacy}> صفحة الخصوصية والشروط</a>.
      </p>
      <h2>ليش اسمها «الصندوق»؟</h2>
      <p>
        لأن كل شيء في اللعبة يبدأ بصندوق مقفل: تخبّي فيه سرك، والكل يحاول يفتحه. وكل لاعب له صندوق بشخصية خاصة، ولحظة فتح الصندوق
        هي أحلى لحظة في الجولة.
      </p>
      <h2>مجانية؟</h2>
      <p>
        نعم، تقدر تبدأ اللعب مجاناً بدون حساب، ومن تدعوهم يدخلون الغرفة مجاناً دائماً. وفيه اشتراك اختياري لصاحب الغرفة يفتح الأقسام
        والمزايا اللي عليها قفل 🔒، والسعر يظهر داخل اللعبة قبل أي دفع، فما فيه مفاجآت.
      </p>
      {site.maker && (
        <>
          <h2>من صنع الصندوق؟</h2>
          <p>
            الصندوق من صنع <strong dir="ltr">{site.maker}</strong>. نطوّر اللعبة باستمرار، ونضيف لها أقساماً وأسئلة جديدة، وكثير منها
            يبدأ من اقتراحات اللاعبين ورسائلهم.
          </p>
        </>
      )}
      <h2>تواصل معنا</h2>
      <p>
        لأي اقتراح أو ملاحظة أو مشكلة، <a href={PAGES.contact}>راسلنا من صفحة «راسلنا»</a> وتصلنا رسالتك مباشرة، ونرد على من يكتب بريده.
      </p>
    </>
  ),
};

/** Every page, in the order of the sitemap. */
export const INFO_PAGES: InfoPage[] = [howToPlay, general, football, artistsPage, citiesPage, carsPage, brandsPage, freePlay, harmony, tvGuide, about];

/** One page: brand, breadcrumb, H1, the play button, the text, links to other pages, the footer. */
export function InfoPageView({ page }: { page: InfoPage }) {
  return (
    <div className="app">
      <main className="info-page">
        <header className="info-head">
          <a className="info-brand" href="/">
            <BrandBox size={56} alt="شعار لعبة الصندوق" priority />
            <span>لعبة الصندوق</span>
          </a>
        </header>
        <nav className="crumbs" aria-label="مسار الصفحة">
          <ol>
            <li><a href="/">الرئيسية</a></li>
            <li aria-current="page">{page.crumb}</li>
          </ol>
        </nav>
        <h1>{page.h1}</h1>
        <a className="btn primary info-play" href={page.play.href}>{page.play.label}</a>
        {page.body()}
        <a className="btn primary info-play" href={page.play.href}>{page.play.label}</a>
        <section className="info-related" aria-labelledby="related">
          <h2 id="related">صفحات قد تهمك</h2>
          <ul>{page.related.map((r) => <li key={r.href}><a href={r.href}>{r.text}</a></li>)}</ul>
        </section>
        <SiteFooter />
      </main>
    </div>
  );
}
