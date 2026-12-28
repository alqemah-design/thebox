// Front page sections around the start card, the site footer, and the short guided tour.
// Every number here comes from content/ at build time (__SITE_STATS__, see src/shared/siteStats.ts).
import { useEffect, useRef, useState } from 'react';
import { SeasonRibbon } from './look';
import { GiftBox } from './GiftBox';
import { isApp } from './platform';
import { SECTION_LABELS } from '../../src/shared/sectionLabels';
import { countLabel, roundCountLabel, type Noun } from '../../src/shared/countLabel';
import type { SectionId } from '../../src/shared/types';
import { MAX_PLAYERS } from '../../src/shared/limits';
import { activeSocial, socialLabel } from '../../src/shared/social';
import { SOCIAL_ICONS } from './socialIcons';
import { BrandBox, modePic, modeSrcSet } from './Brand';

const STATS = __SITE_STATS__;
/** «أكثر من 1300 شيء»، «أكثر من 900 سؤال». */
const TOTAL_ITEMS = roundCountLabel(STATS.totalItems, 'شيء');
const TOTAL_QUESTIONS = roundCountLabel(STATS.totalQuestions, 'سؤال');
/** Plan prices from src/server/plans.ts (see siteStats.ts): «9 ريال». */
export const PLAN_PRICE = Object.fromEntries(STATS.offer.plans.map((p) => [p.id, p.price])) as Record<string, string>;

/** The public pages (footer and links between pages). */
export const PAGES = {
  home: '/',
  howToPlay: '/how-to-play',
  harmony: '/harmony',
  freePlay: '/free-play',
  tvGuide: '/tv-guide',
  about: '/about',
  privacy: '/privacy',
  contact: '/contact',
  pricing: '/pricing',
} as const;

/** The TV links, the same words on every page: the action opens /tv, the guide explains how. */
export const TV_ACTION = '📺 اعرض على التلفزيون';
export const TV_GUIDE = 'كيف تعرضها على التلفزيون';

/** Each section's own page. */
export const sectionPage = (id: SectionId) => (id === 'free' ? PAGES.freePlay : `/sections/${id}`);

/** Big hero at the top of the home page. */
export function LandingHero({ onStart, onTour }: { onStart: () => void; onTour: () => void }) {
  return (
    <header className="hero">
      <SeasonRibbon />
      <BrandBox className="hero-logo" size={220} alt="شعار لعبة الصندوق" priority />
      <h1 className="hero-title">لعبة الصندوق: لعبة أسئلة وتخمين جماعية للعائلة والأصدقاء</h1>
      {PLAN_PRICE.night && <p className="hero-price" data-testid="hero-price">ابدأ مجاناً، والليلة الكاملة لكل الجمعة بـ {PLAN_PRICE.night}، والمضيف بس يدفع</p>}
      <p className="hero-tagline">
        الصندوق لعبة جماعية بالعربي تجمع العائلة والأصدقاء أونلاين: كل لاعب يخبّئ شيئاً في صندوقه، وبالدور تسألون
        أسئلة بكلامكم، والإجابة تظهر فوق كل صندوق، وآخر صندوق ما انكشف يفوز. من أمتع الألعاب الجماعية للعائلة في
        السهرات والجمعات، وتلعبونها من الجوال بدون تحميل. فيها {TOTAL_ITEMS} و{TOTAL_QUESTIONS} جاهز
        في {countLabel(STATS.sections, 'قسم')}، منها اللعب الحر اللي تكتبون فيه أي شيء تبونه.
      </p>
      <ul className="hero-badges" aria-label="مزايا سريعة">
        <li>👨‍👩‍👧‍👦 من 2 إلى {countLabel(MAX_PLAYERS, 'لاعب')}</li>
        <li>📱 من الجوال بدون تحميل</li>
        <li>🗣️ بالعربي وبلهجتك</li>
      </ul>
      <div className="hero-actions">
        <button className="btn primary hero-cta" onClick={onStart}>ابدأ اللعب الآن 🚀</button>
        <div className="hero-secondary">
          {!isApp && <a className="btn tv-btn" href="/tv">{TV_ACTION}</a>}
          <button className="btn" onClick={onTour}>🎬 جولة تعريفية</button>
        </div>
      </div>
    </header>
  );
}

/**
 * The phone app's top: the logo, a short title and «؟ كيف نلعب» (the short tour). No long text,
 * prices or questions: those stay on the website for search engines.
 */
