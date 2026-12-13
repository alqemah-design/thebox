// Admin panel: the updates center. Like a CMS "Updates" page: what version runs now, whether newer
// code is waiting (and what changed), update now or tonight, live progress, history and roll-back,
// refreshing players' devices, and how updates are triggered (Deploy Hook or GitHub release branch).
import { useEffect, useRef, useState } from 'react';
import { api, Field, fmtDate, Toggle, type Settings } from './Admin';
import { countLabel } from '../../src/shared/countLabel';

interface Change { sha: string; title: string; date: string; url: string }
interface Check {
  latest: { sha: string; date: string; title: string } | null;
  behind: number;
  changes: Change[];
  compareUrl: string;
  checkedAt: number;
  error?: string;
}
interface Row {
  id: number;
  kind: 'update' | 'rollback' | 'redeploy';
  status: 'scheduled' | 'building' | 'done' | 'failed' | 'timeout' | 'cancelled';
  method: string;
  from_version: string;
  from_commit: string;
  target_commit: string;
  to_version: string;
  title: string;
  force_devices: number;
  note: string;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}
interface Info {
  current: { version: string; commit: string; builtAt: string };
  check: Check;
  history: Row[];
  active: Row | null;
  roomsPlaying: number;
  settings: Settings;
}

const KIND: Record<Row['kind'], string> = { update: 'تحديث', rollback: 'رجوع', redeploy: 'إعادة بناء' };
const STATUS: Record<Row['status'], string> = {
  scheduled: '🌙 مجدول',
  building: '⏳ جارٍ',
  done: '✅ تم',
  failed: '❌ فشل',
  timeout: '⚠️ لم يكتمل',
  cancelled: 'أُلغي',
};
const short = (sha: string) => (sha ? sha.slice(0, 7) : '—');
const fmtTime = (t: number) => new Date(t).toLocaleString('ar-SA-u-nu-latn', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function UpdatesTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [forceDevices, setForceDevices] = useState(settings.autoForceDevices ?? true);
  const [now, setNow] = useState(Date.now());
  const wasBuilding = useRef(false);

  const load = async () => {
    const res = await api<Info>('/updates');
    if (!res.ok) return setError(res.error ?? 'تعذّر التحميل');
    setError('');
    setInfo(res);
  };
  useEffect(() => { load(); }, []);

  // While an update builds, follow it every few seconds and show a running clock.
  const building = info?.active?.status === 'building';
  useEffect(() => {
    if (!building) return;
    const poll = setInterval(load, 8000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [building]);
  useEffect(() => {
    if (wasBuilding.current && !building && info?.history[0]?.status === 'done') {
      setMsg(`🎉 تم التحديث إلى ${info.history[0].to_version}`);
      onSaved();
    }
    wasBuilding.current = building;
  }, [building]);

  const start = async (kind: Row['kind'], when: 'now' | 'tonight', target?: string) => {
    const warn = info && info.roomsPlaying > 0 && when === 'now'
      ? `\n\nتُلعب الآن ${countLabel(info.roomsPlaying, 'جولة')}: لن تضيع، لكن اللاعبين ينقطعون ثوانٍ ثم يعودون تلقائياً.` : '';
    const what = kind === 'rollback' ? 'الرجوع لهذه النسخة' : kind === 'redeploy' ? 'إعادة بناء النسخة الحالية' : when === 'tonight' ? 'جدولة التحديث الليلة الساعة 3 فجراً' : 'التحديث الآن';
    if (!confirm(`${what}؟${warn}`)) return;
    setBusy(true);
    setMsg('');
    const res = await api<{ message: string }>('/updates/start', { method: 'POST', body: JSON.stringify({ kind, when, forceDevices, target }) });
    setBusy(false);
    setMsg(res.ok ? `✅ ${res.message}` : `❌ ${res.error}`);
    load();
  };
  const recheck = async () => {
    setBusy(true);
    const res = await api<{ check: Check }>('/updates/check', { method: 'POST' });
    setBusy(false);
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setInfo((i) => (i ? { ...i, check: res.check } : i));
  };
  const cancel = async () => {
    await api('/updates/scheduled', { method: 'DELETE' });
    setMsg('أُلغي التحديث المجدول');
    load();
  };

  if (error) return <p className="error-text" role="alert">{error}</p>;
  if (!info) return <p className="muted">جارٍ التحميل…</p>;

  const s = info.settings;
  const ready = s.updateMethod === 'github' ? s.hasGithubToken : s.hasDeployHook;
  const { check, active } = info;
  const canRollback = s.updateMethod === 'github' && s.hasGithubToken;

  return (
    <section className="admin-section updates">
      {/* ---- Now ---- */}
      <div className="update-hero">
        <div>
          <span className="muted">النسخة العاملة الآن</span>
          <strong dir="ltr" className="update-version" data-testid="current-version">{info.current.version}</strong>
          {info.current.builtAt && <small className="muted">بُنيت {fmtTime(Date.parse(info.current.builtAt))}</small>}
        </div>
        <UpdateBadge check={check} />
      </div>

      {/* ---- Running or scheduled ---- */}
      {active?.status === 'building' && <Progress row={active} now={now} />}
      {active?.status === 'scheduled' && (
        <div className="update-card scheduled" data-testid="update-scheduled">
          <strong>🌙 تحديث مجدول الليلة الساعة 3 فجراً (بتوقيت السعودية)</strong>
          <small>يأخذ أحدث نسخة وقت التنفيذ. تستطيع الإغلاق، سيعمل وحده.</small>
          <button className="btn ghost small" onClick={cancel}>إلغاء الجدولة</button>
        </div>
      )}
      {msg && <p role="status" className="update-msg">{msg}</p>}

      {/* ---- What is waiting ---- */}
      {!active && (
        <div className="update-card">
          {check.error ? (
            <p className="warn-text">⚠️ {check.error}</p>
          ) : check.behind > 0 ? (
            <>
              <h2>🆕 تحديث متاح: {check.behind} {check.behind === 1 ? 'تغيير' : 'تغييرات'}</h2>
              {check.changes.length > 0 && (
                <ul className="change-list" data-testid="changes">
                  {check.changes.map((c) => (
                    <li key={c.sha}>
                      <span>{c.title}</span>
                      {c.date && <small className="muted">{fmtDate(Date.parse(c.date))}</small>}
                    </li>
                  ))}
                </ul>
              )}
              <a className="link" href={check.compareUrl} target="_blank" rel="noreferrer">التفاصيل على GitHub ↗</a>
            </>
          ) : check.behind === 0 ? (
            <h2 data-testid="up-to-date">✅ أنت على آخر نسخة</h2>
          ) : (
            <p className="muted">
              {check.latest ? <>آخر نسخة على GitHub: <span dir="ltr">{short(check.latest.sha)}</span> — {check.latest.title}</> : 'لم يُعرف بعد إن كان هناك تحديث.'}
            </p>
          )}

          {ready ? (
            <>
              {check.behind !== 0 && info.roomsPlaying > 0 && <p className="hint">🎮 تُلعب الآن {countLabel(info.roomsPlaying, 'جولة')}: التحديث لا يضيّعها، واللاعبون يعودون تلقائياً بعد ثوانٍ. أو اختر «الليلة».</p>}
              {check.behind !== 0 && (
                <Toggle label="حدّث أجهزة اللاعبين تلقائياً" help="بعد اكتمال التحديث، كل جهاز يحمّل النسخة الجديدة بين الجولات" checked={forceDevices} onChange={setForceDevices} />
              )}
              <div className="row-start">
                {check.behind !== 0 && (
                  <>
                    <button className="btn primary" disabled={busy} onClick={() => start('update', 'now')} data-testid="update-now">🚀 حدّث الآن</button>
                    <button className="btn" disabled={busy} onClick={() => start('update', 'tonight')}>🌙 حدّث الليلة 3 فجراً</button>
                  </>
                )}
                {s.hasDeployHook && <button className="btn ghost" disabled={busy} onClick={() => start('redeploy', 'now')}>🔁 إعادة بناء النسخة الحالية</button>}
                <button className="link" disabled={busy} onClick={recheck}>فحص الآن</button>
              </div>
              <small className="muted">آخر فحص {fmtTime(check.checkedAt)}</small>
            </>
          ) : (
            <p className="hint warn-text">لتفعيل التحديث بضغطة، اضبط «طريقة التحديث» في الأسفل (مرة واحدة فقط).</p>
          )}
        </div>
      )}

      {/* ---- History ---- */}
      {info.history.length > 0 && (
        <>
          <h2>سجل التحديثات</h2>
          <ul className="history-list" data-testid="update-history">
            {info.history.map((r) => (
              <li key={r.id}>
                <div className="history-top">
                  <strong>{KIND[r.kind]}</strong>
                  <span className={`history-status s-${r.status}`}>{STATUS[r.status]}</span>
                </div>
                {r.title && <span className="history-title">{r.title}</span>}
                <small className="muted">
                  {fmtTime(r.created_at)} · <span dir="ltr" className="mono">{short(r.from_commit)} → {r.to_version ? r.to_version.split('-')[0] : short(r.target_commit)}</span>
                </small>
                {r.note && <small className="warn-text">{r.note}</small>}
                {canRollback && r.status === 'done' && /^[0-9a-f]{7,40}$/.test(r.from_commit) && !active && (
                  <button className="btn ghost small" disabled={busy} onClick={() => start('rollback', 'now', r.from_commit)}>↩️ رجوع لما قبله</button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <DevicesSection version={info.current.version} forcedVersion={s.forceUpdateVersion} onDone={load} />
      <MethodSection settings={s} onSaved={() => { onSaved(); load(); }} />
    </section>
  );
}

function UpdateBadge({ check }: { check: Check }) {
  if (check.error) return <span className="upd-badge bad">تعذّر الفحص</span>;
  if (check.behind > 0) return <span className="upd-badge new">🆕 تحديث متاح</span>;
  if (check.behind === 0) return <span className="upd-badge ok">✅ محدّثة</span>;
  return null;
}

function Progress({ row, now }: { row: Row; now: number }) {
  const elapsed = now - (row.started_at ?? row.created_at);
  const steps = [
    { label: row.method === 'github' ? 'نقل فرع النشر على GitHub' : 'طلب البناء من Cloudflare', done: true },
    { label: 'بناء النسخة ونشرها (دقيقتان إلى خمس عادة)', done: false, active: true },
    { label: 'تفعيل النسخة الجديدة', done: false },
    ...(row.force_devices ? [{ label: 'تحديث أجهزة اللاعبين بين الجولات', done: false }] : []),
  ];
  return (
    <div className="update-card building" data-testid="update-progress" aria-live="polite">
      <strong>⏳ {KIND[row.kind]} جارٍ… <span dir="ltr">{mmss(elapsed)}</span></strong>
      <ol className="update-steps">
        {steps.map((st) => (
          <li key={st.label} className={st.done ? 'done' : st.active ? 'on' : ''}>{st.done ? '✅' : st.active ? '⏳' : '⚪'} {st.label}</li>
        ))}
      </ol>
      <div className="progress-bar"><span style={{ width: `${Math.min(95, (elapsed / (5 * 60_000)) * 100)}%` }} /></div>
      <small className="muted">تستطيع إغلاق الصفحة؛ التحديث يكمل وحده، وتظهر النتيجة في السجل.</small>
    </div>
  );
}

function DevicesSection({ version, forcedVersion, onDone }: { version: string; forcedVersion: string; onDone: () => void }) {
  const [msg, setMsg] = useState('');
  const forced = !!forcedVersion && forcedVersion === version;
  const force = async (on: boolean) => {
    const res = await api('/system/force-update', { method: on ? 'POST' : 'DELETE' });
    setMsg(res.ok ? (on ? '✅ كل الأجهزة ستحمّل هذه النسخة (بعد انتهاء جولتها الحالية)' : 'أُلغي الإجبار') : `❌ ${res.error}`);
    onDone();
  };
  return (
    <>
      <h2>أجهزة اللاعبين</h2>
      <p className="hint">
        من ثبّت اللعبة على جواله يبقى على النسخة التي حمّلها، ويظهر له شريط «نسخة جديدة متاحة». الإجبار يجعل كل الأجهزة تحمّل النسخة
        العاملة تلقائياً بعد انتهاء جولتها. (تعديلات المحتوى والمؤقتات تصل فوراً بدون تحديث.)
      </p>
      <div className="row-start">
        {forced
          ? <><span className="tag">✅ الإجبار مفعّل لهذه النسخة</span><button className="btn ghost" onClick={() => force(false)}>إلغاء الإجبار</button></>
          : <button className="btn" onClick={() => force(true)}>📲 إجبار كل الأجهزة على التحديث</button>}
      </div>
      {msg && <p role="status">{msg}</p>}
    </>
  );
}

function MethodSection({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [f, setF] = useState({
    updateMethod: settings.updateMethod,
    deployHookUrl: settings.deployHookUrl ?? '',
    updateRepo: settings.updateRepo,
    updateBranch: settings.updateBranch,
    releaseBranch: settings.releaseBranch,
    githubToken: '',
    autoForceDevices: settings.autoForceDevices,
  });
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(!(settings.updateMethod === 'github' ? settings.hasGithubToken : settings.hasDeployHook));
  const save = async () => {
    const res = await api('/settings', { method: 'PUT', body: JSON.stringify(f) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setF((x) => ({ ...x, githubToken: '' }));
    setMsg('✅ حُفظت طريقة التحديث');
    onSaved();
  };
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const initRelease = async () => {
    const res = await api<{ branch: string; sha: string; existed: boolean }>('/updates/init-release', { method: 'POST' });
    setMsg(res.ok
      ? res.existed ? `✅ الفرع ${res.branch} موجود مسبقاً` : `✅ أُنشئ الفرع ${res.branch}. الآن اجعله Production branch في Cloudflare`
      : `❌ ${res.error}`);
  };

  return (
    <details className="update-method" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary><h2>⚙️ طريقة التحديث</h2></summary>
      <div className="method-choices">
        <button type="button" className={`choice ${f.updateMethod === 'hook' ? 'on' : ''}`} aria-pressed={f.updateMethod === 'hook'} onClick={() => set('updateMethod', 'hook')}>
          <strong>🪝 بسيطة: Deploy Hook</strong>
          <small>كل دمج في GitHub يُنشر تلقائياً كالمعتاد، وزر اللوحة يعيد بناء آخر نسخة متى أردت. الرجوع للخلف من لوحة Cloudflare.</small>
        </button>
        <button type="button" className={`choice ${f.updateMethod === 'github' ? 'on' : ''}`} aria-pressed={f.updateMethod === 'github'} onClick={() => set('updateMethod', 'github')}>
          <strong>🎛️ تحكم كامل: فرع النشر على GitHub</strong>
          <small>لا يصل أي تحديث للاعبين إلا بضغطك «حدّث»، وتستطيع الرجوع لأي نسخة سابقة من هنا.</small>
        </button>
      </div>

      {f.updateMethod === 'hook' ? (
        <ol className="method-steps">
          <li>في Cloudflare: <b>Workers &amp; Pages ← thebox ← Settings ← Builds ← Deploy Hooks</b>.</li>
          <li>اكتب اسماً (مثل «لوحة التحكم»)، واختر الفرع <code dir="ltr">{f.updateBranch}</code>، ثم <b>Create</b>.</li>
          <li>انسخ الرابط والصقه هنا. يُحفظ على الخادم فقط ويظهر مختصراً.</li>
        </ol>
      ) : (
        <ol className="method-steps">
          <li>
            في GitHub أنشئ رمزاً: <b>Settings ← Developer settings ← Fine-grained tokens ← Generate new token</b>، واختر المستودع{' '}
            <code dir="ltr">{f.updateRepo}</code> فقط، وصلاحية <b>Contents: Read and write</b>.
          </li>
          <li>الصق الرمز هنا واحفظ، ثم اضغط «إنشاء فرع النشر» (يُنشأ على النسخة العاملة الآن، فلا يتغير شيء للاعبين).</li>
          <li>
            في Cloudflare: <b>thebox ← Settings ← Builds ← Branch control</b> واجعل <b>Production branch</b> ={' '}
            <code dir="ltr">{f.releaseBranch}</code>.
          </li>
          <li>من الآن: التطويرات تصل لـ <code dir="ltr">{f.updateBranch}</code> وتظهر هنا كتحديث متاح، ولا تُنشر إلا بضغطك.</li>
        </ol>
      )}

      {f.updateMethod === 'hook' ? (
        <Field label="رابط Deploy Hook" help="يبدأ بـ https://api.cloudflare.com/…/deploy_hooks/">
          <input dir="ltr" type="url" value={f.deployHookUrl} onChange={(e) => set('deployHookUrl', e.target.value)} placeholder="https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/…" aria-label="رابط Deploy Hook" />
        </Field>
      ) : (
        <>
          <Field label="رمز GitHub" help={settings.hasGithubToken ? `محفوظ (${settings.githubToken}). اتركه فارغاً للإبقاء عليه.` : 'Fine-grained token بصلاحية Contents: Read and write'}>
            <input dir="ltr" type="password" autoComplete="off" value={f.githubToken} onChange={(e) => set('githubToken', e.target.value)} placeholder="github_pat_…" aria-label="رمز GitHub" />
          </Field>
          <Field label="رابط Deploy Hook (اختياري)" help="لإعادة بناء النسخة الحالية دون تغيير">
            <input dir="ltr" type="url" value={f.deployHookUrl} onChange={(e) => set('deployHookUrl', e.target.value)} placeholder="https://…" aria-label="رابط Deploy Hook" />
          </Field>
        </>
      )}
      <details className="advanced">
        <summary>إعدادات متقدمة</summary>
        <Field label="المستودع" help="owner/name على GitHub">
          <input dir="ltr" value={f.updateRepo} onChange={(e) => set('updateRepo', e.target.value)} aria-label="المستودع" />
        </Field>
        <Field label="فرع التطوير" help="الفرع الذي تصل إليه النسخ الجديدة">
          <input dir="ltr" value={f.updateBranch} onChange={(e) => set('updateBranch', e.target.value)} aria-label="فرع التطوير" />
        </Field>
        {f.updateMethod === 'github' && (
          <Field label="فرع النشر" help="الفرع الذي يبنيه Cloudflare (Production branch)">
            <input dir="ltr" value={f.releaseBranch} onChange={(e) => set('releaseBranch', e.target.value)} aria-label="فرع النشر" />
          </Field>
        )}
        <Toggle label="تحديث أجهزة اللاعبين افتراضياً" help="القيمة المختارة مسبقاً عند كل تحديث" checked={f.autoForceDevices} onChange={(v) => set('autoForceDevices', v)} />
      </details>
      <div className="save-bar plain">
        <button className="btn primary" onClick={save}>حفظ طريقة التحديث</button>
        {settings.updateMethod === 'github' && settings.hasGithubToken && f.updateMethod === 'github' && (
          <button className="btn" onClick={initRelease}>🌿 إنشاء فرع النشر</button>
        )}
        {msg && <span role="status">{msg}</span>}
      </div>
    </details>
  );
}
