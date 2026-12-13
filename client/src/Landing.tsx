// Front page sections around the start card, and the short guided tour.
import { useEffect, useRef, useState } from 'react';
import { SeasonRibbon } from './look';
import { GiftBox } from './GiftBox';
import { isApp } from './platform';

/** Big hero at the top of the home page. */
export function LandingHero({ onStart, onTour }: { onStart: () => void; onTour: () => void }) {
  return (
    <header className="hero">
      <SeasonRibbon />
      <h1 className="hero-logo">
        <img src="/brand/logo-512.webp" alt="الصندوق" width={220} height={220} fetchPriority="high" />
      </h1>
      <p className="hero-tagline">لعبة أسئلة وتخمين جماعية للعائلة والأصدقاء: خبّئ شيئاً في صندوقك، اسأل بكلامك، واكشف صناديق الآخرين قبل أن يكشفوا صندوقك!</p>
      <ul className="hero-badges" aria-label="مزايا سريعة">
        <li>👨‍👩‍👧‍👦 من ٢ إلى ١٢ لاعباً</li>
        <li>📱 من الجوال بدون تحميل</li>
        <li>🗣️ بالعربي وبلهجتك</li>
      </ul>
      <div className="hero-actions">
        <button className="btn primary hero-cta" onClick={onStart}>ابدأ اللعب الآن 🚀</button>
        <div className="hero-secondary">
          {!isApp && <a className="btn tv-btn" href="/tv">📺 شاشة التلفزيون</a>}
          <button className="btn" onClick={onTour}>🎬 جولة تعريفية</button>
        </div>
      </div>
    </header>
  );
}

const STEPS = [
  { theme: 3, icon: '🔗', title: 'أنشئ روماً', text: 'وادعُ أهلك وأصحابك برابط أو كود من ٤ أحرف، كل واحد من جواله.' },
  { theme: 4, icon: '🤫', title: 'خبّئ شيئاً', text: 'كل لاعب يكتب شيئاً ويخبّيه في صندوقه، بدون ما يشوفه أحد.' },
  { theme: 5, icon: '❓', title: 'اسأل وخمّن', text: 'في دورك اكتب سؤالك بكلامك، والإجابة تظهر فوق كل صندوق. آخر صندوق مغلق يفوز!' },
];

const FEATURES = [
  { icon: '⚽', title: 'قسم كرة القدم', text: 'خبّئ لاعباً حالياً أو معتزلاً، واسأل عن جنسيته وناديه ومركزه وبطولاته: من ميسي وسالم الدوسري إلى بيليه وماجد عبدالله.' },
  { icon: '🃏', title: 'كروت المساعدة', text: 'قبل كل جولة يسحب كل لاعب كرتاً سرياً: يحجب صندوقه، أو يقفله، أو يسكت لاعباً، أو يسأل سؤالاً سرياً.' },
  { icon: '📺', title: 'شاشة التلفزيون', text: 'اعرض اللعبة على التلفزيون أو اللابتوب ليتابعها الجميع، والكل يلعب من جواله.' },
  { icon: '🗣️', title: 'اسأل بلهجتك', text: '«ينأكل؟»، «فيه حديد؟»، «نلقاه في المطبخ؟»: اللعبة تفهم سؤالك وتختار الأقرب.' },
  { icon: '🔥', title: 'أكثر من ٢٨٠ شيئاً و١٧٠ سؤالاً', text: 'من الملعقة والجمل والكبسة إلى بذور البطيخ وسحاب البنطلون لمن يحب التحدي.' },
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
  { q: 'كم عدد اللاعبين؟', a: 'من لاعبَين إلى ١٢ لاعباً في الروم الواحد، كل واحد من جواله.' },
  { q: 'هل أحتاج تحميل تطبيق؟', a: 'لا، اللعبة تعمل في متصفح الجوال مباشرة. ويمكنك تثبيتها على الشاشة الرئيسية لتفتحها بلمسة مثل أي تطبيق.' },
  { q: 'هل اللعب مجاني؟', a: 'تبدأ اللعب مجاناً من المتصفح، ومن تدعوهم لا يحتاجون أي تسجيل.' },
  { q: 'هل يمكن عرض اللعبة على التلفزيون؟', a: 'نعم، افتح albox.fun/tv على متصفح التلفزيون واكتب الرقم الظاهر من داخل اللعبة، فتظهر الصناديق والأسئلة على الشاشة الكبيرة والكل يلعب من جواله.' },
  { q: 'كم تستغرق الجولة؟', a: 'بين ١٠ و٢٥ دقيقة تقريباً حسب عدد اللاعبين، ويمكن لعب جولات متتالية في نفس الروم مع ترتيب ونقاط لكل السهرة.' },
  { q: 'هل تناسب الأطفال؟', a: 'نعم، هي لعبة عائلية: الأشياء من البيت والمطبخ والحيوانات والأكل، والأسئلة بسيطة، واللعبة تفهم السؤال بالفصحى أو باللهجة.' },
];

