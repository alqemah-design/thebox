import { letterDistance, normalizeArabic, stringSimilarity, tokenize, tokenOverlap, tokenSimilarity } from './arabicNormalize';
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

/**
 * The score of one wording, or `floor` when it can't beat it (the caller keeps the best of several
 * wordings, so a lower score changes nothing). The edit distance of the whole text is the slow part:
 * it is skipped when the difference in length alone keeps it at or under what is already known.
 */
function phraseScore(input: Prepared, phrase: string, sim: TokenSim, floor = 0): number {
  const p = preparedPhrase(phrase);
  const known = Math.max(floor, tokenOverlap(input.tokens, p.tokens, sim));
  const a = input.whole;
  const b = p.whole;
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (!a || !b || 1 - Math.abs(a.length - b.length) / longest <= known) return known;
  if (1 - letterDistance(a, b) / longest <= known) return known;
  return Math.max(known, stringSimilarity(a, b));
}

function bestScore(input: Prepared, phrases: string[], sim: TokenSim, floor = 0): number {
  let best = floor;
  for (const phrase of phrases) best = phraseScore(input, phrase, sim, best);
  return best;
}

type TokenSim = (a: string, b: string) => number;

/** Token similarity remembered for one search: the same words come up in hundreds of wordings. */
function cachedTokenSimilarity(): TokenSim {
  const cache = new Map<string, number>();
  return (a, b) => {
    const key = `${a}\u0001${b}`;
    let v = cache.get(key);
    if (v === undefined) {
      v = tokenSimilarity(a, b);
      cache.set(key, v);
    }
    return v;
  };
}

/** Best matching items for what a player typed, highest score first. */
export function matchItems(input: string, items: Item[], limit = 5): Candidate<Item>[] {
  if (!normalizeArabic(input)) return [];
  const typed = prepare(input);
  const sim = cachedTokenSimilarity();
  return items
    .map((item) => ({ value: item, score: bestScore(typed, item.aliases, sim, phraseScore(typed, item.name, sim)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** «Did you mean» shows only names at least this close to what was typed… */
export const SUGGEST_MIN_SCORE = 0.65;
/** …and not far behind the closest one. */
export const SUGGEST_SPREAD = 0.15;

/**
 * The «did you mean» list: the closest names, or none when nothing is really close (a list of
 * unrelated things, as «كفر» used to get, is worse than an empty one).
 */
export function suggestItems(results: Candidate<Item>[]): Item[] {
  const best = results[0]?.score ?? 0;
  const floor = Math.max(SUGGEST_MIN_SCORE, best - SUGGEST_SPREAD);
  return results.filter((r) => r.score >= floor).map((r) => r.value);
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
  const sim = cachedTokenSimilarity();
  const scored = questions
    .filter((q) => !asked.has(q.attr))
    .map((q) => ({ value: q, score: bestScore(typed, q.variants, sim, phraseScore(typed, q.text, sim)) }))
    .sort((a, b) => b.score - a.score);

  // Keep only the best question per attribute, since they give the same answers.
  const seenAttr = new Set<string>();
  const candidates = scored
    .filter((c) => (seenAttr.has(c.value.attr) ? false : (seenAttr.add(c.value.attr), true)))
    .filter((c) => c.score >= QUESTION_MIN_SCORE * 0.6)
    .slice(0, limit);

  return { understood: (candidates[0]?.score ?? 0) >= QUESTION_MIN_SCORE, candidates };
}
