// The subscription page (/pricing): free against subscriber, the plans and their prices, and the
// common questions. Everything comes from the owner's settings (app:config → tiers and offer):
// scripts/prerender.mjs writes the page with the default settings, and the browser then fetches
// this small file and the current settings (client/src/main.tsx) and redraws it with them. The page
// works without either: every button is a plain link into the game (/?subscribe=…).
import { compareRows, type CompareRow, type PublicTiers } from '../../src/shared/pricing';
import { packLabel } from '../../src/shared/sectionLabels';
import type { AccountView, AppConfig, Offer } from './account';
import { loadAccountToken } from './account';
import { BrandBox } from './Brand';
import { SiteFooter } from './Landing';
import { isApp } from './platform';
import { call } from './socket';

export const PRICING_PATH = '/pricing';
export const PRICING_TITLE = 'الاشتراك في لعبة الصندوق: المجاني والمزايا والأسعار';
export const PRICING_DESC = 'قارن بين اللعب المجاني والاشتراك في لعبة الصندوق: عدد الألعاب واللاعبين والأقسام والمزايا، وأسعار الليلة والأسبوع والشهر والسنة. المضيف وحده يدفع.';

const Cell = ({ v, paid = false }: { v: string | boolean; paid?: boolean }) =>
  v === true ? <td className="yes"><span aria-hidden="true">✅</span><span className="sr-only">متاح</span></td>
    : v === false ? <td className="no"><span aria-hidden="true">🔒</span><span className="sr-only">{paid ? 'غير متاح' : 'للمشتركين فقط'}</span></td>
      : <td className={paid ? 'paid-text' : ''}>{v}</td>;

/** The plan with the lowest price per day (when there are at least two). */
function bestValue(plans: Offer['plans']): string {
  if (plans.length < 2) return '';
  return plans.reduce((a, b) => (b.priceMinor / b.days < a.priceMinor / a.days ? b : a)).id;
}

