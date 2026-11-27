// Owner's control panel at /admin: live numbers, monetisation settings, and subscriptions.
import { useEffect, useState } from 'react';

interface Settings {
  requireAccount: boolean;
  freeGames: number;
  subscriptionDays: number;
  priceLabel: string;
  paymentUrl: string;
  freeMaxPlayers: number;
  hardItemsPaidOnly: boolean;
  presenterPaidOnly: boolean;
  announcement: string;
  maintenance: boolean;
}
interface Overview {
  settings: Settings;
  live: { rooms: number; roomsPlaying: number; playersOnline: number; screens: number; roomsCreated: number; gamesStarted: number; startedAt: number };
  accounts: { accounts: number; paid: number; exhausted: number; gamesStarted: number };
}
interface AccountRow { email: string; gamesStarted: number; freeLeft: number; paid: boolean; createdAt: number; paidUntil: number | null }

const TOKEN_KEY = 'alsundooq:admin';
const fmtDate = (t: number) => new Date(t).toLocaleDateString('ar-SA-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });

async function api<T>(path: string, init: RequestInit = {}): Promise<T & { ok: boolean; error?: string }> {
  let token = '';
  try { token = sessionStorage.getItem(TOKEN_KEY) ?? ''; } catch { /* ignore */ }
  try {
    const res = await fetch(`/api/admin${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
    const body = await res.json().catch(() => ({ ok: false, error: 'استجابة غير متوقعة من الخادم' }));
    if (res.status === 401 && path !== '/login') {
      try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    }
    return body;
  } catch {
    return { ok: false, error: 'تعذّر الاتصال بالخادم' } as T & { ok: boolean; error?: string };
  }
}

export function AdminPanel() {
  const [authed, setAuthed] = useState(() => {
    try { return !!sessionStorage.getItem(TOKEN_KEY); } catch { return false; }
  });
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'overview' | 'money' | 'accounts'>('overview');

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
      <nav className="tabs" role="tablist">
        {([['overview', 'نظرة عامة'], ['money', 'الربح والاشتراك'], ['accounts', 'الحسابات']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!data ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          {tab === 'overview' && <OverviewTab d={data} />}
          {tab === 'money' && <MoneyTab settings={data.settings} onSaved={load} />}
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

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="stat-tile">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

function OverviewTab({ d }: { d: Overview }) {
  const conv = d.accounts.accounts ? Math.round((d.accounts.paid / d.accounts.accounts) * 100) : 0;
  return (
    <section className="admin-section">
      <h2>الآن</h2>
      <div className="stat-grid">
        <Stat label="رومات مفتوحة" value={d.live.rooms} />
        <Stat label="جولات جارية" value={d.live.roomsPlaying} />
        <Stat label="لاعبون متصلون" value={d.live.playersOnline} />
        <Stat label="شاشات عرض" value={d.live.screens} />
      </div>
      <h2>منذ تشغيل الخادم <small className="muted">({fmtDate(d.live.startedAt)})</small></h2>
      <div className="stat-grid">
        <Stat label="رومات أُنشئت" value={d.live.roomsCreated} />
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
    </section>
  );
}

function Toggle({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="setting toggle">
      <span className="setting-text"><strong>{label}</strong><small>{help}</small></span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
function Field({ label, help, children }: { label: string; help: string; children: React.ReactNode }) {
  return (
    <label className="setting">
      <span className="setting-text"><strong>{label}</strong><small>{help}</small></span>
      {children}
    </label>
  );
}

function MoneyTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = JSON.stringify(form) !== JSON.stringify(settings);
  const warnings = [
    form.requireAccount && !form.paymentUrl && 'لا يوجد رابط دفع: اللاعب يرى «الاشتراك سيتوفر قريباً» بعد انتهاء المجاني.',
    form.requireAccount && 'تأكد أن مزوّد البريد مربوط على الخادم (MAILER)، وإلا لن تصل رموز الدخول للاعبين.',
    !form.requireAccount && (form.hardItemsPaidOnly || form.presenterPaidOnly || form.freeMaxPlayers < 8) &&
      'قيود المشتركين لا تعمل إلا عند تفعيل «إنشاء الروم يحتاج حساباً».',
  ].filter(Boolean) as string[];

  const save = async () => {
    setBusy(true);
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(form) });
    setBusy(false);
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setForm(res.settings);
    setMsg('✅ تم الحفظ، والتغيير يعمل فوراً');
    onSaved();
  };

  return (
    <section className="admin-section">
      <h2>الحساب والألعاب المجانية</h2>
      <Toggle label="إنشاء الروم يحتاج حساباً بالبريد" help="عند الإيقاف: اللعبة مجانية وبلا حدود للجميع. المدعوون لا يحتاجون حساباً أبداً." checked={form.requireAccount} onChange={(v) => set('requireAccount', v)} />
      <Field label="عدد الألعاب المجانية قبل الاشتراك" help="كل جولة يبدأها صاحب الروم تُحسب. 0 = الاشتراك مطلوب من البداية.">
        <input type="number" inputMode="numeric" min={0} max={1000} value={form.freeGames} onChange={(e) => set('freeGames', Number(e.target.value))} />
      </Field>

      <h2>الاشتراك والدفع</h2>
      <Field label="نص السعر" help="يظهر في شاشة الاشتراك، مثل: ١٩ ريال شهرياً">
        <input value={form.priceLabel} maxLength={60} onChange={(e) => set('priceLabel', e.target.value)} placeholder="١٩ ريال شهرياً" />
      </Field>
      <Field label="رابط صفحة الدفع" help="رابط من بوابة الدفع (مثل Moyasar أو Tap أو Stripe) يبدأ بـ https://">
        <input dir="ltr" type="url" value={form.paymentUrl} onChange={(e) => set('paymentUrl', e.target.value)} placeholder="https://" />
      </Field>
      <Field label="مدة الاشتراك (أيام)" help="المدة الافتراضية عند منح اشتراك من تبويب الحسابات">
        <input type="number" inputMode="numeric" min={1} max={3650} value={form.subscriptionDays} onChange={(e) => set('subscriptionDays', Number(e.target.value))} />
      </Field>

      <h2>مزايا للمشتركين فقط</h2>
      <Field label="أقصى عدد لاعبين في الروم المجاني" help="المشترك يحصل دائماً على ٨ لاعبين">
        <select value={form.freeMaxPlayers} onChange={(e) => set('freeMaxPlayers', Number(e.target.value))}>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n === 8 ? '8 (بدون حد)' : n}</option>)}
        </select>
      </Field>
      <Toggle label="الأشياء الصعبة 🔥 للمشتركين" help="٣٠ شيئاً صعباً مثل بذور البطيخ والخلخال" checked={form.hardItemsPaidOnly} onChange={(v) => set('hardItemsPaidOnly', v)} />
      <Toggle label="شاشة العرض 📺 للمشتركين" help="عرض اللعبة على التلفزيون أو اللابتوب" checked={form.presenterPaidOnly} onChange={(v) => set('presenterPaidOnly', v)} />

      <h2>التواصل والتشغيل</h2>
      <Field label="إعلان في الصفحة الرئيسية" help="عرض أو خبر يراه كل اللاعبين. اتركه فارغاً لإخفائه.">
        <textarea rows={2} maxLength={200} value={form.announcement} onChange={(e) => set('announcement', e.target.value)} placeholder="مثلاً: خصم ٥٠٪ على الاشتراك بمناسبة العيد 🎉" />
      </Field>
      <Toggle label="وضع الصيانة" help="يمنع إنشاء رومات جديدة، والجولات الجارية تكمل عادي" checked={form.maintenance} onChange={(v) => set('maintenance', v)} />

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
    setMsg(res.ok ? `✅ ${path === 'grant' ? `تم منح ${target} اشتراكاً لمدة ${days} يوماً` : `تم إلغاء اشتراك ${target}`}` : `❌ ${res.error}`);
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
                      : <button className="btn small" onClick={() => act('grant', r.email)}>منح {days} يوم</button>}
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
