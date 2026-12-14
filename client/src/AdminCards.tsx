// Admin panel: power cards. On or off, free or for subscribers, which cards are in the deck.
import { useEffect, useState } from 'react';
import { DECK_CARDS as CARDS, cardImage } from '../../src/shared/cards';
import type { CardId } from '../../src/shared/types';
import { api, Toggle, type Settings } from './Admin';
import { countLabel } from '../../src/shared/countLabel';

export function CardsTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const pick = (s: Settings) => ({ cardsEnabled: s.cardsEnabled, cardsPaidOnly: s.cardsPaidOnly, disabledCards: [...s.disabledCards].sort() });
  const [f, setF] = useState(pick(settings));
  const [msg, setMsg] = useState('');
  const [uses, setUses] = useState<Map<string, number> | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(pick(settings));
  const enabledCount = CARDS.filter((c) => !f.disabledCards.includes(c.id)).length;

  useEffect(() => {
    api<{ cards: { card: string; uses: number }[] }>('/stats?days=30').then((r) => r.ok && setUses(new Map(r.cards.map((c) => [c.card, c.uses]))));
  }, []);

  const toggleCard = (id: CardId, on: boolean) =>
    setF((x) => ({ ...x, disabledCards: (on ? x.disabledCards.filter((c) => c !== id) : [...x.disabledCards, id]).sort() }));

  const save = async () => {
    if (f.cardsEnabled && enabledCount === 0) return setMsg('❌ فعّل كرتاً واحداً على الأقل، أو أوقف الكروت كلها');
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(f) });
    if (!res.ok) return setMsg(`❌ ${res.error}`);
    setF(pick(res.settings));
    setMsg('✅ تم الحفظ: يُطبَّق من الجولة القادمة في كل غرفة');
    onSaved();
  };

  return (
    <section className="admin-section">
      <p className="hint">
        قبل كل جولة تظهر الكروت المفعّلة مقلوبة، فيختار كل لاعب واحداً ويستخدمه مرة في دوره. كرت «حظ أوفر» فاضي لا يفعل شيئاً. الكروت للعب الكلاسيكي فقط، ومنشئ الغرفة يستطيع إيقافها لغرفته من اللوبي.
      </p>
      <Toggle label="كروت المساعدة في اللعبة" help="عند الإيقاف تُلعب كل الجولات بدون كروت" checked={f.cardsEnabled} onChange={(v) => setF({ ...f, cardsEnabled: v })} />

      {f.cardsEnabled && (
        <>
          <h2>لمن الكروت؟</h2>
          <div className="choice-cards" role="radiogroup" aria-label="لمن الكروت">
            <button role="radio" aria-checked={!f.cardsPaidOnly} className={`choice-card ${!f.cardsPaidOnly ? 'on' : ''}`} onClick={() => setF({ ...f, cardsPaidOnly: false })}>
              <strong>🎁 مجانية للجميع</strong>
              <small>كل الغرف تلعب بالكروت</small>
            </button>
            <button role="radio" aria-checked={f.cardsPaidOnly} className={`choice-card ${f.cardsPaidOnly ? 'on' : ''}`} onClick={() => setF({ ...f, cardsPaidOnly: true })}>
              <strong>⭐ للمشتركين فقط</strong>
              <small>تظهر 🔒 في غرف الحسابات المجانية</small>
            </button>
          </div>
          {f.cardsPaidOnly && !settings.requireAccount && (
            <p className="hint warn-text">⚠️ «للمشتركين فقط» لا يعمل إلا عند تفعيل «إنشاء الغرفة يحتاج حساباً» من «الربح والاشتراك». حالياً اللعبة مفتوحة، فالكروت متاحة للجميع.</p>
          )}

          <h2>الكروت ({enabledCount} من {CARDS.length})</h2>
          <ul className="card-settings">
            {CARDS.map((c) => {
              const on = !f.disabledCards.includes(c.id);
              return (
                <li key={c.id} className={on ? '' : 'off'}>
                  <label className="setting toggle">
                    <img className="card-settings-img" src={cardImage(c.id)} alt="" width={360} height={490} />
                    <span className="setting-text">
                      <strong>{c.title}</strong>
                      <small>{c.text}</small>
                      {uses && <small className="muted">استُخدم {countLabel(uses.get(c.id) ?? 0, 'مرة')} في آخر 30 يوماً</small>}
                    </span>
                    <input type="checkbox" role="switch" checked={on} onChange={(e) => toggleCard(c.id, e.target.checked)} aria-label={c.title} />
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div className="save-bar">
        <button className="btn primary" disabled={!dirty} onClick={save}>حفظ الكروت</button>
        {dirty && <button className="btn ghost" onClick={() => setF(pick(settings))}>تراجع</button>}
        {msg && <span role="status">{msg}</span>}
      </div>
    </section>
  );
}