export function AppHero({ onTour }: { onTour: () => void }) {
  return (
    <header className="hero app-hero" data-testid="app-hero">
      <SeasonRibbon />
      <BrandBox className="hero-logo" size={160} alt="شعار لعبة الصندوق" priority />
      <h1 className="hero-title">لعبة الصندوق</h1>
      <p className="app-hero-sub">أسئلة وتخمين جماعية للعائلة والأصدقاء</p>
      <button type="button" className="btn small ghost app-how" onClick={onTour} data-testid="app-how">
        <span className="help-btn" aria-hidden="true">؟</span> كيف نلعب
      </button>
    </header>
  );
}

/** The phone app's foot: the privacy page (a store rule), «راسلنا» and the version. */
export function AppFooter() {
  return (
    <footer className="app-footer" data-testid="app-footer">
      <a href={PAGES.privacy}>الخصوصية والشروط</a> · <a href={PAGES.contact}>راسلنا</a>
      <p className="footer-version" data-testid="app-release">النسخة <span dir="ltr">{__APP_RELEASE__}</span></p>
    </footer>
  );
}

const STEPS = [
  {
    theme: 3, title: 'أنشئ غرفة لعب (روم)',
    text: 'اضغط «إنشاء غرفة جديدة»، واكتب اسمك، واختر شخصيتك. بعدها أرسل الرابط أو الكود (4 أحرف) لأهلك وأصحابك، وكل واحد يدخل من جواله.',
  },
  {
    theme: 4, title: 'خبّئ شيئاً في صندوقك',
    text: 'كل لاعب يختار شيئاً ويخبّيه في صندوقه بدون ما يشوفه أحد. ملعقة، أو جمل، أو لاعب مثل سالم الدوسري، حسب القسم اللي اخترتوه.',
  },
  {
    theme: 5, title: 'اسأل وخمّن',
    text: 'في دورك اكتب سؤالك بكلامك مثل «ينأكل؟»، والإجابة تظهر فوق كل صندوق: نعم أو لا أو أحياناً. إذا عرفت وش في صندوق أحد خمّنه واكشفه، وآخر صندوق مغلق يفوز.',
  },
];

const MODES = [
  {
    id: 'classic', title: 'الكلاسيكي', link: PAGES.howToPlay, linkText: 'طريقة لعب الكلاسيكي بالتفصيل',
    text: 'كل واحد يخبّي شيئاً في صندوقه، والكل يحاول يكشف صناديق الباقين بالأسئلة والتخمين. الصندوق اللي ينكشف يطلع صاحبه، وآخر صندوق ما انكشف يفوز. الأنسب للجمعات الكبيرة.',
  },
  {
    id: 'challenge', title: 'تحدي الصندوق الواحد', link: `${PAGES.howToPlay}#challenge`, linkText: 'قواعد تحدي الصندوق الواحد',
    text: 'اللعبة تخبّي شيئاً عشوائياً في صندوق واحد، والكل يسأل بالدور. أول من يخمّن صح يفوز، والتخمين الغلط يخسّرك دورك الجاي. سريع وممتع حتى للاعبَين فقط.',
  },
  {
    id: 'harmony', title: 'صناديق التناغم', link: PAGES.harmony, linkText: 'تعرّف على صناديق التناغم',
    text: `صناديق بفئات مثل «وجبة» و«لاعب» و«مدينة»، والكل يكتب أول شيء يجي في باله بنفس الوقت. كل ما تطابقت إجاباتكم زادت نقاطكم، وفي النهاية تعرفون مين أكثر اثنين أفكارهم متشابهة. فيها ${countLabel(STATS.harmonyCategories, 'فئة')}.`,
  },
];

const SECTION_ORDER: SectionId[] = ['general', 'football', 'artists', 'cities', 'cars', 'brands', 'free'];
/** One line per section for its card (the count is added from the content). */
const SECTION_TEXT: Record<SectionId, string> = {
  general: 'أشياء من البيت والمطبخ والسوق والحيوانات والأكل، من الملعقة والكبسة إلى سحاب البنطلون.',
  football: 'لاعبون حاليون ومعتزلون من السعودية والعالم: الجنسية والنادي والمركز والبطولات.',
  artists: 'مطربون وممثلون عرب وعالميون: البلد والمهنة والعمر وبداية المشوار.',
  cities: 'عواصم دول العالم: القارة واللغة والبحر وعدد السكان.',
  cars: 'موديلات السيارات المعروفة: الشركة والبلد والشكل والفئة والمحرك.',
  brands: 'ماركات سعودية وعالمية: المجال والبلد والسعر والشعار.',
  free: 'اكتب أي شيء تخبّيه واسأل أي سؤال، واللاعبون يجاوبون عن صناديقهم بأنفسهم.',
};