export function PricingView({ tiers, offer, account = null }: { tiers: PublicTiers; offer?: Offer | null; account?: AccountView | null }) {
  const launch = !tiers.requireAccount;
  const rows: CompareRow[] = compareRows(tiers);
  const plans = offer?.plans ?? [];
  const packs = (offer?.packs ?? []).filter((p) => !account?.packs?.includes(p.section));
  const best = bestValue(plans);
  const month = plans.find((p) => p.id === 'month');
  const saving = (p: Offer['plans'][number]) => (month && p.days > month.days ? Math.round(100 - (p.priceMinor / p.days) / (month.priceMinor / month.days) * 100) : 0);
  // The app's prices come from its store (shown when buying): no website prices there.
  const showPrices = !isApp && plans.length > 0;
  const subscribed = !!account?.paid && !launch;
  const until = subscribed && account?.paidUntil ? new Date(account.paidUntil).toLocaleDateString('ar-SA', { day: 'numeric', month: 'long' }) : '';
  const cta = launch
    ? <a className="btn primary info-play" href="/" data-testid="pricing-play">العب الآن مجاناً 🎉</a>
    : <a className="btn primary info-play" href="/?subscribe=month" data-testid="pricing-subscribe">{subscribed ? 'مدّد اشتراكك ⭐' : 'اشترك الآن ⭐'}</a>;

  return (
    <div className="app">
      <main className="info-page pricing-page">
        <header className="info-head">
          <a className="info-brand" href="/">
            <BrandBox size={56} alt="شعار لعبة الصندوق" priority />
            <span>لعبة الصندوق</span>
          </a>
        </header>
        <nav className="crumbs" aria-label="مسار الصفحة">
          <ol>
            <li><a href="/">الرئيسية</a></li>
            <li aria-current="page">الاشتراك</li>
          </ol>
        </nav>
        <h1>الاشتراك في الصندوق: العب بلا حدود مع الكل</h1>

        {launch && (
          <div className="launch-free" role="note" data-testid="launch-free">
            <strong>🎉 مجاناً وألعاب غير محدودة لفترة مؤقتة بمناسبة الإصدار</strong>
            <span>كل الأقسام والمزايا مفتوحة الآن للجميع بدون اشتراك ولا تسجيل.</span>
          </div>
        )}
        {subscribed && <p className="pricing-mine" role="status" data-testid="pricing-mine">✅ اشتراكك فعّال{until ? ` حتى ${until}` : ''}. شكراً لك!</p>}
        <p className="pricing-lead">
          <b>صاحب الغرفة فقط يشترك، ومن يدعوهم يلعبون مجاناً بدون تسجيل.</b> وهذا الجدول يقارن بين اللعب المجاني والاشتراك كما هي اللعبة الآن.
        </p>
        {cta}

        <section aria-labelledby="compare">
          <h2 id="compare">{launch ? 'ماذا يضيف الاشتراك بعد فترة الإصدار؟' : 'المجاني والاشتراك'}</h2>
          <div className="compare-wrap">
            <table className="compare" data-testid="compare">
              <thead>
                <tr><th scope="col">الميزة</th><th scope="col">مجاني</th><th scope="col" className="paid-col">المشترك ⭐</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className={r.free !== r.paid ? 'differs' : ''}>
                    <th scope="row">{r.label}</th>
                    <Cell v={r.free} />
                    <Cell v={r.paid} paid />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tiers.freeGames > 0 && <p className="muted small">الألعاب المجانية رصيد واحد لكل حساب، في كل الأقسام معاً.</p>}
        </section>

        {showPrices && (
          <section aria-labelledby="prices">
            <h2 id="prices">{launch ? 'الأسعار بعد فترة الإصدار' : 'اختر مدة اشتراكك'}</h2>
            <ul className="price-cards" data-testid="price-cards">
              {plans.map((p) => (
                <li key={p.id} className={`price-card ${p.id === best ? 'best' : ''}`} data-testid={`price-${p.id}`}>
                  {p.id === best && <span className="price-badge">الأوفر</span>}
                  <strong className="price-name">{p.name}</strong>
                  <span className="price-amount">{p.price}</span>
                  <small className="muted">{p.days > 1 ? `${p.perDay} لليوم` : 'لجمعة الليلة'}</small>
                  {saving(p) > 0 && <small className="price-save">وفّر {saving(p)}٪ عن الشهري</small>}
                  {!launch && <a className="btn small primary" href={`/?subscribe=${p.id}`}>اشترك</a>}
                </li>
              ))}
            </ul>
            {offer?.vatNote && <p className="muted small">{offer.vatNote}</p>}
          </section>
        )}
        {isApp && !launch && plans.length > 0 && <p className="muted">تظهر لك المدد وأسعارها من المتجر عند الضغط على «اشترك الآن».</p>}

        {!isApp && packs.length > 0 && !launch && (
          <section aria-labelledby="packs">
            <h2 id="packs">أو افتح قسماً واحداً للأبد</h2>
            <p>تبي قسماً واحداً بس؟ اشتره مرة واحدة ويبقى لك بدون اشتراك.</p>
            <ul className="pack-links">
              {packs.map((p) => {
                const l = packLabel(p.section);
                return <li key={p.section}><a href={`/?subscribe=pack:${p.section}`}>{l ? `${l.icon} ${l.title}` : p.section} · {p.price}</a></li>;
              })}
            </ul>
          </section>
        )}

        <section aria-labelledby="pricing-faq">
          <h2 id="pricing-faq">أسئلة عن الاشتراك</h2>
          <dl className="pricing-faq">
            <dt>من يدفع؟</dt>
            <dd>صاحب الغرفة فقط. أصدقاؤك وأهلك يدخلون غرفتك بالكود أو الرابط ويلعبون مجاناً، بدون تسجيل ولا اشتراك.</dd>
            <dt>هل يتجدد الاشتراك تلقائياً؟</dt>
            <dd>لا. تدفع مرة واحدة للمدة التي تختارها، وإذا اشتركت وعندك اشتراك فعّال تُضاف المدة الجديدة إلى ما بقي.</dd>
            {tiers.freeGames > 0 && (
              <>
                <dt>كيف تُحسب الألعاب المجانية؟</dt>
                <dd>كل حساب يبدأ برصيد ألعاب مجانية واحد لكل الأقسام، ويُحسب عند بدء اللعبة. وبعده تقدر تشترك وتلعب بلا حدود.</dd>
              </>
            )}
            {!isApp && offer?.gifts && (
              <>
                <dt>أقدر أهديه لأحد؟</dt>
                <dd>نعم، اختر «أشتريه هدية» عند الدفع، ويصلك كود تعطيه لمن تحب.</dd>
              </>
            )}
          </dl>
        </section>

        {cta}
        <SiteFooter />
      </main>
    </div>
  );
}

/**
 * The page with the owner's current settings (and the player's own subscription, when signed in).
 * Resolves to null when the server cannot be reached: the built page then stays as it is.
 */
export async function loadPricingPage(): Promise<(() => JSX.Element) | null> {
  const res = await call<{ config: AppConfig; account: AccountView | null }>('app:config', { accountToken: loadAccountToken() }).catch(() => null);
  const tiers = res?.ok ? res.config.tiers : undefined;
  if (!res?.ok || !tiers) return null;
  const { config, account } = res;
  return () => <PricingView tiers={tiers} offer={config.offer} account={account} />;
}
