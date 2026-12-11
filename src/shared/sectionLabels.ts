// What the game's pages show about each section (lobby card, hide screen), with no tables or data,
// so the phone's first download stays small. How a facts section works is in sections.ts.
import type { Perks, SectionId } from './types';

export interface SectionLabels {
  id: SectionId;
  icon: string;
  /** Lobby card. */
  title: string;
  text: string;
  /** The hide screen («خبّئ فناناً في صندوقك 🎤»), its line and the search box hint. */
  hideTitle: string;
  hideLine: string;
  placeholder: string;
  /** «تصفح كل الفنانين», «⏳ جارٍ تحميل الفنانين…». */
  many: string;
  /** One hidden item: «لاعب», «فنان». */
  one: string;
}

export const SECTION_LABELS: Record<SectionId, SectionLabels> = {
  general: {
    id: 'general', icon: '📦', title: 'عام', text: 'من البيت والمطبخ والحيوانات والأكل',
    hideTitle: 'خبّئ شيئاً في صندوقك', hideLine: 'اكتب اسم الشيء', placeholder: 'مثلاً: ملعقة، سيارة، قطة…', many: 'الأشياء', one: 'صنف',
  },
  football: {
    id: 'football', icon: '⚽', title: 'لاعبين', text: 'لاعبون حاليون ومعتزلون: الجنسية والنادي والمركز والبطولات',
    hideTitle: 'خبّئ لاعباً في صندوقك ⚽', hideLine: 'اكتب اسم لاعب حالي أو معتزل', placeholder: 'مثلاً: ميسي، سالم الدوسري، صلاح…', many: 'اللاعبين', one: 'لاعب',
  },
  artists: {
    id: 'artists', icon: '🎤', title: 'فنانين', text: 'مطربون وممثلون عرب وعالميون: البلد والمهنة والعمر وبداية المشوار',
    hideTitle: 'خبّئ فناناً في صندوقك 🎤', hideLine: 'اكتب اسم مطرب أو ممثل', placeholder: 'مثلاً: محمد عبده، عادل إمام، شاكيرا…', many: 'الفنانين', one: 'فنان',
  },
  cities: {
    id: 'cities', icon: '🏙️', title: 'عواصم', text: 'عواصم دول العالم: القارة والدولة واللغة والبحر وعدد السكان',
    hideTitle: 'خبّئ عاصمة في صندوقك 🏙️', hideLine: 'اكتب اسم عاصمة أي دولة', placeholder: 'مثلاً: الرياض، القاهرة، باريس، طوكيو…', many: 'العواصم', one: 'عاصمة',
  },
  cars: {
    id: 'cars', icon: '🚗', title: 'سيارات', text: 'موديلات السيارات: الشركة والبلد والشكل والفئة والمحرك',
    hideTitle: 'خبّئ سيارة في صندوقك 🚗', hideLine: 'اكتب اسم موديل سيارة', placeholder: 'مثلاً: لاندكروزر، كامري، جي كلاس، موستنج…', many: 'السيارات', one: 'سيارة',
  },
  brands: {
    id: 'brands', icon: '🏷️', title: 'براندات', text: 'ماركات سعودية وعالمية: المجال والبلد والسعر والشعار',
    hideTitle: 'خبّئ براند في صندوقك 🏷️', hideLine: 'اكتب اسم ماركة أو شركة', placeholder: 'مثلاً: المراعي، البيك، أبل، نايكي…', many: 'البراندات', one: 'براند',
  },
  free: {
    id: 'free', icon: '✍️', title: 'اللعب الحر', text: 'اكتب أي شيء تخبّيه واسأل أي سؤال، واللاعبون يجاوبون عن صناديقهم بأنفسهم',
    hideTitle: 'خبّئ أي شيء في صندوقك', hideLine: 'اكتب أي شيء', placeholder: '', many: 'الأشياء', one: 'شيء',
  },
};

/** Lobby order. */
export const PLAYABLE_SECTIONS: SectionId[] = ['general', 'football', 'artists', 'cities', 'cars', 'brands', 'free'];
export const isSectionId = (x: unknown): x is SectionId => PLAYABLE_SECTIONS.includes(x as SectionId);

/** Whether a room can pick a facts section, from its perks (football keeps its own two fields). */
export function sectionAccess(perks: Pick<Perks, 'footballAvailable' | 'footballLocked' | 'sections'> | undefined, id: SectionId): { available: boolean; locked: boolean } {
  if (id === 'football') return { available: !!perks?.footballAvailable, locked: !!perks?.footballLocked };
  const s = perks?.sections?.[id];
  return { available: !!s?.available, locked: !!s?.locked };
}

/** A pack's name and icon: a section, or «🤝 صناديق التناغم» (sold the same way, once, for good). */
export function packLabel(id: string): { icon: string; title: string } | null {
  if (id === 'harmony') return { icon: '🤝', title: 'صناديق التناغم' };
  const l = SECTION_LABELS[id as SectionId];
  return l ? { icon: l.icon, title: l.title } : null;
}
