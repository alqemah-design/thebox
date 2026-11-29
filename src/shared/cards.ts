// Power cards: before each round every player draws one face-down card and may use it once, on
// their own turn. The rules live in gameEngine.ts; this file is the catalogue (shared with the app).
import type { CardId } from './types';

export interface CardDef {
  id: CardId;
  icon: string;
  title: string;
  /** What it does, for the player holding it. */
  text: string;
  /** Needs another player chosen. */
  target: boolean;
  /** What everyone sees when it is used ({p} = who used it, {t} = the chosen player). */
  announce: string;
}

/** 🙈 lasts this many questions asked by other players. */
export const SHIELD_QUESTIONS = 2;

export const CARDS: CardDef[] = [
  { id: 'shield', icon: '🙈', title: 'احجب صندوقي', text: 'لا تظهر إجابات صندوقك للآخرين في السؤالين القادمين', target: false, announce: '{p} حجب صندوقه عن السؤالين القادمين' },
  { id: 'silence', icon: '🤐', title: 'اسكت لاعباً', text: 'اختر لاعباً يخسر دوره القادم', target: true, announce: '{p} أسكت {t}: يخسر دوره القادم' },
  { id: 'secret', icon: '🔍', title: 'سؤال سري', text: 'اسأل سؤالاً عن صندوق لاعب، والإجابة تظهر لك وحدك', target: true, announce: '{p} سأل سؤالاً سرياً عن صندوق {t}' },
  { id: 'hint', icon: '💡', title: 'تلميح', text: 'اعرف نوع الشيء في صندوق لاعب تختاره', target: true, announce: '{p} أخذ تلميحاً عن صندوق {t}' },
  { id: 'lock', icon: '🔒', title: 'اقفل صندوقي', text: 'لا أحد يستطيع تخمين صندوقك حتى يرجع لك الدور', target: false, announce: '{p} قفل صندوقه حتى يرجع له الدور' },
  { id: 'extra', icon: '➕', title: 'سؤال إضافي', text: 'اسأل سؤالين في هذا الدور', target: false, announce: '{p} سيسأل سؤالين في هذا الدور' },
  { id: 'safe', icon: '🛟', title: 'تخمين آمن', text: 'إذا خمّنت خطأ في هذا الدور لا تخسر دورك القادم', target: false, announce: '{p} يخمّن بأمان: الخطأ لا يكلّفه دوره' },
];

export const CARD_IDS: CardId[] = CARDS.map((c) => c.id);
export const CARDS_BY_ID = new Map(CARDS.map((c) => [c.id, c]));

export const isCardId = (v: unknown): v is CardId => typeof v === 'string' && (CARD_IDS as string[]).includes(v);

/** The announcement for a used card, with the players' names filled in. */
export function cardAnnouncement(card: CardId, by: string, target?: string): string {
  const def = CARDS_BY_ID.get(card);
  if (!def) return '';
  return `${def.icon} ${def.announce.replace('{p}', by).replace('{t}', target ?? '')}`;
}
