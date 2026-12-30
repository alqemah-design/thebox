// Owner's control panel at /admin: live numbers, monetisation settings, and subscriptions.
import { useEffect, useState } from 'react';
import type { CardId } from '../../src/shared/types';
import { CardsTab } from './AdminCards';
import { ContentTab } from './AdminContent';
import { FootballTab } from './AdminFootball';
import { SectionTab } from './AdminSection';
import { CitiesTab } from './AdminCities';
import { TagSectionTab } from './AdminTagSection';
import { LogTab, MailSecurityTab, MessagesTab, RoomsTab, TimersTab } from './AdminOps';
import { LookTab } from './AdminLook';
import { HarmonyTab } from './AdminHarmony';
import type { Season, Theme, TvMode } from '../../src/shared/look';
import { ReviewTab } from './AdminReview';
import { PlansTab } from './AdminPlans';
import { AppTab } from './AdminApp';
import { StatsTab } from './AdminStats';
import { UpdatesTab } from './AdminUpdates';

export interface Settings {
  requireAccount: boolean;
  freeGames: number;
  subscriptionDays: number;
  priceLabel: string;
  paymentUrl: string;
  freeMaxPlayers: number;
  hardItemsPaidOnly: boolean;
  presenterPaidOnly: boolean;
  cardsEnabled: boolean;
  cardsPaidOnly: boolean;
  disabledCards: CardId[];
  footballEnabled: boolean;
  footballPaidOnly: boolean;
  /** The other facts sections (artists…): on or off, free or for subscribers. */
  sections?: Record<string, { enabled: boolean; paidOnly: boolean }>;
  hideSuggestions: boolean;
  freeEnabled: boolean;
  guessSuggestions: boolean;
  challengeSuggestions?: boolean;
  footballAiEngine: 'none' | 'claude';
  /** Masked by the server. */
  claudeApiKey: string;
  hasClaudeKey: boolean;
  claudeModel: string;
  announcement: string;
  maintenance: boolean;
  paymentProvider: 'none' | 'moyasar' | 'tap' | 'stripe';
  /** Masked by the server, e.g. "sk_live_••••abcd". */
  paymentSecretKey: string;
  hasSecretKey: boolean;
  price: number;
  priceMinor: number;
  currency: string;
  paymentDescription: string;
  siteUrl: string;
  hideSeconds: number;
  askSeconds: number;
  guessSeconds: number;
  revealSeconds: number;
  offlineSeconds: number;
  turnsPerPlayer: number;
  minTurns: number;
  forceUpdateVersion: string;
  /** Shortened by the server (it may contain a secret token). */
  deployHookUrl: string;
  hasDeployHook: boolean;
  updateMethod: 'hook' | 'github';
  updateRepo: string;
  updateBranch: string;
  releaseBranch: string;
  /** Masked by the server. */
  githubToken: string;
  hasGithubToken: boolean;
  autoForceDevices: boolean;
  contactEmail: string;
  mailProvider: 'none' | 'resend';
  /** Masked by the server. */
  mailApiKey: string;
  hasMailKey: boolean;
  mailFrom: string;
  /** Plans and packs in use (the server fills in the suggested ones). */
  plans?: Record<string, { enabled: boolean; priceMinor: number; apple: string; google: string }>;
  packs?: Record<string, { enabled: boolean; priceMinor: number; apple: string; google: string }>;
  vatEnabled?: boolean;
  vatRate?: number;
  vatNote?: string;
  giftsEnabled?: boolean;
  iapAppleKey?: string;
  iapGoogleKey?: string;
  /** «📱 التطبيق» (AdminApp.tsx). */
  reviewEmail?: string;
  reviewCode?: string;
  appleTeamId?: string;
  androidCertSha256?: string;
  reminderEmails?: boolean;
  /** Seasonal theme, the TV's mode, and the computer player (AdminLook.tsx). */
  season?: Season;
  seasonAuto?: boolean;
  theme?: Theme;
  tvMode?: TvMode;
  /** Background music for everyone, and its loudness in percent. */
  music?: boolean;
  musicVolume?: number;
  botEnabled?: boolean;
  /** «🤝 صناديق التناغم» (AdminHarmony.tsx). */
  harmonyEnabled?: boolean;
  harmonyPaidOnly?: boolean;
  harmonySeconds?: number;
  harmonyCategories?: string[] | null;
}
interface Overview {
  settings: Settings;
  live: { rooms: number; roomsPlaying: number; playersOnline: number; screens: number; roomsCreated: number; gamesStarted: number; startedAt: number };
  accounts: { accounts: number; paid: number; exhausted: number; gamesStarted: number };
  payments: { paidCount: number; pendingCount: number; revenueMinor: Record<string, number> };
  checks?: { contentTable: boolean; mailer: boolean; mailerKind: string; siteUrl: boolean; checkout: boolean; appVars?: { reviewLogin: boolean; appleTeamId: boolean; androidCert: boolean } };
}
interface Order {
  orderId: string; email: string; provider: string; amountMinor: number; currency: string; days: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded'; kind?: 'plan' | 'pack' | 'gift'; item?: string; coupon?: string; giftCode?: string; createdAt: number; paidAt: number | null; note?: string;
}
interface AccountRow { email: string; gamesStarted: number; freeLeft: number; paid: boolean; createdAt: number; paidUntil: number | null }

