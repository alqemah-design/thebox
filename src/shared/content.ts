import attributesJson from '../../content/attributes.json';
import itemsJson from '../../content/items.json';
import questionsJson from '../../content/questions.json';
import type { Answer, Attribute, Item, Question } from './types';

export const ATTRIBUTES: Attribute[] = attributesJson;
export const ITEMS: Item[] = itemsJson;
export const QUESTIONS: Question[] = questionsJson;

export const ITEMS_BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
export const QUESTIONS_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

export function answerFor(item: Item, attr: string): Answer {
  if (item.yes.includes(attr)) return 'yes';
  if (item.sometimes.includes(attr)) return 'sometimes';
  return 'no';
}
