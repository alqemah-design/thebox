// "Show on TV" for the room's host: link a TV showing a pairing number (albox.fun/tv), cast with
// Chromecast where the browser supports it, or open the TV view on this device (a laptop on HDMI).
// The TV view never shows hidden items, unlike mirroring the phone's screen.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PublicState } from '../../src/shared/types';
import { call } from './socket';
import { SITE_ORIGIN, siteHost } from './platform';

type Notify = (msg: string) => void;
const PENDING_KEY = 'alsundooq:pending-tv';

/** Browsers with a "second screen" API (Chrome with Chromecast): cast the TV view directly. */
function presentationRequest(url: string): { start: () => Promise<unknown> } | null {
  const PR = (window as unknown as { PresentationRequest?: new (urls: string[]) => { start: () => Promise<unknown> } }).PresentationRequest;
  if (!PR || !window.isSecureContext) return null;
  try {
    return new PR([url]);
  } catch {
    return null;
  }
}

export function tvViewUrl(code: string) {
  return `${SITE_ORIGIN}/tv?room=${code}`;
}

/** Link the waiting TV with this number to the host's room. */
export async function linkTv(pair: string, notify: Notify): Promise<boolean> {
  const res = await call('screen:link', { pair });
  if (!res.ok) {
    notify(res.error);
    return false;
  }
  notify('📺 تم! الروم معروض الآن على التلفزيون');
  return true;
}

/**
 * Opened from a TV's QR code (/?tv=1234): remember the number and send the room to that TV as soon
 * as this player is the host of a room (now, after a reconnect, or after creating a room).
 */
export function usePendingTv(s: PublicState | null, notify: Notify) {
  const [pending, setPending] = useState(() => {
    const fromUrl = new URLSearchParams(location.search).get('tv')?.replace(/\D/g, '').slice(0, 4) ?? '';
    if (fromUrl.length === 4) {
      try { sessionStorage.setItem(PENDING_KEY, fromUrl); } catch { /* ignore */ }
      const params = new URLSearchParams(location.search);
      params.delete('tv');
      history.replaceState(null, '', params.toString() ? `/?${params}` : '/');
      return fromUrl;
    }
    try { return sessionStorage.getItem(PENDING_KEY) ?? ''; } catch { return ''; }
  });
  const clear = () => {
    setPending('');
    try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
  };
  useEffect(() => {
    if (!pending || !s) return;
    if (s.hostId !== s.you) {
      notify('منشئ الروم فقط يستطيع عرض الروم على التلفزيون');
      clear();
      return;
    }
    linkTv(pending, notify).finally(clear);
  }, [pending, s?.code, s?.hostId, s?.you]);
  return pending;
}

/** The host's button (wide in the lobby, round elsewhere) and its sheet. */
export function TvCastButton({ s, notify, compact = false }: { s: PublicState; notify: Notify; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  if (s.hostId !== s.you) return null;
  const screens = s.perks?.screens ?? 0;
  return (
    <>
      {compact ? (
        <button className="tv-float-btn" onClick={() => setOpen(true)} aria-label="اعرض على التلفزيون" title="اعرض على التلفزيون">
          📺{screens > 0 && <span className="tv-float-dot" aria-hidden />}
        </button>
      ) : (
        <button className="btn tv-btn tv-cast-btn" onClick={() => setOpen(true)} data-testid="tv-cast">
          📺 {screens > 0 ? `معروض على ${screens === 1 ? 'شاشة' : `${screens} شاشات`} ✅ · أضف شاشة` : 'اعرض على التلفزيون'}
        </button>
      )}
      {open && <TvCastSheet s={s} notify={notify} onClose={() => setOpen(false)} />}
    </>
  );
}

function TvCastSheet({ s, notify, onClose }: { s: PublicState; notify: Notify; onClose: () => void }) {
  const [pair, setPair] = useState('');
  const [busy, setBusy] = useState(false);
  const url = tvViewUrl(s.code);
  const cast = presentationRequest(url);
  const locked = !!s.perks?.presenterLocked;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('sheet-open');
    return () => root.classList.remove('sheet-open');
  }, []);

  const link = async () => {
    setBusy(true);
    const ok = await linkTv(pair, notify);
    setBusy(false);
    if (ok) onClose();
  };
  const startCast = async () => {
    try {
      await cast!.start();
      onClose();
    } catch {
      notify('لم يتم الإرسال. تأكد أن الجوال والتلفزيون على نفس شبكة الواي فاي');
    }
  };

  return createPortal(
    <div className="sheet" role="dialog" aria-modal="true" aria-label="اعرض على التلفزيون" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-card tv-sheet">
        <h3>📺 اعرض اللعبة على التلفزيون</h3>
        {locked ? (
          <p className="hint">شاشة العرض على التلفزيون متاحة للمشتركين 🔒</p>
        ) : (
          <>
            <section className="tv-way">
              <strong>١. بالرقم الظاهر على التلفزيون</strong>
              <small>
                افتح على متصفح التلفزيون: <b dir="ltr">{siteHost()}/tv</b>، سيظهر رقم من ٤ أرقام. اكتبه هنا:
              </small>
              <form className="pair-form" onSubmit={(e) => { e.preventDefault(); if (pair.length === 4) link(); }}>
                <input
                  value={pair}
                  onChange={(e) => setPair(e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').slice(0, 4))}
                  inputMode="numeric"
                  autoComplete="off"
                  dir="ltr"
                  className="code-input"
                  placeholder="1234"
                  aria-label="رقم الشاشة"
                  autoFocus
                />
                <button className="btn primary" disabled={pair.length !== 4 || busy}>اعرض</button>
              </form>
              <small className="muted">أو امسح رمز QR الظاهر على التلفزيون بكاميرا جوالك.</small>
            </section>

            {cast && (
              <section className="tv-way">
                <strong>٢. عبر Chromecast</strong>
                <small>إذا كان التلفزيون فيه Chromecast وعلى نفس شبكة الواي فاي.</small>
                <button className="btn" onClick={startCast}>إرسال إلى التلفزيون</button>
              </section>
            )}

            <section className="tv-way">
              <strong>{cast ? '٣' : '٢'}. هذا الجهاز موصول بالتلفزيون؟</strong>
              <small>مثل لابتوب موصول بالتلفزيون بكيبل HDMI: افتح شاشة العرض هنا والعب من جوالك.</small>
              <a className="btn" href={url} target="_blank" rel="noreferrer" onClick={onClose}>افتح شاشة العرض هنا</a>
            </section>

            <p className="hint tv-warn">⚠️ لا تستخدم «انعكاس الشاشة» (AirPlay أو Screen Mirroring) من جوالك: سيرى الجميع الشيء المخبّأ في صندوقك. شاشة العرض تُظهر اللعبة بدون أي سر.</p>
          </>
        )}
        <div className="sheet-actions">
          <button className="btn ghost" onClick={onClose}>إغلاق</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