import { TOKEN_KEY } from './adminToken';
import { countLabel } from '../../src/shared/countLabel';

export { TOKEN_KEY };
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('ar-SA-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });

export async function api<T>(path: string, init: RequestInit = {}): Promise<T & { ok: boolean; error?: string }> {
  let token = '';
  try { token = sessionStorage.getItem(TOKEN_KEY) ?? ''; } catch { /* ignore */ }
  try {
    const res = await fetch(`/api/admin${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      // Not the app's reply: a page from Cloudflare (a limit reached, say). Show its code to look it up.
      const code = /error code:?\s*(\d{3,4})/i.exec(text)?.[1];
      body = { ok: false, error: `استجابة غير متوقعة من الخادم (${code ? `رمز ${code}، ` : ''}الحالة ${res.status})` };
    }
    if (res.status === 401 && path !== '/login') {
      try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    }
    return body;
  } catch {
    return { ok: false, error: 'تعذّر الاتصال بالخادم' } as T & { ok: boolean; error?: string };
  }
}

type Tab = 'overview' | 'app' | 'look' | 'harmony' | 'stats' | 'review' | 'cards' | 'football' | 'artists' | 'cities' | 'cars' | 'brands' | 'content' | 'timers' | 'rooms' | 'log' | 'money' | 'plans' | 'pay' | 'mail' | 'accounts' | 'updates' | 'messages';
const TABS: [Tab, string][] = [
  ['overview', 'نظرة عامة'],
  ['stats', 'الإحصائيات'],
  ['content', 'المحتوى'],
  ['review', '🤖 الاقتراحات'],
  ['football', '⚽ لاعبين'],
  ['artists', '🎤 فنانين'],
  ['cities', '🏙️ عواصم'],
  ['cars', '🚗 سيارات'],
  ['brands', '🏷️ براندات'],
  ['cards', 'الكروت'],
  ['harmony', '🤝 التناغم'],
  ['look', '🎨 المظهر والموسيقى والروبوت'],
  ['timers', 'المؤقتات والاقتراحات'],
  ['rooms', 'الغرف'],
  ['messages', '✉️ الرسائل'],
  ['log', 'سجل الأسئلة'],
  ['money', 'الربح والاشتراك'],
  ['plans', 'الخطط والأسعار'],
  ['app', '📱 التطبيق'],
  ['pay', 'بوابة الدفع'],
  ['mail', 'البريد والأمان'],
  ['accounts', 'الحسابات'],
  ['updates', 'التحديثات'],
];

export function AdminPanel() {
  const [authed, setAuthed] = useState(() => {
    try { return !!sessionStorage.getItem(TOKEN_KEY); } catch { return false; }
  });
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');

  const load = async () => {
    const res = await api<Overview>('/overview');
    if (!res.ok) {
      setError(res.error ?? '');
      if (!sessionStorage.getItem(TOKEN_KEY)) setAuthed(false);
      return;
    }
    setError('');
    setData(res);
  };
  useEffect(() => {
    if (!authed) return;
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [authed]);

  if (!authed) return <AdminLogin onDone={() => setAuthed(true)} />;

  return (
    <main className="admin">
      <header className="admin-head">
        <h1>لوحة التحكم</h1>
        <button
          className="btn ghost"
          onClick={async () => {
            await api('/logout', { method: 'POST' });
            try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
            setAuthed(false);
          }}
        >خروج</button>
      </header>
      <nav className="tabs admin-tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!data ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          {tab === 'overview' && <OverviewTab d={data} onSaved={load} goTo={setTab} />}
          {tab === 'stats' && <StatsTab />}
          {tab === 'content' && <ContentTab />}
          {tab === 'review' && <ReviewTab settings={data.settings} onSaved={load} />}
          {tab === 'cards' && <CardsTab settings={data.settings} onSaved={load} />}
          {tab === 'football' && <FootballTab settings={data.settings} onSaved={load} />}
          {tab === 'artists' && <SectionTab section="artists" settings={data.settings} onSaved={load} />}
          {tab === 'cities' && <CitiesTab settings={data.settings} onSaved={load} />}
          {(tab === 'cars' || tab === 'brands') && <TagSectionTab key={tab} section={tab} settings={data.settings} onSaved={load} />}
          {tab === 'look' && <LookTab settings={data.settings} onSaved={load} />}
          {tab === 'harmony' && <HarmonyTab settings={data.settings} onSaved={load} />}
          {tab === 'timers' && <TimersTab settings={data.settings} onSaved={load} />}
          {tab === 'rooms' && <RoomsTab />}
          {tab === 'log' && <LogTab />}
          {tab === 'messages' && <MessagesTab />}
          {tab === 'updates' && <UpdatesTab settings={data.settings} onSaved={load} />}
          {tab === 'money' && <MoneyTab settings={data.settings} onSaved={load} mailerReady={data.checks?.mailer} />}
          {tab === 'plans' && <PlansTab settings={data.settings} onSaved={load} />}
          {tab === 'app' && <AppTab settings={data.settings} appVars={data.checks?.appVars} onSaved={load} />}
          {tab === 'pay' && <PaymentsTab settings={data.settings} onSaved={load} />}
          {tab === 'mail' && <MailSecurityTab settings={data.settings} onSaved={load} />}
          {tab === 'accounts' && <AccountsTab defaultDays={data.settings.subscriptionDays} onChange={load} />}
        </>
      )}
    </main>
  );
}

function AdminLogin({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A fresh install has no admin password yet: send the owner to the set-up wizard.
  useEffect(() => {
    fetch('/api/setup/status')
      .then((r) => r.json())
      .then((st: { installed?: boolean }) => { if (st.installed === false) location.replace('/setup'); })
      .catch(() => { /* offline: the login form still shows */ });
  }, []);
  return (
    <main className="admin admin-login">
      <h1>لوحة التحكم</h1>
      <form
        className="panel stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const res = await api<{ token: string }>('/login', { method: 'POST', body: JSON.stringify({ password }) });
          setBusy(false);
          if (!res.ok) return setError(res.error ?? 'تعذّر الدخول');
          try { sessionStorage.setItem(TOKEN_KEY, res.token); } catch { /* ignore */ }
          onDone();
        }}
      >
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="كلمة المرور" aria-label="كلمة المرور" autoFocus />
        <button className="btn primary" disabled={busy || !password}>دخول</button>
        {error && <p className="error-text" role="alert">{error}</p>}
      </form>
      <a className="link" href="/">← الرجوع للعبة</a>
    </main>
  );
}

export function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="stat-tile">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

function OverviewTab({ d, onSaved, goTo }: { d: Overview; onSaved: () => void; goTo: (t: Tab) => void }) {
  const conv = d.accounts.accounts ? Math.round((d.accounts.paid / d.accounts.accounts) * 100) : 0;
  return (
    <section className="admin-section">
      <GameModeCard d={d} onSaved={onSaved} goTo={goTo} />
      {d.checks && <LaunchChecks d={d} />}
      <h2>الآن</h2>
      <div className="stat-grid">
        <Stat label="غرف مفتوحة" value={d.live.rooms} />
        <Stat label="جولات جارية" value={d.live.roomsPlaying} />
        <Stat label="لاعبون متصلون" value={d.live.playersOnline} />
        <Stat label="شاشات عرض" value={d.live.screens} />
      </div>
      <h2>منذ تشغيل الخادم <small className="muted">({fmtDate(d.live.startedAt)})</small></h2>
      <div className="stat-grid">
        <Stat label="غرف أُنشئت" value={d.live.roomsCreated} />
        <Stat label="جولات بدأت" value={d.live.gamesStarted} />
      </div>
      <h2>الحسابات</h2>
      {!d.settings.requireAccount && <p className="hint">الحسابات مُعطّلة حالياً: اللعبة مجانية للجميع. فعّلها من «الربح والاشتراك».</p>}
      <div className="stat-grid">
        <Stat label="حسابات" value={d.accounts.accounts} />
        <Stat label="مشتركون" value={d.accounts.paid} hint={`${conv}% من الحسابات`} />
        <Stat label="أنهوا المجاني ولم يشتركوا" value={d.accounts.exhausted} hint="فرصة تحويل" />
        <Stat label="جولات من الحسابات" value={d.accounts.gamesStarted} />
      </div>
      <h2>المدفوعات الإلكترونية</h2>
      <div className="stat-grid">
        <Stat label="دفعات مكتملة" value={d.payments.paidCount} />
        <Stat label="بانتظار التأكيد" value={d.payments.pendingCount} />
        {Object.entries(d.payments.revenueMinor).map(([cur, minor]) => (
          <Stat key={cur} label={`الإيراد (${cur})`} value={(minor / 10 ** (['KWD', 'BHD', 'OMR', 'JOD'].includes(cur) ? 3 : 2)).toLocaleString('en')} />
        ))}
      </div>
    </section>
  );
}

/** Shown where sign-up is turned on: the stores must be told reviewers need an account. */
const STORE_SIGNIN_HINT = 'تطبيق الجوال في المتاجر: قبل تفعيله احفظ حساب المراجعين في «📱 التطبيق»، وغيّر «تفاصيل تسجيل الدخول» في Play Console إلى «نعم» بالبريد والرمز، واكتبهما في App Store Connect ← App Review Information. وإلا قد ترفض المتاجر التحديث.';

/** Open to everyone (free, no sign-up) or sign-up with free games then a subscription. One switch. */
function GameModeCard({ d, onSaved, goTo }: { d: Overview; onSaved: () => void; goTo: (t: Tab) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const open = !d.settings.requireAccount;
  const mailReady = d.checks?.mailer ?? false;
  const switchTo = async (requireAccount: boolean) => {
    if (requireAccount && !mailReady) {
      setMsg('اربط البريد أولاً من «البريد والأمان»، وإلا لن تصل رموز الدخول للاعبين ولن يستطيعوا إنشاء غرف.');
      return;
    }
    if (requireAccount && !confirm(`سيحتاج منشئ الغرفة حساباً بالبريد، وله ${countLabel(d.settings.freeGames, 'لعبة')} مجانية ثم الاشتراك. المدعوون لا يحتاجون حساباً.\n\n📱 ${STORE_SIGNIN_HINT}\n\nمتابعة؟`)) return;
    setBusy(true);
    const res = await api('/settings', { method: 'PUT', body: JSON.stringify({ requireAccount }) });
    setBusy(false);
    setMsg(res.ok ? '' : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };
  return (
    <div className={`mode-card ${open ? 'open' : 'paid'}`} data-testid="game-mode">
      <div className="mode-text">
        <strong>{open ? '🟢 اللعبة مفتوحة مجاناً للجميع' : '🔒 إنشاء الغرفة يحتاج تسجيلاً'}</strong>
        <small>
          {open
            ? 'أي شخص ينشئ غرفة بدون تسجيل وبلا حدود. الأنسب لبداية الإطلاق حتى تنتشر اللعبة.'
            : `منشئ الغرفة يسجّل ببريده، وله ${countLabel(d.settings.freeGames, 'لعبة')} مجانية ثم الاشتراك. المدعوون يلعبون بدون حساب.`}
        </small>
      </div>
      <div className="mode-actions">
        {open ? (
          <button className="btn small" disabled={busy} onClick={() => switchTo(true)}>🔒 تفعيل التسجيل</button>
        ) : (
          <button className="btn small primary" disabled={busy} onClick={() => switchTo(false)}>🟢 فتح اللعبة للجميع</button>
        )}
        <button className="link" onClick={() => goTo('money')}>الخيارات</button>
      </div>
      {msg && <p className="hint warn-text">{msg} {!mailReady && <button className="link" onClick={() => goTo('mail')}>اربط البريد</button>}</p>}
    </div>
  );
}

/** What is ready for a public launch and what is still missing. */
function LaunchChecks({ d }: { d: Overview }) {
  const c = d.checks!;
  const paid = d.settings.requireAccount;
  const rows: [boolean, string, string][] = [
    [c.contentTable, 'جدول المحتوى في القاعدة', 'شغّل migrations/0002_content.sql على قاعدة D1 حتى تُحفظ تعديلات الأسئلة والأشياء.'],
    [c.siteUrl, 'رابط اللعبة العام', 'اكتب https://albox.fun في «بوابة الدفع ← رابط اللعبة العام».'],
  ];
  if (paid) {
    rows.push([c.mailer, 'إرسال رموز الدخول بالبريد', c.mailerKind === 'resend'
      ? 'أكمل مفتاح Resend وعنوان المرسل من «البريد والأمان».'
      : 'الرموز لا تصل للاعبين بعد. اربط البريد من تبويب «البريد والأمان».']);
    rows.push([c.checkout || !!d.settings.paymentUrl, 'وسيلة دفع', 'فعّل بوابة دفع أو ضع رابط دفع، وإلا يرى اللاعب «الاشتراك سيتوفر قريباً».']);
  }
  const missing = rows.filter((r) => !r[0]);
  return (
    <div className={`launch-checks ${missing.length ? 'warn' : 'ok'}`} data-testid="launch-checks">
      <h2>{missing.length ? `⚠️ قبل الإطلاق: ${missing.length} ناقص` : '✅ جاهز للإطلاق'}</h2>
      <ul>
        {rows.map(([ok, label, fix]) => (
          <li key={label}>{ok ? '✅' : '❌'} <strong>{label}</strong>{!ok && <small> — {fix}</small>}</li>
        ))}
      </ul>
    </div>
  );
}

export function Toggle({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting toggle">
      <span className="setting-text"><strong>{label}</strong><small>{help}</small></span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
export function Field({ label, help, children }: { label: string; help: string; children: React.ReactNode }) {
  return (
    <label className="setting">
      <span className="setting-text"><strong>{label}</strong><small>{help}</small></span>
      {children}
    </label>
  );
}

function MoneyTab({ settings, onSaved, mailerReady }: { settings: Settings; onSaved: () => void; mailerReady?: boolean }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = JSON.stringify(form) !== JSON.stringify(settings);
  const warnings = [
    form.requireAccount && !form.paymentUrl && form.paymentProvider === 'none' && 'لا توجد بوابة دفع ولا رابط دفع: اللاعب يرى «الاشتراك سيتوفر قريباً» بعد انتهاء المجاني.',
    form.requireAccount && mailerReady === false && 'البريد غير مربوط: رموز الدخول لن تصل للاعبين، فلن يستطيعوا إنشاء غرف. اربطه من «البريد والأمان».',
    !form.requireAccount && (form.hardItemsPaidOnly || form.presenterPaidOnly || form.cardsPaidOnly || form.footballPaidOnly || form.freeMaxPlayers < 12) &&
      'قيود المشتركين لا تعمل إلا عند تفعيل «إنشاء الغرفة يحتاج حساباً».',
  ].filter(Boolean) as string[];

  const save = async () => {
    setBusy(true);
    // Only this tab's fields: payment gateway fields (and the masked key) are saved from their own tab.
    const { requireAccount, freeGames, subscriptionDays, priceLabel, paymentUrl, freeMaxPlayers, hardItemsPaidOnly, presenterPaidOnly, cardsPaidOnly, footballPaidOnly, announcement, maintenance, contactEmail } = form;
    const patch = { requireAccount, freeGames, subscriptionDays, priceLabel, paymentUrl, freeMaxPlayers, hardItemsPaidOnly, presenterPaidOnly, cardsPaidOnly, footballPaidOnly, announcement, maintenance, contactEmail };
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setBusy(false);
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setForm(res.settings);
    setMsg('✅ تم الحفظ، والتغيير يعمل فوراً');
    onSaved();
  };

  return (
    <section className="admin-section">
      <h2>الحساب والألعاب المجانية</h2>
      <Toggle label="إنشاء الغرفة يحتاج حساباً بالبريد" help="عند الإيقاف: اللعبة مجانية وبلا حدود للجميع. المدعوون لا يحتاجون حساباً أبداً." checked={form.requireAccount} onChange={(v) => set('requireAccount', v)} />
      <p className="hint" data-testid="store-signin-hint">📱 {STORE_SIGNIN_HINT}</p>
      <Field label="عدد الألعاب المجانية قبل الاشتراك" help="كل جولة يبدأها صاحب الغرفة تُحسب. 0 = الاشتراك مطلوب من البداية.">
        <input type="number" inputMode="numeric" min={0} max={1000} value={form.freeGames} onChange={(e) => set('freeGames', Number(e.target.value))} />
      </Field>

      <h2>الاشتراك والدفع</h2>
      <Field label="نص السعر (للرابط الثابت فقط)" help="يظهر فقط عند الدفع برابط ثابت دون بوابة. مع البوابة تظهر الخطط من «الخطط والأسعار».">
        <input value={form.priceLabel} maxLength={60} onChange={(e) => set('priceLabel', e.target.value)} placeholder="19 ريال شهرياً" />
      </Field>
      <Field label="رابط دفع ثابت (اختياري)" help="يُستخدم فقط إذا لم تربط بوابة دفع من تبويب «بوابة الدفع». بعد الدفع تمنح الاشتراك يدوياً من «الحسابات».">
        <input dir="ltr" type="url" value={form.paymentUrl} onChange={(e) => set('paymentUrl', e.target.value)} placeholder="https://" />
      </Field>
      <Field label="مدة الاشتراك (أيام)" help="المدة الافتراضية عند منح اشتراك من تبويب الحسابات">
        <input type="number" inputMode="numeric" min={1} max={3650} value={form.subscriptionDays} onChange={(e) => set('subscriptionDays', Number(e.target.value))} />
      </Field>

      <h2>مزايا للمشتركين فقط</h2>
      <Field label="أقصى عدد لاعبين في الغرفة المجانية" help="المشترك يحصل دائماً على 12 لاعباً">
        <select value={form.freeMaxPlayers} onChange={(e) => set('freeMaxPlayers', Number(e.target.value))}>
          {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <option key={n} value={n}>{n === 12 ? '12 (بدون حد)' : n}</option>)}
        </select>
      </Field>
      <Toggle label="الأشياء الصعبة 🔥 للمشتركين" help="30 شيئاً صعباً مثل بذور البطيخ والخلخال" checked={form.hardItemsPaidOnly} onChange={(v) => set('hardItemsPaidOnly', v)} />
      <Toggle label="شاشة العرض 📺 للمشتركين" help="عرض اللعبة على التلفزيون أو اللابتوب" checked={form.presenterPaidOnly} onChange={(v) => set('presenterPaidOnly', v)} />
      <Toggle label="كروت المساعدة 🃏 للمشتركين" help="كرت سري لكل لاعب قبل كل جولة. اختيار الكروت نفسها من تبويب «الكروت»" checked={form.cardsPaidOnly} onChange={(v) => set('cardsPaidOnly', v)} />
      <Toggle label="قسم كرة القدم ⚽ للمشتركين" help="إخفاء لاعب كرة قدم حالي أو معتزل. إدارة اللاعبين من تبويب «كرة القدم»" checked={form.footballPaidOnly} onChange={(v) => set('footballPaidOnly', v)} />

      <h2>التواصل والتشغيل</h2>
      <Field label="إعلان في الصفحة الرئيسية" help="عرض أو خبر يراه كل اللاعبين. اتركه فارغاً لإخفائه.">
        <textarea rows={2} maxLength={200} value={form.announcement} onChange={(e) => set('announcement', e.target.value)} placeholder="مثلاً: خصم 50٪ على الاشتراك بمناسبة العيد 🎉" />
      </Field>
      <Field label="بريد التواصل" help="لا يظهر في الموقع: تصل إليه رسائل صفحة «راسلنا» (/contact) إن كان البريد مربوطاً، وتجدها كلها في تبويب «✉️ الرسائل».">
        <input dir="ltr" type="email" maxLength={254} value={form.contactEmail ?? ''} onChange={(e) => set('contactEmail', e.target.value)} placeholder="support@albox.fun" />
      </Field>
      <Toggle label="وضع الصيانة" help="يمنع إنشاء غرف جديدة، والجولات الجارية تكمل عادي" checked={form.maintenance} onChange={(v) => set('maintenance', v)} />

      {warnings.map((w) => <p key={w} className="hint warn-text">⚠️ {w}</p>)}
      <div className="save-bar">
        <button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ التغييرات'}</button>
        {dirty && <button className="btn ghost" onClick={() => setForm(settings)}>تراجع</button>}
        {msg && !dirty && <span role="status">{msg}</span>}
      </div>
    </section>
  );
}

function AccountsTab({ defaultDays, onChange }: { defaultDays: number; onChange: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AccountRow[] | null>(null);
  const [msg, setMsg] = useState('');
  const [email, setEmail] = useState('');
  const [days, setDays] = useState(defaultDays);

  const load = async (query = q) => {
    const res = await api<{ accounts: AccountRow[] }>(`/accounts?q=${encodeURIComponent(query)}`);
    if (res.ok) setRows(res.accounts);
  };
  useEffect(() => { load(''); }, []);

  const act = async (path: 'grant' | 'revoke', target: string) => {
    const res = await api(`/accounts/${path}`, { method: 'POST', body: JSON.stringify({ email: target, days }) });
    setMsg(res.ok ? `✅ ${path === 'grant' ? `تم منح ${target} اشتراكاً لمدة ${countLabel(days, 'يوم')}` : `تم إلغاء اشتراك ${target}`}` : `❌ ${res.error}`);
    load();
    onChange();
  };

  return (
    <section className="admin-section">
      <h2>منح اشتراك يدوياً</h2>
      <p className="hint">استخدمه بعد استلام دفعة يدوية (تحويل بنكي مثلاً)، أو لإهداء اشتراك. إذا لم يكن للبريد حساب يُنشأ له حساب.</p>
      <form className="grant-form" onSubmit={(e) => { e.preventDefault(); act('grant', email); }}>
        <input dir="ltr" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@example.com" aria-label="البريد" />
        <input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="عدد الأيام" />
        <button className="btn primary">منح</button>
      </form>
      {msg && <p role="status">{msg}</p>}

      <h2>الحسابات</h2>
      <input type="search" value={q} onChange={(e) => { setQ(e.target.value); load(e.target.value); }} placeholder="ابحث بالبريد" aria-label="بحث" />
      {!rows ? <p className="muted">جارٍ التحميل…</p> : rows.length === 0 ? <p className="muted">لا توجد حسابات بعد</p> : (
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>البريد</th><th>جولات</th><th>الحالة</th><th>منذ</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.email}>
                  <td dir="ltr">{r.email}</td>
                  <td>{r.gamesStarted}</td>
                  <td>{r.paid ? `⭐ مشترك حتى ${fmtDate(r.paidUntil!)}` : r.freeLeft > 0 ? `مجاني (متبقي ${r.freeLeft})` : 'انتهى المجاني'}</td>
                  <td>{fmtDate(r.createdAt)}</td>
                  <td>
                    {r.paid
                      ? <button className="btn small ghost" onClick={() => confirm(`إلغاء اشتراك ${r.email}؟`) && act('revoke', r.email)}>إلغاء</button>
                      : <button className="btn small" onClick={() => act('grant', r.email)}>منح {countLabel(days, 'يوم')}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------- Payment gateway ---------------- */

const PROVIDERS_INFO = {
  none: { name: 'بدون بوابة', where: '', key: '' },
  moyasar: { name: 'ميسّر Moyasar', where: 'السعودية: مدى، فيزا، ماستركارد، Apple Pay', key: 'لوحة ميسّر ← Settings ← API Keys ← Secret Key (يبدأ بـ sk_test_ للتجربة أو sk_live_)' },
  tap: { name: 'تاب Tap', where: 'الخليج: مدى، KNET، بنفت، فيزا، Apple Pay', key: 'لوحة تاب ← goSell ← API Credentials ← Secret Key (يبدأ بـ sk_test_ أو sk_live_)' },
  stripe: { name: 'سترايب Stripe', where: 'دولي: بطاقات وApple Pay وGoogle Pay', key: 'لوحة Stripe ← Developers ← API keys ← Secret key (يبدأ بـ sk_test_ أو sk_live_)' },
} as const;
const CURRENCIES = ['SAR', 'AED', 'KWD', 'BHD', 'QAR', 'OMR', 'JOD', 'EGP', 'USD', 'EUR'];
const STATUS_TEXT = { paid: '✅ مدفوع', pending: '⏳ بانتظار التأكيد', failed: '❌ لم يكتمل', refunded: '↩️ مسترجع' } as const;
const ORDER_ITEM: Record<string, string> = { night: 'ليلة', week: 'أسبوع', month: 'شهر', year: 'سنة', football: 'قسم اللاعبين', artists: 'قسم الفنانين', cities: 'قسم العواصم', cars: 'قسم السيارات', brands: 'قسم البراندات' };
const orderItem = (o: Order) => `${o.kind === 'gift' ? '🎁 هدية ' : ''}${ORDER_ITEM[o.item ?? ''] ?? (o.kind === 'pack' ? o.item : countLabel(o.days ?? 0, 'يوم'))}${o.coupon ? ` · ${o.coupon}` : ''}`;

const paymentForm = (s: Settings) => ({
  paymentProvider: s.paymentProvider,
  paymentSecretKey: '',
  currency: s.currency,
  paymentDescription: s.paymentDescription,
  siteUrl: s.siteUrl,
});

function PaymentsTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const initial = paymentForm(settings);
  const [form, setForm] = useState(initial);
  // The panel refreshes every few seconds: only reset the form when the saved settings actually change.
  const savedKey = JSON.stringify(initial);
  useEffect(() => setForm(paymentForm(settings)), [savedKey]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ enabled: boolean; webhookUrl: string; orders: Order[] } | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const loadInfo = async () => {
    const res = await api<{ enabled: boolean; webhookUrl: string; orders: Order[] }>('/payments');
    if (res.ok) setInfo(res);
  };
  useEffect(() => { loadInfo(); }, [settings]);

  const save = async () => {
    setBusy(true);
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(form) });
    setBusy(false);
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setMsg('✅ تم الحفظ');
    setForm(paymentForm(res.settings));
    onSaved();
  };
  const test = async () => {
    setMsg('جارٍ اختبار الاتصال…');
    const res = await api<{ message: string }>('/payments/test', { method: 'POST' });
    setMsg(res.ok ? `✅ ${res.message}` : `❌ ${res.error}`);
  };
  const removeKey = async () => {
    if (!confirm('حذف المفتاح السري؟ سيتوقف الدفع الإلكتروني.')) return;
    const res = await api('/settings', { method: 'PUT', body: JSON.stringify({ paymentSecretKey: null }) });
    setMsg(res.ok ? '✅ حُذف المفتاح' : `❌ ${res.error}`);
    onSaved();
  };
  const recheck = async (orderId: string) => {
    const res = await api<{ status: string }>('/payments/confirm', { method: 'POST', body: JSON.stringify({ orderId }) });
    setMsg(res.ok ? `الحالة الآن: ${STATUS_TEXT[res.status as keyof typeof STATUS_TEXT] ?? res.status}` : `❌ ${res.error}`);
    loadInfo();
    onSaved();
  };
  const refund = async (o: Order) => {
    if (!confirm(`تسجيل استرجاع دفعة ${o.email}؟ سيُسحب ما اشتراه (الأيام أو القسم أو كود الهدية).\nأعد المبلغ نفسه من لوحة المزوّد إن لم تكن فعلت.`)) return;
    const res = await api('/payments/refund', { method: 'POST', body: JSON.stringify({ orderId: o.orderId }) });
    setMsg(res.ok ? '✅ سُجّل الاسترجاع' : `❌ ${res.error}`);
    loadInfo();
    onSaved();
  };
  const p = PROVIDERS_INFO[form.paymentProvider];

  return (
    <section className="admin-section">
      <p className={`hint ${info?.enabled ? '' : 'warn-text'}`} data-testid="pay-status">
        {info?.enabled ? '✅ الدفع الإلكتروني مفعّل: زر «اشترك الآن» يفتح صفحة الدفع، والاشتراك يتفعّل تلقائياً بعد الدفع.' : '⚠️ الدفع الإلكتروني غير مفعّل بعد. اختر المزوّد، والصق المفتاح السري، وحدد السعر، ثم احفظ.'}
      </p>

      <h2>1. مزوّد الدفع</h2>
      <div className="provider-grid" role="radiogroup" aria-label="مزوّد الدفع">
        {(Object.keys(PROVIDERS_INFO) as (keyof typeof PROVIDERS_INFO)[]).map((k) => (
          <button key={k} role="radio" aria-checked={form.paymentProvider === k} className={`mode ${form.paymentProvider === k ? 'on' : ''}`} onClick={() => set('paymentProvider', k)}>
            <strong>{PROVIDERS_INFO[k].name}</strong>
            <small>{PROVIDERS_INFO[k].where || 'الاشتراك برابط ثابت أو يدوياً'}</small>
          </button>
        ))}
      </div>

      {form.paymentProvider !== 'none' && (
        <>
          <h2>2. المفتاح السري</h2>
          <Field label="المفتاح السري (Secret Key)" help={`${p.key}. يُحفظ على الخادم فقط ولا يظهر للاعبين. اتركه فارغاً للإبقاء على المحفوظ.`}>
            <input
              dir="ltr"
              type="password"
              autoComplete="off"
              value={form.paymentSecretKey}
              onChange={(e) => set('paymentSecretKey', e.target.value.trim())}
              placeholder={settings.hasSecretKey ? `محفوظ: ${settings.paymentSecretKey}` : 'sk_test_…'}
            />
          </Field>
          {settings.hasSecretKey && <button className="link" onClick={removeKey}>حذف المفتاح المحفوظ</button>}
          {form.paymentSecretKey.startsWith('sk_test') || settings.paymentSecretKey.startsWith('sk_test')
            ? <p className="hint">🧪 مفتاح تجريبي: الدفعات تجريبية ولا يُخصم أي مبلغ حقيقي. استبدله بمفتاح sk_live عند الإطلاق.</p> : null}
        </>
      )}

      <h2>3. العملة والوصف</h2>
      <p className="hint">الأسعار والخطط (ليلة، أسبوع، شهر، سنة) وأكواد الخصم من تبويب «الخطط والأسعار».</p>
      <Field label="العملة" help="عملة الدفع عند المزوّد. تغييرها يحوّل الأسعار المحفوظة بنفس الأرقام.">
        <select value={form.currency} onChange={(e) => set('currency', e.target.value)}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="وصف الدفع" help="يظهر في صفحة الدفع والإيصال">
        <input value={form.paymentDescription} maxLength={80} onChange={(e) => set('paymentDescription', e.target.value)} />
      </Field>

      <h2>4. رابط الموقع</h2>
      <Field label="رابط اللعبة العام" help="يرجع إليه اللاعب بعد الدفع، ويستقبل عليه الخادم إشعارات الدفع. يجب أن يبدأ بـ https://">
        <input dir="ltr" type="url" value={form.siteUrl} onChange={(e) => set('siteUrl', e.target.value)} placeholder="https://play.example.com" />
      </Field>
      {!form.siteUrl && location.protocol === 'https:' && (
        <button className="link" onClick={() => set('siteUrl', location.origin)}>استخدم الرابط الحالي ({location.host})</button>
      )}
      {info?.webhookUrl && (
        <div className="setting">
          <span className="setting-text">
            <strong>رابط الإشعارات (Webhook)</strong>
            <small>اختياري لكن يُنصح به: أضفه في لوحة المزوّد ليتفعّل الاشتراك حتى لو أغلق اللاعب الصفحة قبل الرجوع. (ميسّر يستقبله تلقائياً مع كل فاتورة.)</small>
          </span>
          <code className="copy" dir="ltr" onClick={() => navigator.clipboard?.writeText(info.webhookUrl)} title="اضغط للنسخ">{info.webhookUrl}</code>
        </div>
      )}

      <div className="save-bar">
        <button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        {form.paymentProvider !== 'none' && <button className="btn" disabled={dirty} onClick={test} title={dirty ? 'احفظ أولاً' : ''}>اختبار الاتصال</button>}
        {msg && <span role="status">{msg}</span>}
      </div>

      <h2>آخر الدفعات</h2>
      {!info ? <p className="muted">جارٍ التحميل…</p> : info.orders.length === 0 ? <p className="muted">لا توجد دفعات بعد</p> : (
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>التاريخ</th><th>البريد</th><th>المشتريات</th><th>المبلغ</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {info.orders.map((o) => (
                <tr key={o.orderId} title={o.note ?? o.orderId}>
                  <td>{fmtDate(o.createdAt)}</td>
                  <td dir="ltr">{o.email}</td>
                  <td>{orderItem(o)}</td>
                  <td dir="ltr">{(o.amountMinor / 10 ** (['KWD', 'BHD', 'OMR', 'JOD'].includes(o.currency) ? 3 : 2)).toFixed(2)} {o.currency}</td>
                  <td>{STATUS_TEXT[o.status]}{o.note ? ` · ${o.note}` : ''}</td>
                  <td>
                    {(o.status === 'pending' || o.status === 'failed') && <button className="btn small" onClick={() => recheck(o.orderId)}>إعادة التحقق</button>}
                    {o.status === 'paid' && <button className="btn small ghost" onClick={() => refund(o)} data-testid={`refund-${o.orderId}`}>استرجاع</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