const sectionCount = (id: SectionId) => {
  if (id === 'free') return 'بلا حدود: أنتم تكتبون الأشياء والأسئلة';
  const one = (id === 'general' ? 'شيء' : SECTION_LABELS[id].one) as Noun;
  return `${countLabel(STATS.items[id], one)} و${countLabel(STATS.questions[id], 'سؤال')}`;
};

const FEATURES = [
  { icon: '⚽', title: 'قسم كرة القدم', text: `خبّئ واحداً من ${countLabel(STATS.items.football, 'لاعب')}، حاليين ومعتزلين، واسأل عن جنسيته وناديه ومركزه وبطولاته: من ميسي وسالم الدوسري إلى بيليه وماجد عبدالله.` },
  { icon: '🃏', title: 'كروت المساعدة', text: 'قبل كل جولة يسحب كل لاعب كرتاً سرياً: يحجب صندوقه، أو يقفله، أو يسكت لاعباً، أو يسأل سؤالاً سرياً.' },
  { icon: '📺', title: 'شاشة التلفزيون', text: 'اعرض اللعبة على التلفزيون أو اللابتوب ليتابعها الجميع، والكل يلعب من جواله.' },
  { icon: '🗣️', title: 'اسأل بلهجتك', text: '«ينأكل؟»، «فيه حديد؟»، «نلقاه في المطبخ؟»: اللعبة تفهم سؤالك وتختار الأقرب.' },
  { icon: '🔥', title: `${TOTAL_ITEMS} و${TOTAL_QUESTIONS}`, text: `في القسم العام وحده ${countLabel(STATS.items.general, 'شيء')} و${countLabel(STATS.questions.general, 'سؤال')}، من الملعقة والجمل والكبسة إلى بذور البطيخ لمن يحب التحدي.` },
  { icon: '📲', title: 'تطبيق على جوالك', text: 'ثبّت اللعبة على الشاشة الرئيسية وافتحها بلمسة، بدون متجر.' },
  { icon: '🔊', title: 'أصوات وحماس', text: 'نغمة واهتزاز عند دورك، وصوت لفتح الصناديق والفوز.' },
  { icon: '🏆', title: 'إحصائيات الجولات', text: 'ترتيب ونقاط لكل جولة، ومجموع لكل السهرة.' },
];

/** Lines about installing from the browser: not shown inside the store app. */
const WEB_ONLY = new Set(['تطبيق على جوالك', 'هل أحتاج تحميل تطبيق؟']);

/**
 * Common questions: shown on the page and, word for word, as FAQ structured data for search engines
 * (scripts/prerender.mjs). Keep the answers true whatever the owner sets in the admin panel.
 */
