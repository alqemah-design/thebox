// Admin panel: statistics (visitors, rooms played, players per room, time played).
import { useEffect, useState } from 'react';
import { CARDS_BY_ID } from '../../src/shared/cards';
import type { CardId } from '../../src/shared/types';
import { api, Stat } from './Admin';
import { countLabel } from '../../src/shared/countLabel';

interface Totals {
  visitors: number; newVisitors: number; roomsCreated: number; roomsPlayed: number; games: number; gamesFinished: number;
  players: number; playMs: number; questions: number; tvRooms: number; biggestRoom: number; avgPlayers: number; avgPlayMs: number; avgGames: number;
}
interface DayRow {
  day: string; visitors: number; newVisitors: number; roomsCreated: number; roomsPlayed: number; games: number; gamesFinished: number;
  players: number; playMs: number; questions: number; tvRooms: number;
}
interface RoomRow {
  code: string; createdAt: number; lastAt: number; endedAt: number | null; players: number; maxPlayers: number; games: number;
  gamesFinished: number; playMs: number; questions: number; screens: number;
}
interface Report { days: number; totals: Totals; daily: DayRow[]; rooms: RoomRow[]; cards: { card: string; uses: number }[]; events?: Record<string, number> }

const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : '—');

const PERIODS: [number, string][] = [[1, 'اليوم'], [7, '7 أيام'], [30, '30 يوماً'], [0, 'الكل']];
const OPEN_MS = 3 * 60 * 60 * 1000;

