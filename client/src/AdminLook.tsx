// Admin panel: the game's look (seasonal theme, the TV's light or dark mode), the background music
// and «🤖 الروبوت».
import { useState } from 'react';
import { MUSIC_VOLUME_MAX, MUSIC_VOLUME_MIN, SEASONS, SEASON_INFO, SEASON_TIME_ZONE, activeSeason, musicVolumeOf, upcomingSeasons, type Season, type TvMode } from '../../src/shared/look';
import { MUSIC_URL } from './music';
import { seasonPreview, setSeasonPreview } from './look';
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
  const auto = settings.seasonAuto === true;
  const now = activeSeason({ seasonAuto: true });
  const next = upcomingSeasons(Date.now()).slice(0, 4);
  const day = (t: number) => new Date(t).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { timeZone: SEASON_TIME_ZONE, day: 'numeric', month: 'long', year: 'numeric' });
  const tvMode: TvMode = settings.tvMode ?? 'dark';
  const music = settings.music !== false;
  const savedVolume = musicVolumeOf(settings.musicVolume);
  const [volume, setVolume] = useState(savedVolume);
  const saveVolume = () => volume !== savedVolume && save({ musicVolume: volume }, `مستوى الموسيقى: ${volume}٪`);
  const save = async (patch: Partial<Settings>, done: string) => {
    const res = await api<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) });
    setMsg(res.ok ? `✅ ${done}` : `❌ ${res.error}`);
    if (res.ok) onSaved();
  };

  return (
    <section className="admin-section look-tab">
      <h2>🎨 الثيم الموسمي</h2>
      <p className="hint">
        يغيّر ألوان اللعبة ويضيف تحية وزينة خفيفة على الصفحة الرئيسية والتلفزيون، في الوضعين النهاري والليلي (رمضان مشهد مرسوم لليلي فقط: يلبس كل الأجهزة الليلي ما دام مفعّلاً). يصل لكل اللاعبين خلال
        ثوانٍ (ومن في غرفة يراه مع أول حركة). اختر واحداً بنفسك وأطفئه بعد المناسبة، أو فعّل «تلقائي حسب التاريخ».
      </p>
      <Toggle
        label="تلقائي حسب التاريخ"
        help="العيدان (1–3 شوال، و9–13 ذو الحجة من يوم عرفة)، ورمضان، واليوم الوطني (20–24 سبتمبر)، والصيف (يوليو وأغسطس)، وفي غيرها المعتاد. حسب تقويم أم القرى وتوقيت السعودية، وقد يختلف عن رؤية الهلال بيوم"
        checked={auto}
        onChange={(v) => save({ seasonAuto: v }, v ? `صار الثيم تلقائياً: اليوم ${now === 'none' ? 'المعتاد 📦' : `${SEASON_INFO[now].name} ${SEASON_INFO[now].icon}`}` : 'رجع الاختيار يدوياً')}
      />
      {auto && (
        <div className="hint" data-testid="season-auto-info">
          <p>اليوم: <strong>{now === 'none' ? 'المعتاد 📦' : `${SEASON_INFO[now].icon} ${SEASON_INFO[now].name}`}</strong></p>
          {next.length > 0 && (
            <ul className="season-next">
              {next.map((x) => (
                <li key={x.from}>{SEASON_INFO[x.season].icon} {SEASON_INFO[x.season].name}: من {day(x.from)} إلى {day(x.to)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="method-choices season-choices" role="radiogroup" aria-label="الثيم الموسمي">
        {SEASONS.map((id) => {
          const info = id === 'none' ? null : SEASON_INFO[id];
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={!auto && season === id}
              data-testid={`season-${id}`}
              className={`choice ${!auto && season === id ? 'on' : ''}`}
              data-season-preview={id}
              disabled={auto}
              onClick={() => season !== id && save({ season: id }, info ? `تفعّل ثيم ${info.name} ${info.icon}` : 'رجعت اللعبة لمظهرها المعتاد')}
            >
              <strong>{info ? `${info.icon} ${info.name}` : '📦 المعتاد'}</strong>
              <small>{info ? `«${info.greeting}» ${info.decor.slice(0, 4).join(' ')}` : 'بدون ثيم: ألوان الصندوق المعروفة'}</small>
            </button>
          );
        })}
      </div>

      <SeasonPreview />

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

      <h2>🎵 الموسيقى</h2>
      <p className="hint">
        موسيقى هادئة تتكرر بلا انقطاع. تعمل تلقائياً على شاشة التلفزيون، أما الجوالات فتبدأ بلا موسيقى ويشغّلها من يريد من ⚙️
        (حتى لا تتداخل أصوات الجوالات في نفس الغرفة، ولا تزعج من يلعب مع مكالمة). وكل جهاز يستطيع إيقافها لنفسه.
      </p>
      <Toggle
        label="الموسيقى في اللعبة"
        help="عند الإطفاء تتوقف عند الجميع خلال ثوانٍ (ومن في غرفة مع أول حركة)، ويختفي زرها من ⚙️ ومن التلفزيون"
        checked={music}
        onChange={(v) => save({ music: v }, v ? 'الموسيقى متاحة 🎵' : 'أُطفئت الموسيقى عند الجميع')}
      />
      <label className="setting">
        <span className="setting-text"><strong>مستوى الصوت: {volume}٪</strong><small>أخفض من أصوات اللعبة دائماً. يصل للأجهزة مثل الإطفاء والتشغيل</small></span>
        <input type="range" min={MUSIC_VOLUME_MIN} max={MUSIC_VOLUME_MAX} step={5} value={volume} disabled={!music} data-testid="music-volume"
          aria-label="مستوى صوت الموسيقى" onChange={(e) => setVolume(Number(e.target.value))} onPointerUp={saveVolume} onKeyUp={saveVolume} onBlur={saveVolume} />
      </label>
      <p className="hint">استمع للمقطع: <audio controls loop preload="none" src={MUSIC_URL} data-testid="music-preview" /></p>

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

/** Try a season on this browser only: nobody else sees it, and the setting above does not change. */
function SeasonPreview() {
  const [on, setOn] = useState(seasonPreview());
  const pick = (id: Season | null) => {
    setSeasonPreview(id);
    setOn(seasonPreview());
  };
  return (
    <div className="season-preview" data-testid="season-preview">
      <h3>👁️ معاينة على جهازك فقط</h3>
      <p className="hint">
        جرّب ثيماً على هذا المتصفح قبل تفعيله: تلبسه اللعبة وشاشة العرض المفتوحتان هنا فقط، ولا يتغير شيء عند اللاعبين ولا اختيارك أعلاه.
        {on && <> الآن: <strong>{SEASON_INFO[on as Exclude<Season, 'none'>].icon} {SEASON_INFO[on as Exclude<Season, 'none'>].name}</strong>.</>}
      </p>
      <div className="row-start">
        {SEASONS.filter((id): id is Exclude<Season, 'none'> => id !== 'none').map((id) => (
          <button key={id} type="button" className={`btn small ${on === id ? 'primary' : ''}`} aria-pressed={on === id} data-testid={`season-preview-${id}`} onClick={() => pick(id)}>
            {SEASON_INFO[id].icon} {SEASON_INFO[id].name}
          </button>
        ))}
        {on && <button type="button" className="btn small" data-testid="season-preview-off" onClick={() => pick(null)}>إيقاف المعاينة</button>}
      </div>
      {on && (
        <p className="hint">
          افتح: <a className="link" href="/" target="_blank" rel="noopener">اللعبة ↗</a> · <a className="link" href="/tv" target="_blank" rel="noopener">شاشة العرض ↗</a>
        </p>
      )}
    </div>
  );
}
