// Results screen: share the round's picture (stories, WhatsApp), and for guests a way to open a room
// of their own. The picture is drawn as soon as the results show, so the share button opens the
// phone's share sheet at once (browsers only allow it right after a tap).
import { useEffect, useRef, useState } from 'react';
import type { PublicState } from '../../src/shared/types';
import { ITEMS_BY_ID } from '../../src/shared/content';
import { renderShareCard, shareCardData, SHARE_URL } from './shareCard';
import { thingOf } from './things';
import { track } from './track';
import { isNative } from './platform';

type Notify = (msg: string) => void;

const SHARE_TEXT = `لعبنا «الصندوق» 📦 تقدرون تهزمونا؟ العبوها من الجوال بدون تحميل: ${SHARE_URL}`;

export function ShareResult({ s, notify }: { s: PublicState; notify: Notify }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preview, setPreview] = useState('');
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const busy = useRef(false);
  const round = `${s.series.gamesPlayed}`;

  useEffect(() => {
    let url = '';
    let gone = false;
    setBlob(null);
    setSaved(false);
    const mystery = s.mysteryItemId ? ITEMS_BY_ID.get(s.mysteryItemId) ?? null : null;
    renderShareCard(shareCardData(s, thingOf, mystery ? { icon: mystery.icon, name: mystery.name } : null))
      .then((b) => {
        if (gone) return;
        url = URL.createObjectURL(b);
        setBlob(b);
        setPreview(url);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [round]);

  const share = async () => {
    if (!blob || busy.current) return;
    busy.current = true;
    track('share_opened');
    const file = new File([blob], 'albox-result.png', { type: 'image/png' });
    try {
      if (isNative) {
        // The app: the phone's own share sheet (it has «Save image» too).
        const { shareImage } = await import('./native');
        const r = await shareImage(blob, file.name, SHARE_TEXT);
        if (r === 'done') track('share_done');
        else if (r === 'failed') notify('تعذّرت مشاركة الصورة، حاول مرة أخرى');
      } else if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: SHARE_TEXT });
          track('share_done');
        } catch (err) {
          // Closing the share sheet is not an error; anything else: save the picture instead.
          if ((err as Error)?.name !== 'AbortError') save(file);
        }
      } else save(file);
    } finally {
      busy.current = false;
    }
  };

  const save = (file: File) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    track('share_done');
    setSaved(true);
    notify('تم حفظ الصورة، نزّلها في الستوري 📸');
  };

  if (failed) return null;
  return (
    <section className="share-result" data-testid="share-result">
      {preview ? <img className="share-preview" src={preview} alt="صورة نتيجة الجولة للمشاركة" width={90} height={160} /> : <div className="share-preview loading" aria-hidden="true" />}
      <div className="share-actions">
        <button className="btn share-btn" onClick={share} disabled={!blob}>{blob ? 'شارك النتيجة 📤' : 'نجهّز الصورة…'}</button>
        <small className="muted">{saved ? 'تم حفظ الصورة، نزّلها في الستوري' : 'صورة للستوري والواتساب، بدون كود الروم'}</small>
      </div>
    </section>
  );
}

/** Guests only: open a room of their own (counts the click; the new room is counted when made). */
export function GuestCta({ onLeave }: { onLeave: () => Promise<void> | void }) {
  useEffect(() => track('guest_seen'), []);
  const go = async () => {
    track('guest_cta');
    await onLeave();
    location.assign('/?ref=guest');
  };
  return <button className="btn primary" onClick={go} data-testid="guest-cta">افتح غرفتك الخاصة 🎁</button>;
}