/** Sections below the start card: how to play, modes, features, FAQ, final call to action. */
export function LandingSections({ onStart, onTour }: { onStart: () => void; onTour: () => void }) {
  return (
    <div className="landing-sections">
      <section className="landing-section" aria-labelledby="how">
        <h2 id="how">كيف تلعب؟</h2>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="step">
              <span className="step-num">{['١', '٢', '٣'][i]}</span>
              <GiftBox theme={s.theme} size={58} tag={s.icon} />
              <strong>{s.title}</strong>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-section" aria-labelledby="modes">
        <h2 id="modes">طريقتان للعب</h2>
        <div className="mode-cards">
          <div className="mode-card">
            <span className="mode-icon">🎁</span>
            <strong>الكلاسيكي</strong>
            <p>كل واحد يخبّي شيئاً في صندوقه، والكل يحاول كشف صناديق الباقين. آخر صندوق ما انكشف يفوز.</p>
          </div>
          <div className="mode-card">
            <span className="mode-icon">📦</span>
            <strong>تحدي الصندوق الواحد</strong>
            <p>اللعبة تخبّي شيئاً عشوائياً في صندوق واحد، والكل يسأل بالدور. أول من يخمّن صح يفوز!</p>
          </div>
        </div>
      </section>

      <section className="landing-section" aria-labelledby="features">
        <h2 id="features">ليش الصندوق؟</h2>
        <div className="feature-grid">
          {FEATURES.filter((f) => !isApp || !WEB_ONLY.has(f.title)).map((f) => (
            <div key={f.title} className="feature">
              <span className="feature-icon" aria-hidden>{f.icon}</span>
              <strong>{f.title}</strong>
              <p>{f.text}</p>
            </div>
          ))}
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
        <GiftBox theme={7} size={90} tag="🎉" />
        <h2>جاهزين للسهرة؟</h2>
        <div className="hero-actions">
          <button className="btn primary hero-cta" onClick={onStart}>ابدأ اللعب الآن 🚀</button>
          <div className="hero-secondary">
            {!isApp && <a className="btn tv-btn" href="/tv">📺 شاشة التلفزيون</a>}
            <button className="btn" onClick={onTour}>🎬 جولة تعريفية</button>
          </div>
        </div>
      </section>

      <footer className="landing-footer">📦 الصندوق · لعبة عائلية عربية · <a href="/privacy">الخصوصية والشروط</a></footer>
    </div>
  );
}

/* ---------------- Guided tour ---------------- */

const TOUR_KEY = 'alsundooq:tour-seen';

const SLIDES = [
  { theme: 0, open: false, badge: '👋', title: 'أهلاً في الصندوق!', text: 'لعبة جماعية للعائلة والأصدقاء. كل واحد يلعب من جواله، وتقدرون تعرضونها على التلفزيون.' },
  { theme: 1, open: false, badge: '🤫', title: 'خبّئ شيئاً', text: 'أول ما تبدأ الجولة، اكتب أي شيء (ملعقة، جمل، بنادول…) وخبّيه في صندوقك بدون ما يشوفه أحد.' },
  { theme: 2, open: false, badge: '❓', title: 'اسأل بكلامك', text: 'في دورك اكتب سؤالك مثل «هل يؤكل؟»، والإجابة تظهر فوق كل الصناديق: ✅ نعم، ❌ لا، 🤷 أحياناً.' },
  { theme: 3, open: true, badge: '🎯', title: 'خمّن واكشف', text: 'عرفت وش في صندوق أحدهم؟ اضغط على صندوقه وخمّن. الصح يكشف صندوقه، والخطأ يخسّرك دورك القادم.' },
  { theme: 4, open: false, badge: '🏆', title: 'آخر صندوق يفوز', text: 'آخر لاعب صندوقه ما انكشف هو الفائز. وفي «تحدي الصندوق الواحد» يفوز أول من يخمّن الصندوق!' },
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
          <GiftBox theme={s.theme} size={130} open={s.open} icon="🥄" />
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
          {i > 0 && <button className="btn ghost" onClick={() => setI(i - 1)}>السابق</button>}
          <button ref={nextRef} className="btn primary" onClick={() => (last ? close() : setI(i + 1))}>
            {last ? 'يلا نلعب! 🚀' : 'التالي'}
          </button>
        </div>
      </div>
    </div>
  );
}