export const FAQ: { q: string; a: string }[] = [
  { q: 'ما هي لعبة الصندوق؟', a: 'لعبة أسئلة وتخمين جماعية بالعربي: كل لاعب يخبّئ شيئاً في صندوقه، وبالدور يسأل الجميع أسئلة بكلامهم، والإجابة تظهر فوق كل صندوق. من يُكشف صندوقه يخرج، وآخر صندوق مغلق يفوز.' },
  { q: 'كم عدد اللاعبين؟', a: `من لاعبَين إلى ${countLabel(MAX_PLAYERS, 'لاعب')} في الغرفة الواحدة، كل واحد من جواله.` },
  { q: 'هل أحتاج تحميل تطبيق؟', a: 'لا، اللعبة تعمل في متصفح الجوال مباشرة. ويمكنك تثبيتها على الشاشة الرئيسية لتفتحها بلمسة مثل أي تطبيق.' },
  { q: 'هل تعمل على الآيفون والأندرويد؟', a: 'نعم، تعمل على الآيفون والأندرويد والآيباد واللابتوب، في أي متصفح حديث مثل سفاري وكروم. ولا يحتاج أحد نفس نوع الجوال، فكل لاعب يدخل من جهازه.' },
  { q: 'هل اللعب مجاني؟', a: 'نعم، تقدر تبدأ اللعب مجاناً من المتصفح، ومن تدعوهم يدخلون الغرفة مجاناً دائماً بدون أي تسجيل. وفيه اشتراك اختياري لصاحب الغرفة فقط إذا أراد مزايا أكثر.' },
  { q: 'ما الفرق بين اللعب المجاني والاشتراك؟', a: `اللعب المجاني يكفي لسهرة كاملة: تنشئ غرفة وتدعو أهلك وأصحابك. والاشتراك لصاحب الغرفة فقط، ويفتح إنشاء غرف بلا حدود حتى ${countLabel(MAX_PLAYERS, 'لاعب')}، وكل الأقسام والمزايا التي عليها قفل 🔒، ومن تدعوهم يلعبون مجاناً. الأسعار: ${STATS.offer.plans.map((p) => `${p.name} بـ ${p.price}`).join('، و')}. وإذا تبي قسماً مدفوعاً واحداً بس، تشتريه وحده بـ ${STATS.offer.pack} مرة واحدة ويبقى لك. والسعر النهائي يظهر قبل الدفع.` },
  { q: 'هل نقدر نلعب وكل واحد في بيته؟', a: 'نعم، كل لاعب يدخل الغرفة من جواله أينما كان، والصناديق والأسئلة تظهر للجميع في نفس اللحظة. وللضحك والحماس شغّلوا مكالمة صوتية أو مكالمة فيديو جماعية وأنتم تلعبون.' },
  { q: 'كيف أدعو أصدقائي؟', a: 'بعد ما تنشئ الغرفة يظهر لك كود من 4 أحرف ورابط دعوة. أرسل الرابط في الواتساب أو أي محادثة، ومن يفتحه يكتب اسمه ويدخل مباشرة، أو يكتب الكود في صفحة اللعبة.' },
  { q: 'هل يمكن عرض اللعبة على التلفزيون؟', a: 'نعم، افتح albox.fun/tv على متصفح التلفزيون واكتب الرقم الظاهر من داخل اللعبة، فتظهر الصناديق والأسئلة على الشاشة الكبيرة والكل يلعب من جواله.' },
  { q: 'كم تستغرق الجولة؟', a: 'بين 10 و25 دقيقة تقريباً حسب عدد اللاعبين، ويمكن لعب جولات متتالية في نفس الغرفة مع ترتيب ونقاط لكل السهرة.' },
  { q: 'هل تناسب الأطفال؟', a: 'نعم، هي لعبة عائلية: الأشياء من البيت والمطبخ والحيوانات والأكل، والأسئلة بسيطة، واللعبة تفهم السؤال بالفصحى أو باللهجة.' },
];

