// What is in a box, for display: a game item (icon and name), or what a player wrote in free play.
import { ITEMS_BY_ID } from '../../src/shared/content';
import type { Answer, PublicAsked, ShownAnswer } from '../../src/shared/types';

export const FREE_ICON = '✍️';

export function thingOf(p: { itemId: string | null; freeItem?: string | null }): { icon: string; name: string } | null {
  if (p.freeItem) return { icon: FREE_ICON, name: p.freeItem };
  const item = p.itemId ? ITEMS_BY_ID.get(p.itemId) : null;
  return item ? { icon: item.icon, name: item.name } : null;
}

/** A box's answer to a question as shown: an answer, ⏳ while its owner decides, or none in time. */
export type ShownState = ShownAnswer | 'waiting' | 'none';

export function answerOf(a: PublicAsked, boxId: string): ShownState | undefined {
  const ans = a.answers[boxId];
  if (ans) return ans;
  if (!a.free || !a.answerers?.includes(boxId)) return undefined;
  return a.awaiting?.includes(boxId) ? 'waiting' : 'none';
}

export const STATE_ICON: Record<ShownState, string> = { yes: '✅', no: '❌', sometimes: '🤷', masked: '🙈', waiting: '⏳', none: '➖' };
export const STATE_TEXT: Record<ShownState, string> = { yes: 'نعم', no: 'لا', sometimes: 'أحياناً', masked: 'محجوب', waiting: 'يفكّر…', none: 'لم يجب' };
export const ANSWER_CHOICES: Answer[] = ['yes', 'no', 'sometimes'];

/** A short label for a free question on the small answer chips. */
export const shortQuestion = (text: string) => {
  const t = text.replace(/^هل\s+/, '').replace(/[؟?]+$/, '').trim();
  return Array.from(t).length > 16 ? `${Array.from(t).slice(0, 15).join('')}…` : t;
};
