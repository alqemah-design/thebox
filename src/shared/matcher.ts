import { normalizeArabic, stringSimilarity, tokenize, tokenOverlap } from './arabicNormalize';
import type { Candidate, Item, Question } from './types';

/** Score above which an item match is shown as "found" instead of "did you mean". */
export const ITEM_EXACT_SCORE = 0.85;
/** Minimum score for a question to count as understood. */
export const QUESTION_MIN_SCORE = 0.5;

function phraseScore(input: string, phrase: string): number {
  const ti = tokenize(input);
  const tp = tokenize(phrase);
  const whole = stringSimilarity(ti.join(' ') || normalizeArabic(input), tp.join(' ') || normalizeArabic(phrase));
  return Math.max(whole, tokenOverlap(ti, tp));
}

/** Best matching items for what a player typed, highest score first. */
export function matchItems(input: string, items: Item[], limit = 5): Candidate<Item>[] {
  if (!normalizeArabic(input)) return [];
  return items
    .map((item) => ({
      value: item,
      score: Math.max(...[item.name, ...item.aliases].map((p) => phraseScore(input, p))),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export interface QuestionMatch {
  understood: boolean;
  candidates: Candidate<Question>[];
}

/**
 * Closest stored questions to a typed question. Questions about a property already asked
 * (in any wording) are not offered, since every box's answer to them is already shown.
 */
export function matchQuestion(input: string, questions: Question[], askedAttrs: string[] = [], limit = 3): QuestionMatch {
  const asked = new Set(askedAttrs);
  const scored = questions
    .filter((q) => !asked.has(q.attr))
    .map((q) => ({ value: q, score: Math.max(...[q.text, ...q.variants].map((p) => phraseScore(input, p))) }))
    .sort((a, b) => b.score - a.score);

  // Keep only the best question per attribute, since they give the same answers.
  const seenAttr = new Set<string>();
  const candidates = scored
    .filter((c) => (seenAttr.has(c.value.attr) ? false : (seenAttr.add(c.value.attr), true)))
    .filter((c) => c.score >= QUESTION_MIN_SCORE * 0.6)
    .slice(0, limit);

  return { understood: (candidates[0]?.score ?? 0) >= QUESTION_MIN_SCORE, candidates };
}
