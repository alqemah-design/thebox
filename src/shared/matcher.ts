import { normalizeArabic, stringSimilarity, tokenize, tokenOverlap } from './arabicNormalize';
import type { Candidate, Item, Question } from './types';

/** Score above which an item match is shown as "found" instead of "did you mean". */
export const ITEM_EXACT_SCORE = 0.85;
/** Minimum score for a question to count as understood. */
export const QUESTION_MIN_SCORE = 0.5;

/** A phrase split into its meaningful tokens, plus the text compared as a whole. */
interface Prepared {
  tokens: string[];
  whole: string;
}

function prepare(text: string): Prepared {
  const tokens = tokenize(text);
  return { tokens, whole: tokens.join(' ') || normalizeArabic(text) };
}

// The stored wordings and names are prepared once, not on every typed question: a match compares
// the input with about 1,000 wordings, and the game server has a few milliseconds of CPU for it.
const preparedCache = new Map<string, Prepared>();

function preparedPhrase(phrase: string): Prepared {
  let p = preparedCache.get(phrase);
  if (!p) {
    if (preparedCache.size > 20_000) preparedCache.clear();
    p = prepare(phrase);
    preparedCache.set(phrase, p);
  }
  return p;
}

function phraseScore(input: Prepared, phrase: string): number {
  const p = preparedPhrase(phrase);
  return Math.max(stringSimilarity(input.whole, p.whole), tokenOverlap(input.tokens, p.tokens));
}

function bestScore(input: Prepared, phrases: string[]): number {
  let best = 0;
  for (const phrase of phrases) best = Math.max(best, phraseScore(input, phrase));
  return best;
}

/** Best matching items for what a player typed, highest score first. */
export function matchItems(input: string, items: Item[], limit = 5): Candidate<Item>[] {
  if (!normalizeArabic(input)) return [];
  const typed = prepare(input);
  return items
    .map((item) => ({ value: item, score: Math.max(phraseScore(typed, item.name), bestScore(typed, item.aliases)) }))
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
  const typed = prepare(input);
  const scored = questions
    .filter((q) => !asked.has(q.attr))
    .map((q) => ({ value: q, score: Math.max(phraseScore(typed, q.text), bestScore(typed, q.variants)) }))
    .sort((a, b) => b.score - a.score);

  // Keep only the best question per attribute, since they give the same answers.
  const seenAttr = new Set<string>();
  const candidates = scored
    .filter((c) => (seenAttr.has(c.value.attr) ? false : (seenAttr.add(c.value.attr), true)))
    .filter((c) => c.score >= QUESTION_MIN_SCORE * 0.6)
    .slice(0, limit);

  return { understood: (candidates[0]?.score ?? 0) >= QUESTION_MIN_SCORE, candidates };
}
