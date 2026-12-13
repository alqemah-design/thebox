// Admin tab «الخطط والأسعار»: subscription plans, section packs, tax, gifts, reminders,
// discount codes, gift codes and sales.
import { useEffect, useState } from 'react';
import { PACK_SECTIONS, PLAN_DAYS, PLAN_IDS, PLAN_NAMES, priceText, type PlanId } from '../../src/server/plans';
import { toMajor } from '../../src/server/payments/providers';
import { packLabel } from '../../src/shared/sectionLabels';
import type { SectionId } from '../../src/shared/types';
import { api, fmtDate, type Settings } from './Admin';

interface Offer { enabled: boolean; price: number; apple: string; google: string }
interface Coupon { code: string; percent: number; maxUses: number; used: number; expiresAt: number | null; items: string[]; active: boolean; createdAt: number }
interface Gift { code: string; planId: string; days: number; orderId: string | null; buyerEmail: string | null; createdAt: number; redeemedBy: string | null; redeemedAt: number | null; void: boolean }
interface Sales {
  revenue: {
    months: { month: string; currency: string; total: number; n: number }[];
    items: { kind: string; item: string; currency: string; total: number; n: number; vat: number; discount: number }[];
    refunded: { count: number; totalMinor: number };
  };
  coupons: Coupon[];
  gifts: Gift[];
}

const sectionName = (id: string) => packLabel(id)?.title ?? id;
const itemName = (id: string) => (id === 'pack:harmony' ? sectionName('harmony') : id.startsWith('pack:') ? `قسم ${sectionName(id.slice(5))}` : PLAN_NAMES[id as PlanId] ?? id);
const KIND_NAME: Record<string, string> = { plan: 'اشتراك', pack: 'قسم', gift: 'هدية' };

const offerForm = (s: Settings) => {
  const toForm = (o: { enabled: boolean; priceMinor: number; apple: string; google: string } | undefined): Offer =>
    ({ enabled: !!o?.enabled, price: toMajor(o?.priceMinor ?? 0, s.currency), apple: o?.apple ?? '', google: o?.google ?? '' });
  return {
    plans: Object.fromEntries(PLAN_IDS.map((id) => [id, toForm(s.plans?.[id])])) as Record<string, Offer>,
    packs: Object.fromEntries(PACK_SECTIONS.map((id) => [id, toForm(s.packs?.[id])])) as Record<string, Offer>,
    vatEnabled: !!s.vatEnabled,
    vatRate: s.vatRate ?? 15,
    vatNote: s.vatNote ?? '',
    giftsEnabled: s.giftsEnabled !== false,
    reminderEmails: s.reminderEmails !== false,
    iapAppleKey: s.iapAppleKey ?? '',
    iapGoogleKey: s.iapGoogleKey ?? '',
  };
};