/** "45 ث", "12 د", "1 س 20 د". */
export function fmtDuration(ms: number): string {
  if (ms <= 0) return '—';
  const min = Math.round(ms / 60_000);
  if (min < 1) return `${Math.max(1, Math.round(ms / 1000))} ث`;
  if (min < 60) return `${min} د`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} س ${min % 60} د` : `${h} س`;
}

const fmtDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('ar-SA-u-nu-latn', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtTime = (t: number) =>
  new Date(t).toLocaleString('ar-SA-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function StatsTab() {
  const [days, setDays] = useState(7);
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const load = async (d = days) => {
    const res = await api<Report>(`/stats?days=${d}`);
    if (!res.ok) return setError(res.error ?? 'تعذّر التحميل');
    setError('');
    setR(res);
  };
  useEffect(() => {
    load(days);
    const t = setInterval(() => load(days), 30_000);
    return () => clearInterval(t);
  }, [days]);

  const t = r?.totals;
  return (
    <section className="admin-section">
      <nav className="tabs sub-tabs" role="tablist" aria-label="الفترة">
        {PERIODS.map(([d, label]) => (
          <button key={d} role="tab" aria-selected={days === d} className={days === d ? 'on' : ''} onClick={() => { setR(null); setDays(d); }}>{label}</button>
        ))}
      </nav>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!t ? <p className="muted">جارٍ التحميل…</p> : (
        <>
          <h2>الزوار</h2>
          <div className="stat-grid">
            <Stat label="زوار" value={t.visitors} hint="كل جهاز يُحسب مرة في اليوم" />
            <Stat label="زوار جدد" value={t.newVisitors} hint="أول زيارة لهم" />
          </div>

          <h2>الغرف</h2>
          <div className="stat-grid">
            <Stat label="غرف لُعبت" value={t.roomsPlayed} hint={`من ${countLabel(t.roomsCreated, 'غرفة', { oblique: true })} أُنشئت`} />
            <Stat label="جولات لُعبت" value={t.games} hint={`اكتمل منها ${t.gamesFinished}`} />
            <Stat label="متوسط الجولات في الغرفة" value={t.avgGames || '—'} />
            <Stat label="أسئلة طُرحت" value={t.questions} />
            <Stat label="غرف على التلفزيون" value={t.tvRooms} />
          </div>

          <h2>اللاعبون ومدة اللعب</h2>
          <div className="stat-grid">
            <Stat label="لاعبون دخلوا الغرف" value={t.players} hint="في الغرف التي لُعبت" />
            <Stat label="متوسط اللاعبين في الغرفة" value={t.avgPlayers || '—'} />
            <Stat label="أكبر غرفة" value={t.biggestRoom ? countLabel(t.biggestRoom, 'لاعب') : '—'} />
            <Stat label="مجموع وقت اللعب" value={fmtDuration(t.playMs)} />
            <Stat label="متوسط مدة اللعب للغرفة" value={fmtDuration(t.avgPlayMs)} />
          </div>
          <p className="hint">
            مدة اللعب: من بدء الجولة إلى النتائج، بدون وقت الانتظار في اللوبي. الأيام بتوقيت السعودية.
            بدأ تسجيل هذه الأرقام مع هذا التحديث، فما لُعب قبله لا يظهر هنا.
          </p>

          <h2>المشاركة والدعوة</h2>
          {(() => {
            const e = r.events ?? {};
            const n = (k: string) => e[k] ?? 0;
            const rooms = n('room_created:share') + n('room_created:guest') + n('room_created:direct');
            return (
              <div className="stat-grid" data-testid="share-stats">
                <Stat label="نسبة المشاركة" value={pct(n('share_done'), t.gamesFinished)} hint={`${countLabel(n('share_done'), 'مشاركة')} لـ ${countLabel(t.gamesFinished, 'جولة', { oblique: true })} اكتملت (كل لاعب يشارك يُحسب)`} />
                <Stat label="ضغطوا «شارك النتيجة»" value={n('share_opened')} hint={`أكمل منهم ${n('share_done')} المشاركة أو الحفظ`} />
                <Stat label="ضيوف فتحوا غرفة" value={pct(n('room_created:guest'), n('guest_seen'))} hint={`${n('room_created:guest')} من ${n('guest_seen')} ضيف رأى النتائج، وضغط الزر ${n('guest_cta')}`} />
                <Stat label="غرف من رابط المشاركة" value={n('room_created:share')} hint={`من ${countLabel(rooms, 'غرفة', { oblique: true })} سُجّل مصدرها`} />
              </div>
            );
          })()}

          <h2>كروت المساعدة</h2>
          {r.cards.length === 0 ? <p className="muted">لم يُستخدم أي كرت في هذه الفترة.</p> : (
            <div className="stat-grid">
              {r.cards.map((c) => {
                const def = CARDS_BY_ID.get(c.card as CardId);
                return <Stat key={c.card} label={def ? `${def.icon} ${def.title}` : c.card} value={c.uses} hint="مرة استُخدم" />;
              })}
            </div>
          )}

          {r.daily.length > 0 && (
            <>
              <h2>يوماً بيوم</h2>
              <div className="table-wrap">
                <table className="admin-table">
                  <thead><tr><th>اليوم</th><th>زوار</th><th>غرف لُعبت</th><th>جولات</th><th>لاعبون</th><th>وقت اللعب</th></tr></thead>
                  <tbody>
                    {r.daily.map((x) => (
                      <tr key={x.day}>
                        <td>{fmtDay(x.day)}</td>
                        <td>{x.visitors}</td>
                        <td>{x.roomsPlayed}<small className="muted"> / {x.roomsCreated}</small></td>
                        <td>{x.games}</td>
                        <td>{x.players}</td>
                        <td>{fmtDuration(x.playMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h2>آخر الغرف</h2>
          {r.rooms.length === 0 ? <p className="muted">لا توجد غرف بعد.</p> : (
            <div className="table-wrap">
              <table className="admin-table" data-testid="stats-rooms">
                <thead><tr><th>الوقت</th><th>الكود</th><th>اللاعبون</th><th>الجولات</th><th>مدة اللعب</th><th>📺</th><th>الحالة</th></tr></thead>
                <tbody>
                  {r.rooms.map((x) => {
                    const open = !x.endedAt && Date.now() - x.lastAt < OPEN_MS;
                    return (
                      <tr key={`${x.code}-${x.createdAt}`}>
                        <td>{fmtTime(x.createdAt)}</td>
                        <td dir="ltr"><strong>{x.code}</strong></td>
                        <td>{x.players}</td>
                        <td>{x.games ? x.games : <span className="muted">لم تبدأ</span>}</td>
                        <td>{fmtDuration(x.playMs)}</td>
                        <td>{x.screens ? '✓' : ''}</td>
                        <td>{open ? <span className="badge-live">مفتوح</span> : <span className="muted">انتهى</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