/** Sections below the start card: how to play, modes, sections, features, when, FAQ, final call to action. */
export function LandingSections({ onStart, onTour }: { onStart: () => void; onTour: () => void }) {
  return (
    <div className="landing-sections">
      <section className="landing-section" aria-labelledby="how">
        <h2 id="how">كيف تلعب لعبة الصندوق؟</h2>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="step">
              <span className="step-num">{['1', '2', '3'][i]}</span>
              <GiftBox theme={s.theme} size={58} preloadOpen={false} />
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="section-more"><a href={PAGES.howToPlay}>اقرأ طريقة اللعب كاملة مع أمثلة ←</a></p>
      </section>

      <section className="landing-section" aria-labelledby="modes">
        <h2 id="modes">طرق اللعب</h2>
        <div className="mode-cards">
          {MODES.map((m) => (
            <div key={m.title} className="mode-card">
              <img className="mode-pic" src={modePic(m.id, 288)} srcSet={modeSrcSet(m.id)} sizes="140px" alt="" width={140} height={140} loading="lazy" decoding="async" />
              <h3>{m.title}</h3>
              <p>{m.text}</p>
              <a href={m.link}>{m.linkText} ←</a>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" aria-labelledby="sections">
        <h2 id="sections">أقسام اللعبة</h2>
        <p className="section-lead">اختاروا القسم في غرفة الانتظار قبل كل جولة، وكل قسم له أسئلته الخاصة.</p>
        <ul className="section-cards">
          {SECTION_ORDER.map((id) => (
            <li key={id} className="section-card">
              <a href={sectionPage(id)}>
                <img src={`/sections/${id}.webp`} srcSet={`/sections/${id}-144.webp 144w, /sections/${id}.webp 224w`} sizes="72px" alt="" width={72} height={72} loading="lazy" decoding="async" />
                <h3>{SECTION_LABELS[id].icon} {SECTION_LABELS[id].title}</h3>
                <span className="section-count">{sectionCount(id)}</span>
                <p>{SECTION_TEXT[id]}</p>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="landing-section" aria-labelledby="features">
        <h2 id="features">ليش الصندوق؟</h2>
        <div className="feature-grid">
          {FEATURES.filter((f) => !isApp || !WEB_ONLY.has(f.title)).map((f) => (
            <div key={f.title} className="feature">
              <span className="feature-icon" aria-hidden>{f.icon}</span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" aria-labelledby="when">
        <h2 id="when">متى تلعبها؟</h2>
        <div className="prose">
          <p>
            الصندوق يناسب أي جمعة فيها ناس يحبون الضحك والتحدي. في سهرات العائلة بعد العشاء، اعرضوا الغرفة على شاشة
            التلفزيون والكل يلعب من جواله، من الجد إلى أصغر واحد يعرف يكتب (<a href={PAGES.tvGuide}>{TV_GUIDE}</a>).
          </p>
          <p>
            وفي جمعات العيد ورمضان بعد الفطور أو قبل السحور، جولة أو جولتين تكسر الروتين وتجمع الكبار والصغار على شاشة
            وحدة. وفي الاستراحة مع الشباب، جربوا <a href={sectionPage('football')}>قسم اللاعبين</a> أو
            <a href={sectionPage('cars')}> قسم السيارات</a> وشوفوا مين يعرف أكثر.
          </p>
          <p>
            وفي الرحلات والطلعات والانتظار في المطار، يكفي الجوال وشبكته بدون أي تحميل. وإذا كل واحد في بيته أو في
            مدينة ثانية، أرسلوا رابط الغرفة في القروب، وشغّلوا مكالمة جماعية، والعبوا كأنكم في مجلس واحد.
          </p>
        </div>
      </section>

      <section className="landing-section" aria-labelledby="faq">
        <h2 id="faq">أسئلة شائعة</h2>
        <div className="faq">
          {FAQ.filter((f) => !isApp || !WEB_ONLY.has(f.q)).map((f) => (
            <details key={f.q} className="faq-item">
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="landing-final">
        <GiftBox theme={7} size={90} tag="🎉" preloadOpen={false} />
        <h2>جاهزين للسهرة؟</h2>
        <div className="hero-actions">
          <button className="btn primary hero-cta" onClick={onStart}>ابدأ اللعب الآن 🚀</button>
          <div className="hero-secondary">
            {!isApp && <a className="btn tv-btn" href="/tv">{TV_ACTION}</a>}
            <button className="btn" onClick={onTour}>🎬 جولة تعريفية</button>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}

/* ---------------- Footer ---------------- */

/**
 * The game's accounts (src/shared/social.ts) as a row of icons. They open in a new tab; inside the
 * phone app Capacitor hands any address outside the app to the system, which opens the platform's
 * app or the browser (not the app's own web view).
 */
function SocialRow() {
  const accounts = activeSocial();
  if (!accounts.length) return null;
  return (
    <ul className="footer-social" aria-label="حساباتنا">
      {accounts.map((a) => (
        <li key={a.id}>
          <a href={a.url} target="_blank" rel="me noopener noreferrer" aria-label={socialLabel(a)} title={a.name}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d={SOCIAL_ICONS[a.id]} /></svg>
          </a>
        </li>
      ))}
    </ul>
  );
}

const FOOTER_SECTION_NAMES: Record<SectionId, string> = {
  general: 'القسم العام',
  football: 'تخمين لاعبي كرة القدم',
  artists: 'تخمين الفنانين',
  cities: 'الدول والعواصم',
  cars: 'تخمين السيارات',
  brands: 'تخمين الماركات',
  free: 'اللعب الحر',
};

const FOOTER_LINKS: { href: string; text: string }[] = [
  { href: PAGES.home, text: 'الرئيسية' },
  { href: PAGES.howToPlay, text: 'طريقة اللعب' },
  ...SECTION_ORDER.map((id) => ({ href: sectionPage(id), text: FOOTER_SECTION_NAMES[id] })),
  { href: PAGES.harmony, text: 'صناديق التناغم' },
  { href: PAGES.tvGuide, text: TV_GUIDE },
  { href: PAGES.pricing, text: 'الاشتراك' },
  { href: PAGES.about, text: 'عن الصندوق' },
  { href: PAGES.contact, text: 'راسلنا' },
  { href: PAGES.privacy, text: 'الخصوصية والشروط' },
];

/** Links to every public page (and the game's accounts, when there are any). */
export function SiteFooter() {
  return (
    <footer className="landing-footer">
      <nav aria-label="صفحات الموقع">
        <ul className="footer-links">
          {FOOTER_LINKS.map((l) => <li key={l.href}><a href={l.href}>{l.text}</a></li>)}
        </ul>
      </nav>
      <SocialRow />
      <p>📦 الصندوق · لعبة عائلية جماعية</p>
      <p className="footer-version" data-testid="app-release">النسخة <span dir="ltr">{__APP_RELEASE__}</span></p>
    </footer>
  );
}

/* ---------------- Guided tour ---------------- */

const TOUR_KEY = 'alsundooq:tour-seen';

const SLIDES = [
  { theme: 0, open: false, brand: 'closed', badge: '👋', title: 'أهلاً في الصندوق!', text: 'لعبة جماعية للعائلة والأصدقاء. كل واحد يلعب من جواله، وتقدرون تعرضونها على التلفزيون.' },
  { theme: 1, open: false, badge: '🤫', title: 'خبّئ شيئاً', text: 'أول ما تبدأ الجولة، اكتب أي شيء (ملعقة، جمل، بنادول…) وخبّيه في صندوقك بدون ما يشوفه أحد.' },
  { theme: 2, open: false, badge: '❓', title: 'اسأل بكلامك', text: 'في دورك اكتب سؤالك مثل «هل يؤكل؟»، والإجابة تظهر فوق كل الصناديق: ✅ نعم، ❌ لا، 🤷 أحياناً.' },
  { theme: 3, open: true, badge: '🎯', title: 'خمّن واكشف', text: 'عرفت وش في صندوق أحدهم؟ اضغط على صندوقه وخمّن. الصح يكشف صندوقه، والخطأ يخسّرك دورك القادم.' },
  { theme: 4, open: false, brand: 'open', badge: '🏆', title: 'آخر صندوق يفوز', text: 'آخر لاعب صندوقه ما انكشف هو الفائز. وفي «تحدي الصندوق الواحد» يفوز أول من يخمّن الصندوق!' },
];

export function shouldAutoShowTour(): boolean {
  // Automated browsers (tests, link previews) skip the automatic tour; the button still opens it.
  if (typeof navigator !== 'undefined' && navigator.webdriver) return false;
  try {
    return !localStorage.getItem(TOUR_KEY);
  } catch {
    return false;
  }
}

export function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const last = i === SLIDES.length - 1;
  const close = () => {
    try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* ignore */ }
    onClose();
  };
  useEffect(() => {
    nextRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      // Right-to-left: the left arrow goes forward.
      if (e.key === 'ArrowLeft') setI((n) => Math.min(SLIDES.length - 1, n + 1));
      if (e.key === 'ArrowRight') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, []);
  const s = SLIDES[i];

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" data-testid="tour">
      <div className="tour-card">
        <button className="tour-skip" onClick={close}>تخطّي</button>
        <div className="tour-art" key={i}>
          {s.brand ? <BrandBox size={150} open={s.brand === 'open'} className="tour-logo" /> : <GiftBox theme={s.theme} size={130} open={s.open} icon="🥄" />}
          <span className="tour-badge" aria-hidden>{s.badge}</span>
        </div>
        <h2 id="tour-title">{s.title}</h2>
        <p>{s.text}</p>
        <div className="tour-dots" aria-label={`الخطوة ${i + 1} من ${SLIDES.length}`}>
          {SLIDES.map((_, n) => (
            <button key={n} className={n === i ? 'on' : ''} onClick={() => setI(n)} aria-label={`الخطوة ${n + 1}`} aria-current={n === i} />
          ))}
        </div>
        <div className="tour-nav">
          {/* Always there (hidden on the first step), so «التالي» keeps its place and size on every step. */}
          <button className={`btn ghost ${i === 0 ? 'tour-hidden' : ''}`} onClick={() => setI(i - 1)} disabled={i === 0} aria-hidden={i === 0} tabIndex={i === 0 ? -1 : undefined}>السابق</button>
          <button ref={nextRef} className="btn primary" onClick={() => (last ? close() : setI(i + 1))}>
            {last ? 'يلا نلعب! 🚀' : 'التالي'}
          </button>
        </div>
      </div>
    </div>
  );
}