export function PlansTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const initial = offerForm(settings);
  const savedKey = JSON.stringify(initial);
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(offerForm(settings)), [savedKey]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(form) !== savedKey;
  const cur = settings.currency;

  const setOffer = (group: 'plans' | 'packs', id: string, patch: Partial<Offer>) =>
    setForm((f) => ({ ...f, [group]: { ...f[group], [id]: { ...f[group][id], ...patch } } }));

  const save = async () => {
    setBusy(true);
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(form) });
    setBusy(false);
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setMsg('✅ تم الحفظ، والأسعار الجديدة تظهر للاعبين فوراً');
    setForm(offerForm(res.settings));
    onSaved();
  };

  const offerRow = (group: 'plans' | 'packs', id: string, title: string, sub: string) => {
    const o = form[group][id];
    return (
      <div className="plan-edit" key={id} data-testid={`edit-${group}-${id}`}>
        <label className="check-row">
          <input type="checkbox" checked={o.enabled} onChange={(e) => setOffer(group, id, { enabled: e.target.checked })} />
          <strong>{title}</strong> <small className="muted">{sub}</small>
        </label>
        <label className="price-input">
          <span>السعر ({cur})</span>
          <input type="number" inputMode="decimal" min={0} step="0.01" value={o.price} onChange={(e) => setOffer(group, id, { price: Number(e.target.value) })} />
        </label>
        <details>
          <summary>تطبيق الجوال (معرّف المنتج في كل متجر)</summary>
          <label className="price-input"><span>App Store</span><input dir="ltr" value={o.apple} maxLength={100} onChange={(e) => setOffer(group, id, { apple: e.target.value.trim() })} placeholder="fun.albox.month" /></label>
          <label className="price-input"><span>Google Play</span><input dir="ltr" value={o.google} maxLength={100} onChange={(e) => setOffer(group, id, { google: e.target.value.trim() })} placeholder="month" /></label>
        </details>
      </div>
    );
  };

  return (
    <section className="admin-section">
      <p className="hint">الأسعار تشمل كل شيء: ما تكتبه هنا هو ما يدفعه اللاعب. العملة ({cur}) تُغيَّر من «بوابة الدفع».</p>

      <h2>خطط الاشتراك</h2>
      <p className="hint">الاشتراك يفتح كل شيء: كل الأقسام والمزايا. إذا جدّد المشترك قبل الانتهاء تُضاف المدة إلى ما تبقى.</p>
      {PLAN_IDS.map((id) => offerRow('plans', id, PLAN_NAMES[id], `${PLAN_DAYS[id]} ${PLAN_DAYS[id] === 1 ? 'يوم' : 'يوماً'}`))}

      <h2>شراء قسم للأبد</h2>
      <p className="hint">يدفع اللاعب مرة واحدة فيبقى القسم مفتوحاً له دائماً، ولو انتهى اشتراكه. يظهر فقط للأقسام المقفلة على غير المشتركين.</p>
      {PACK_SECTIONS.map((id) => {
        // Same rule as the server (packOnSale): only a section that is on and for subscribers is sold.
        const set = id === 'football' ? { enabled: settings.footballEnabled, paidOnly: settings.footballPaidOnly }
          : id === 'harmony' ? { enabled: settings.harmonyEnabled !== false, paidOnly: settings.harmonyPaidOnly === true }
          : { enabled: true, paidOnly: false, ...(settings.sections?.[id] ?? {}) };
        const what = id === 'harmony' ? 'صناديق التناغم' : 'القسم';
        const why = !settings.requireAccount ? 'لن يظهر: اللعبة مفتوحة بلا حسابات' : !set.enabled ? `لن يظهر: ${what} متوقف` : !set.paidOnly ? `لن يظهر: ${what} مجاني للجميع (فعّل «للمشتركين فقط» من تبويب 🤝 التناغم)` : '';
        return offerRow('packs', id, `${packLabel(id)?.icon ?? ''} ${sectionName(id)}`, form.packs[id].enabled && why ? `⚠️ ${why}` : 'شراء واحد');
      })}

      <h2>الضريبة</h2>
      <label className="check-row">
        <input type="checkbox" checked={form.vatEnabled} onChange={(e) => setForm((f) => ({ ...f, vatEnabled: e.target.checked }))} data-testid="vat-on" />
        <strong>إظهار ضريبة القيمة المضافة</strong>
      </label>
      {form.vatEnabled && (
        <div className="price-row">
          <label className="price-input"><span>النسبة ٪</span><input type="number" min={0} max={50} value={form.vatRate} onChange={(e) => setForm((f) => ({ ...f, vatRate: Number(e.target.value) }))} /></label>
          <label className="price-input"><span>النص تحت السعر</span><input maxLength={60} value={form.vatNote} onChange={(e) => setForm((f) => ({ ...f, vatNote: e.target.value }))} /></label>
        </div>
      )}
      <p className="hint">السعر لا يتغير: الضريبة محسوبة من داخله، وتظهر في تقرير المبيعات.</p>

      <h2>تطبيق الجوال (App Store و Google Play)</h2>
      <p className="hint">
        الشراء داخل التطبيق يمر عبر RevenueCat. ضع هنا مفتاحيه العامين (Project settings ← API keys)، ومعرّف كل منتج تحت سعره أعلاه.
        وفي RevenueCat أضف Webhook إلى <b dir="ltr">{(settings.siteUrl || location.origin).replace(/\/+$/, '')}/api/app/revenuecat</b> بنفس قيمة السر <code dir="ltr">REVENUECAT_WEBHOOK_SECRET</code>. الخطوات كاملة في <code dir="ltr">docs/IOS.md</code>.
      </p>
      <div className="price-row">
        <label className="price-input"><span>مفتاح iOS العام</span><input dir="ltr" value={form.iapAppleKey} maxLength={110} onChange={(e) => setForm((f) => ({ ...f, iapAppleKey: e.target.value.trim() }))} placeholder="appl_…" data-testid="iap-apple-key" /></label>
        <label className="price-input"><span>مفتاح Android العام</span><input dir="ltr" value={form.iapGoogleKey} maxLength={110} onChange={(e) => setForm((f) => ({ ...f, iapGoogleKey: e.target.value.trim() }))} placeholder="goog_…" data-testid="iap-google-key" /></label>
      </div>
      <p className="hint">داخل التطبيق لا تظهر بوابة الدفع ولا الهدايا ولا أكواد الخصم (شروط المتاجر).</p>

      <h2>الهدايا والتذكير</h2>
      <label className="check-row">
        <input type="checkbox" checked={form.giftsEnabled} onChange={(e) => setForm((f) => ({ ...f, giftsEnabled: e.target.checked }))} />
        <strong>شراء اشتراك هدية</strong> <small className="muted">يدفع اللاعب فيحصل على كود يرسله لمن يريد</small>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={form.reminderEmails} onChange={(e) => setForm((f) => ({ ...f, reminderEmails: e.target.checked }))} />
        <strong>رسالة تذكير قبل انتهاء الاشتراك بيومين</strong> <small className="muted">تحتاج ربط البريد</small>
      </label>

      <div className="save-bar">
        <button className="btn primary" disabled={!dirty || busy} onClick={save} data-testid="plans-save">{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        {dirty && <button className="btn ghost" onClick={() => setForm(offerForm(settings))}>تراجع</button>}
        {msg && !dirty && <span role="status">{msg}</span>}
      </div>

      <SalesPanel currency={cur} />
    </section>
  );
}

