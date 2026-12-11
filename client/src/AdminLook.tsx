// Admin panel: the game's look (seasonal theme, the TV's light or dark mode) and «🤖 الروبوت».
import { useState } from 'react';
import { SEASONS, SEASON_INFO, type Season, type TvMode } from '../../src/shared/look';
import { BOT_HUMANS_LIMIT, BOT_MAX } from '../../src/shared/gameEngine';
import { api, Toggle, type Settings } from './Admin';

const TV_CHOICES: { id: TvMode; title: string; text: string }[] = [
  { id: 'dark', title: '🌙 ليلي', text: 'كما هو الآن: الأنسب لغرفة الجلوس والإضاءة الخافتة.' },
  { id: 'light', title: '☀️ نهاري', text: 'خلفية فاتحة: أوضح في المكان المضيء أو على جهاز العرض.' },
  { id: 'auto', title: '📱 حسب الجهاز', text: 'يتبع إعداد التلفزيون أو المتصفح نفسه (نهاري أو ليلي).' },
];

export function LookTab({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [msg, setMsg] = useState('');
  const season: Season = settings.season ?? 'none';
  const tvMode: TvMode = settings.tvMode ?? 'dark';
  const save = async (patch: Partial<Settings>, done: string) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setMsg(res.ok ? `✅ ${done}` : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };

  return (
    <section className="admin-section look-tab">
      <h2>🎨 الثيم الموسمي</h2>
      <p className="hint">
        يغيّر ألوان اللعبة ويضيف تحية وزينة خفيفة على الصفحة الرئيسية والتلفزيون، في الوضعين النهاري والليلي. يصل لكل اللاعبين خلال
        ثوانٍ (ومن في روم يراه مع أول حركة). أطفئه بعد انتهاء المناسبة. التفعيل التلقائي حسب التاريخ يأتي لاحقاً.
      </p>
      <div className="method-choices season-choices" role="radiogroup" aria-label="الثيم الموسمي">
        {SEASONS.map((id) => {
          const info = id === 'none' ? null : SEASON_INFO[id];
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={season === id}
              data-testid={`season-${id}`}
              className={`choice ${season === id ? 'on' : ''}`}
              data-season-preview={id}
              onClick={() => season !== id && save({ season: id }, info ? `تفعّل ثيم ${info.name} ${info.icon}` : 'رجعت اللعبة لمظهرها المعتاد')}
            >
              <strong>{info ? `${info.icon} ${info.name}` : '📦 المعتاد'}</strong>
              <small>{info ? `«${info.greeting}» ${info.decor.slice(0, 4).join(' ')}` : 'بدون ثيم: ألوان الصندوق المعروفة'}</small>
            </button>
          );
        })}
      </div>

      <h2>📺 مظهر التلفزيون</h2>
      <p className="hint">الجوالات تتبع إعداد كل جهاز (ويستطيع كل لاعب التبديل من زر ☀️/🌙 أسفل الشاشة). أما شاشة العرض فتتبع اختيارك هنا.</p>
      <div className="method-choices" role="radiogroup" aria-label="مظهر التلفزيون">
        {TV_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={tvMode === c.id}
            data-testid={`tv-mode-${c.id}`}
            className={`choice ${tvMode === c.id ? 'on' : ''}`}
            onClick={() => tvMode !== c.id && save({ tvMode: c.id }, `التلفزيون الآن: ${c.title}`)}
          >
            <strong>{c.title}</strong>
            <small>{c.text}</small>
          </button>
        ))}
      </div>

      <h2>🤖 الروبوت</h2>
      <p className="hint">
        لاعب كمبيوتر يضيفه المضيف من غرفة الانتظار ليلعب معهم: يخبّئ شيئاً، ويسأل أسئلة ذكية بمستوى متوسط، ويخمّن. يظهر فقط إذا كان
        اللاعبون أقل من {BOT_HUMANS_LIMIT}، وبحد أقصى {BOT_MAX}، وفي كل الأقسام عدا اللعب الحر. مجاني للجميع. إذا انضم الشخص
        الرابع يخرج الروبوت تلقائياً ليفسح له المكان.
      </p>
      <Toggle
        label="الروبوت في اللعبة"
        help="عند الإطفاء يختفي زر «🤖 أضف الروبوت» من غرف الانتظار (الجولات الجارية تكمل كما هي)"
        checked={settings.botEnabled !== false}
        onChange={(v) => save({ botEnabled: v }, v ? 'الروبوت متاح للمضيفين' : 'أُطفئ الروبوت')}
      />
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
