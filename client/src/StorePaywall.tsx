// Subscribing inside the phone app: the App Store (iPhone) or Google Play, never a web payment page.
// The stores' rules: no other payment, no gift or discount codes, a «استعادة المشتريات» button, and the
// privacy and terms links. Prices are the store's own, in the player's currency.
import { useEffect, useState } from 'react';
import { packLabel } from '../../src/shared/sectionLabels';
import type { AccountView, AppConfig } from './account';
import { loadAccountToken, storeKey } from './account';
import { platform } from './platform';
import { call } from './socket';
import type { StoreProducts } from './purchases';
import { countLabel } from '../../src/shared/countLabel';

/** Apple's standard terms of use (the App Store's EULA), linked from the iPhone's purchase screen. */
const APPLE_EULA = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

type Field = 'apple' | 'google';
const field = (): Field => (platform === 'ios' ? 'apple' : 'google');
const storeName = () => (platform === 'ios' ? 'App Store' : 'Google Play');


interface Option {
  kind: 'plan' | 'pack';
  item: string;
  title: string;
  note: string;
  productId: string;
}

/** What can be bought here: plans and packs with a product id for this store. */
export function storeOptions(config: AppConfig | null, owned: string[] = []): Option[] {
  const f = field();
  const plans: Option[] = (config?.offer?.plans ?? [])
    .filter((p) => p.store?.[f])
    .map((p) => ({ kind: 'plan', item: p.id, title: `اشتراك ${p.name}`, note: p.days > 1 ? `${countLabel(p.days, 'يوم')}، لا يتجدد تلقائياً` : 'لجمعة الليلة، لا يتجدد تلقائياً', productId: p.store![f] }));
  const packs: Option[] = (config?.offer?.packs ?? [])
    .filter((p) => p.store?.[f] && !owned.includes(p.section))
    .map((p) => {
      const l = packLabel(p.section);
      return { kind: 'pack', item: p.section, title: l ? `${l.icon} ${l.title}` : p.section, note: 'قسم واحد للأبد', productId: p.store![f] };
    });
  return [...plans, ...packs];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function StorePaywall({ config, onClose, exhausted = true, pack, plan, signedIn = true, owned = [], onBought }: {
  config: AppConfig | null;
  onClose?: () => void;
  exhausted?: boolean;
  pack?: string;
  /** Opened from the subscription page: that plan first. */
  plan?: string;
  signedIn?: boolean;
  owned?: string[];
  onBought?: (a: AccountView, message: string) => void;
}) {
  const key = storeKey(config);
  const options = storeOptions(config, owned);
  const [products, setProducts] = useState<StoreProducts | null>(null);
  const [choice, setChoice] = useState<string>(() => (options.find((o) => o.kind === 'pack' && o.item === pack) ?? options.find((o) => o.kind === 'plan' && o.item === plan) ?? options.find((o) => o.item === 'month') ?? options[0])?.productId ?? '');
  const [busy, setBusy] = useState<'' | 'loading' | 'buying' | 'restoring'>('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const ready = !!key && options.length > 0 && signedIn;

  // Start the store for this account, then read the prices.
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    (async () => {
      setBusy('loading');
      const id = await call<{ appUserId: string }>('app:identity', { accountToken: loadAccountToken() });
      if (!id.ok) {
        setBusy('');
        return setError(id.error);
      }
      try {
        const p = await import('./purchases');
        await p.setupPurchases(key, id.appUserId);
        const found = await p.loadProducts(options.map((o) => o.productId));
        if (!stop) setProducts(found);
      } catch {
        if (!stop) setError(`تعذّر الاتصال بـ ${storeName()}، حاول بعد قليل`);
      }
      if (!stop) setBusy('');
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);

  /** The server gives the purchase when RevenueCat tells it (a few seconds): wait for the account to show it. */
  const settle = async (o: Option) => {
    for (let i = 0; i < 12; i++) {
      const res = await call<{ account: AccountView | null }>('app:config', { accountToken: loadAccountToken() });
      const a = res.ok ? res.account : null;
      if (a && (o.kind === 'pack' ? a.packs?.includes(o.item) : a.paid)) return a;
      await wait(1500);
    }
    return null;
  };

  const purchase = async () => {
    const o = options.find((x) => x.productId === choice);
    const product = o && products?.[o.productId];
    if (!o || !product) return;
    setBusy('buying');
    setError('');
    setInfo('');
    const p = await import('./purchases');
    const r = await p.buy(product);
    if (r === 'cancelled') return setBusy('');
    if (r !== 'done') {
      setBusy('');
      return setError(r);
    }
    setInfo('تم الشراء ✅ نفعّله لك الآن…');
    const a = await settle(o);
    setBusy('');
    if (a) onBought?.(a, o.kind === 'pack' ? `🎉 صار ${o.title} لك للأبد` : '⭐ تم تفعيل اشتراكك، استمتع!');
    else setInfo('تم الشراء ✅ وسيتفعّل خلال دقائق. إن تأخر اضغط «استعادة المشتريات».');
  };

  const restore = async () => {
    setBusy('restoring');
    setError('');
    setInfo('');
    const p = await import('./purchases');
    await p.restorePurchases();
    const res = await call<{ account: AccountView; granted: number }>('app:restore', { accountToken: loadAccountToken() });
    setBusy('');
    if (!res.ok) return setError(res.error);
    if (res.granted > 0) onBought?.(res.account, '✅ تمت استعادة مشترياتك');
    else setInfo(res.account.paid || res.account.packs?.length ? '✅ مشترياتك مفعّلة على حسابك' : 'لم نجد مشتريات سابقة لهذا الحساب في المتجر');
  };

  const selected = options.find((o) => o.productId === choice);
  const price = selected && products?.[selected.productId]?.priceString;
  return (
    <div className="panel paywall" data-testid="paywall" data-store={platform}>
      <div className="logo small">⭐</div>
      <h3>{exhausted ? (config?.freeGames ? 'انتهت ألعابك المجانية' : 'اشترك لتبدأ اللعب') : 'اشترك في الصندوق'}</h3>
      <p className="muted">
        اشترك لتنشئ غرف بلا حدود، بـ 12 لاعباً، مع كل الأقسام والمزايا. <b>أنت فقط تدفع، وأصدقاؤك يلعبون مجاناً.</b>
      </p>

      {!signedIn ? (
        <p className="hint">سجّل دخولك بالبريد أولاً، ليُحفظ الاشتراك على حسابك.</p>
      ) : !ready ? (
        <p className="hint" data-testid="store-soon">الشراء من داخل التطبيق سيتوفر قريباً.</p>
      ) : (
        <>
          <div className="plans" role="radiogroup" aria-label="الخطة">
            {options.map((o) => {
              const pr = products?.[o.productId];
              return (
                <button key={o.productId} type="button" role="radio" aria-checked={choice === o.productId} disabled={!!products && !pr}
                  className={`plan ${choice === o.productId ? 'on' : ''}`} onClick={() => { setChoice(o.productId); setError(''); }} data-testid={`store-${o.item}`}>
                  <strong>{o.title}</strong>
                  <span className="plan-price">{pr?.priceString ?? (products ? 'غير متاح' : '…')}</span>
                  <small>{o.note}</small>
                </button>
              );
            })}
          </div>
          <button className="btn primary" disabled={!!busy || !price} onClick={purchase} data-testid="store-buy">
            {busy === 'buying' ? 'جارٍ الشراء…' : busy === 'loading' ? 'نجهّز الأسعار…' : `اشترِ ${price ?? ''}`}
          </button>
          <p className="muted small">الدفع عبر حسابك في {storeName()}.</p>
        </>
      )}

      {signedIn && key && (
        <button type="button" className="link" disabled={!!busy} onClick={restore} data-testid="store-restore">
          {busy === 'restoring' ? 'نستعيد مشترياتك…' : '🔄 استعادة المشتريات'}
        </button>
      )}
      {info && <p className="ok-text" role="status">{info}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <p className="muted small store-links">
        <a href="/privacy">الخصوصية والشروط</a>
        {platform === 'ios' && <> · <a href={APPLE_EULA} target="_blank" rel="noreferrer">شروط الاستخدام (EULA)</a></>}
      </p>
      {onClose && <button className="btn ghost" onClick={onClose}>رجوع</button>}
    </div>
  );
}