function SalesPanel({ currency }: { currency: string }) {
  const [sales, setSales] = useState<Sales | null>(null);
  const [msg, setMsg] = useState('');
  const [coupon, setCoupon] = useState({ code: '', percent: 20, maxUses: 0, expires: '', items: [] as string[] });
  const [giftPlan, setGiftPlan] = useState<PlanId>('month');
  const [giftCount, setGiftCount] = useState(1);
  const [newCodes, setNewCodes] = useState<string[]>([]);

  const load = async () => {
    const res = await api<Sales>('/payments/sales');
    if (res.ok) setSales(res);
    else setMsg(`❌ ${res.error}`);
  };
  useEffect(() => { load(); }, []);

  const saveCoupon = async (c: Partial<Coupon> & { code: string }) => {
    const res = await api<{ coupons: Coupon[] }>('/coupons', { method: 'PUT', body: JSON.stringify(c) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setMsg('✅ حُفظ الكود');
    setSales((s) => (s ? { ...s, coupons: res.coupons } : s));
    return true;
  };
  const addCoupon = async () => {
    const expiresAt = coupon.expires ? new Date(`${coupon.expires}T23:59:59`).getTime() : null;
    if (await saveCoupon({ code: coupon.code, percent: coupon.percent, maxUses: coupon.maxUses, expiresAt, items: coupon.items, active: true })) {
      setCoupon({ code: '', percent: 20, maxUses: 0, expires: '', items: [] });
    }
  };
  const removeCoupon = async (code: string) => {
    if (!confirm(`حذف الكود ${code}؟`)) return;
    const res = await api<{ coupons: Coupon[] }>(`/coupons?code=${encodeURIComponent(code)}`, { method: 'DELETE' });
    if (res.ok) setSales((s) => (s ? { ...s, coupons: res.coupons } : s));
  };
  const makeGifts = async () => {
    const res = await api<{ codes: string[]; gifts: Gift[] }>('/gifts', { method: 'POST', body: JSON.stringify({ planId: giftPlan, count: giftCount }) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setNewCodes(res.codes);
    setSales((s) => (s ? { ...s, gifts: res.gifts } : s));
  };
  const toggleItem = (id: string) => setCoupon((c) => ({ ...c, items: c.items.includes(id) ? c.items.filter((x) => x !== id) : [...c.items, id] }));
  const money = (minor: number, cur = currency) => priceText(minor, cur);

  return (
    <>
      <h2>أكواد الخصم</h2>
      <div className="coupon-edit">
        <label className="price-input"><span>الكود</span><input dir="ltr" value={coupon.code} maxLength={30} onChange={(e) => setCoupon((c) => ({ ...c, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') }))} placeholder="EID20" data-testid="coupon-code" /></label>
        <label className="price-input"><span>الخصم ٪</span><input type="number" min={1} max={90} value={coupon.percent} onChange={(e) => setCoupon((c) => ({ ...c, percent: Number(e.target.value) }))} data-testid="coupon-percent" /></label>
        <label className="price-input"><span>مرات الاستخدام (0 = بلا حد)</span><input type="number" min={0} value={coupon.maxUses} onChange={(e) => setCoupon((c) => ({ ...c, maxUses: Number(e.target.value) }))} /></label>
        <label className="price-input"><span>ينتهي في (اختياري)</span><input type="date" value={coupon.expires} onChange={(e) => setCoupon((c) => ({ ...c, expires: e.target.value }))} /></label>
      </div>
      <div className="pick-chips" aria-label="يصلح لـ">
        <small className="muted">يصلح لـ (بدون اختيار = الكل):</small>
        {[...PLAN_IDS, ...PACK_SECTIONS.map((x) => `pack:${x}`)].map((id) => (
          <button key={id} type="button" className={`pick-chip ${coupon.items.includes(id) ? "on" : ""}`} aria-pressed={coupon.items.includes(id)} onClick={() => toggleItem(id)}>{itemName(id)}</button>
        ))}
      </div>
      <div className="row-actions">
        <button className="btn" disabled={coupon.code.length < 3} onClick={addCoupon} data-testid="coupon-add">إضافة الكود</button>
      </div>
      {sales && sales.coupons.length > 0 && (
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>الكود</th><th>الخصم</th><th>الاستخدام</th><th>ينتهي</th><th>يصلح لـ</th><th /></tr></thead>
            <tbody>
              {sales.coupons.map((c) => (
                <tr key={c.code} data-testid={`coupon-${c.code}`}>
                  <td dir="ltr">{c.code}</td>
                  <td>{c.percent}٪</td>
                  <td>{c.used}{c.maxUses ? ` / ${c.maxUses}` : ''}</td>
                  <td>{c.expiresAt ? fmtDate(c.expiresAt) : '—'}</td>
                  <td>{c.items.length ? c.items.map(itemName).join('، ') : 'الكل'}</td>
                  <td>
                    <button className="btn small" onClick={() => saveCoupon({ ...c, active: !c.active })}>{c.active ? 'إيقاف' : 'تفعيل'}</button>{' '}
                    <button className="btn small ghost" onClick={() => removeCoupon(c.code)}>حذف</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>أكواد الهدايا</h2>
      <p className="hint">أكواد اشتراك مجانية توزعها بنفسك (مسابقات، مشاهير، تعويض). اللاعب يدخل الكود من «🎁 عندي كود هدية».</p>
      <div className="price-row">
        <label className="price-input"><span>الخطة</span>
          <select value={giftPlan} onChange={(e) => setGiftPlan(e.target.value as PlanId)}>{PLAN_IDS.map((id) => <option key={id} value={id}>{PLAN_NAMES[id]}</option>)}</select>
        </label>
        <label className="price-input"><span>العدد</span><input type="number" min={1} max={50} value={giftCount} onChange={(e) => setGiftCount(Number(e.target.value))} /></label>
        <button className="btn" onClick={makeGifts} data-testid="gifts-make">إنشاء</button>
      </div>
      {newCodes.length > 0 && (
        <div className="gift-done">
          <code dir="ltr" data-testid="gifts-new">{newCodes.join('\n')}</code>
          <button className="btn small" onClick={() => navigator.clipboard?.writeText(newCodes.join('\n'))}>نسخ</button>
        </div>
      )}
      {sales && sales.gifts.length > 0 && (
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>الكود</th><th>الخطة</th><th>المصدر</th><th>الحالة</th></tr></thead>
            <tbody>
              {sales.gifts.map((g) => (
                <tr key={g.code}>
                  <td dir="ltr">{g.code}</td>
                  <td>{PLAN_NAMES[g.planId as PlanId] ?? g.planId}</td>
                  <td dir="ltr">{g.buyerEmail ?? 'من اللوحة'}</td>
                  <td>{g.void ? '↩️ ملغي' : g.redeemedBy ? `✅ استُخدم ${g.redeemedAt ? fmtDate(g.redeemedAt) : ''}` : '⏳ لم يُستخدم'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>المبيعات</h2>
      {!sales ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          {sales.revenue.months.length === 0 ? <p className="muted">لا توجد مبيعات بعد</p> : (
            <div className="table-wrap">
              <table className="admin-table" data-testid="sales-months">
                <thead><tr><th>الشهر</th><th>العمليات</th><th>الإيراد</th></tr></thead>
                <tbody>{sales.revenue.months.map((m) => <tr key={m.month + m.currency}><td dir="ltr">{m.month}</td><td>{m.n}</td><td>{money(m.total, m.currency)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {sales.revenue.items.length > 0 && (
            <div className="table-wrap">
              <table className="admin-table" data-testid="sales-items">
                <thead><tr><th>المنتج</th><th>العمليات</th><th>الإيراد</th><th>منها ضريبة</th><th>خصومات</th></tr></thead>
                <tbody>
                  {sales.revenue.items.map((r) => (
                    <tr key={r.kind + r.item + r.currency}>
                      <td>{KIND_NAME[r.kind] ?? r.kind}: {r.item === 'legacy' ? 'الاشتراك القديم' : r.kind === 'pack' ? sectionName(r.item) : PLAN_NAMES[r.item as PlanId] ?? r.item}</td>
                      <td>{r.n}</td>
                      <td>{money(r.total, r.currency)}</td>
                      <td>{r.vat ? money(r.vat, r.currency) : '—'}</td>
                      <td>{r.discount ? money(r.discount, r.currency) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {sales.revenue.refunded.count > 0 && <p className="hint">↩️ مسترجع: {sales.revenue.refunded.count} عملية بمبلغ {money(sales.revenue.refunded.totalMinor)}</p>}
        </>
      )}
      {msg && <p role="status">{msg}</p>}
    </>
  );
}
