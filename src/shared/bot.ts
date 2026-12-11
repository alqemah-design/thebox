// «🤖 الروبوت»: how a computer player takes its turn. Pure functions over the game state.
// It only knows what a player in its seat could know (its own view: other boxes' answers as
// shown, hidden 🙈 answers stay hidden), keeps the things that still fit every answer, asks a
// question that splits them well, and guesses once few are left. Medium level: it picks among
// the good questions rather than always the best one, and does not always risk a guess.
import { QUESTIONS_BY_ID, answerFor, enabledItems, enabledQuestions } from './content';
import * as engine from './gameEngine';
import type { GameState, Item, PublicState, Question } from './types';

/** It "thinks" this long at the start of its turn, and after the answers may be read. */
export const BOT_ASK_MS = 2_500;
export const BOT_GUESS_MS = 1_500;
/**
 * Medium level, like a person: half the time one of the good questions, otherwise a hunch (any
 * question that tells it something), and it keeps only half of the others' answers in mind.
 * Measured on bot-only rounds of three: with perfect play a box opens by about turn 9; at this
 * level, by about turn 14 of the 20 (each robot asked 4 to 6 questions).
 */
export const BOT_LEVEL = { top: 6, hunch: 0.5, notice: 0.5 };

/**
 * Like a person, it does not keep every answer in mind: of the questions others asked, it keeps
 * about BOT_LEVEL.notice of them (the same ones every turn), and all of its own.
 */
function noticed(botId: string, questionId: string, askerId: string): boolean {
  if (askerId === botId) return true;
  let h = 2166136261;
  for (const ch of `${botId}|${questionId}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000 < BOT_LEVEL.notice;
}
/** Chance to guess with 1, 2 or 3 things left that fit. */
const GUESS_CHANCE = [0, 1, 0.5, 0.2];

const isBotTurn = (s: GameState) =>
  (s.phase === 'asking' || s.phase === 'guessing') && !!engine.currentPlayer(s)?.bot && !engine.currentPlayer(s).eliminated;

/** When the computer player whose turn it is should act (null: not its turn). */
export function botDue(s: GameState): number | null {
  if (!isBotTurn(s) || !s.deadline) return null;
  const at = s.phase === 'asking' ? s.deadline - engine.TIMINGS.askMs + BOT_ASK_MS : (s.guessFrom ?? s.deadline) + BOT_GUESS_MS;
  // Never later than its own timer (a short timer set from the panel).
  return Math.min(at, s.deadline - 500);
}

/** A box the computer player may try: another player's box still closed, or the shared box. */
interface Target {
  id: string;
  candidates: Item[];
  guessable: boolean;
}

/** For each box it could ask about or guess, the things still fitting every answer it saw. */
export function botTargets(s: GameState, botId: string): Target[] {
  const view: PublicState = engine.viewFor(s, botId);
  const pool = enabledItems(engine.sectionOfGame(s));
  const boxes =
    s.mode === 'challenge'
      ? [{ id: engine.MYSTERY_ID, guessable: true }]
      : view.players.filter((p) => p.id !== botId && !p.eliminated).map((p) => ({ id: p.id, guessable: !p.locked }));
  return boxes.map(({ id, guessable }) => {
    const seen = view.asked.filter((a) => !a.free && noticed(botId, a.questionId, a.askerId)).map((a) => ({ attr: QUESTIONS_BY_ID.get(a.questionId)?.attr ?? '', answer: a.answers[id] }));
    const wrong = new Set(view.guesses.filter((g) => g.targetId === id && !g.correct).map((g) => g.itemId));
    const candidates = pool.filter(
      (item) => !wrong.has(item.id) && seen.every(({ attr, answer }) => !attr || !answer || answer === 'masked' || answerFor(item, attr) === answer),
    );
    return { id, candidates, guessable };
  });
}

/** How many things would still fit, on average, after this question (lower = better). */
function expectedLeft(q: Question, candidates: Item[]): number {
  const counts = new Map<string, number>();
  for (const c of candidates) {
    const a = answerFor(c, q.attr);
    counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  let sum = 0;
  for (const n of counts.values()) sum += n * n;
  return sum / Math.max(1, candidates.length);
}

/** The box to work on: the one with the fewest things left (ties at random). */
function pickTarget(targets: Target[], rng: () => number): Target | undefined {
  const open = targets.filter((t) => t.candidates.length > 0);
  if (!open.length) return targets[0];
  const fewest = Math.min(...open.map((t) => t.candidates.length));
  const best = open.filter((t) => t.candidates.length === fewest);
  return best[Math.floor(rng() * best.length)];
}

/** The question the computer player asks now (null: none left to ask). */
export function botQuestion(s: GameState, botId: string, rng: () => number = Math.random): Question | null {
  const asked = new Set(engine.askedAttrs(s));
  const questions = enabledQuestions(engine.sectionOfGame(s)).filter((q) => !asked.has(q.attr));
  if (!questions.length) return null;
  const target = pickTarget(botTargets(s, botId), rng);
  const candidates = target?.candidates ?? [];
  // Nothing to learn (one thing left or none): any question will do.
  if (candidates.length <= 1) return questions[Math.floor(rng() * questions.length)];
  const ranked = questions
    .map((q) => ({ q, score: expectedLeft(q, candidates) + rng() * 0.01 }))
    .sort((a, b) => a.score - b.score)
    .filter((r) => r.score < candidates.length); // questions that tell it something
  const useful = ranked.length ? ranked : questions.map((q) => ({ q, score: 0 }));
  const pool = rng() < BOT_LEVEL.hunch ? useful : useful.slice(0, BOT_LEVEL.top);
  return pool[Math.floor(rng() * pool.length)].q;
}

/** After the answers: the guess it makes, or null to pass the turn. */
export function botGuess(s: GameState, botId: string, rng: () => number = Math.random): { targetId: string; itemId: string } | null {
  const targets = botTargets(s, botId).filter((t) => t.guessable && t.candidates.length > 0);
  if (!targets.length) return null;
  const target = pickTarget(targets, rng)!;
  const n = target.candidates.length;
  if (n >= GUESS_CHANCE.length || rng() >= GUESS_CHANCE[n]) return null;
  return { targetId: target.id, itemId: target.candidates[Math.floor(rng() * n)].id };
}

/**
 * The computer player whose turn it is plays: it asks a question, or (once the answers have been
 * read) guesses or passes. Returns the state unchanged when it is not its moment.
 */
export function botAct(s: GameState, now: number, rng: () => number = Math.random): GameState {
  if (!isBotTurn(s)) return s;
  const bot = engine.currentPlayer(s);
  if (s.phase === 'asking') {
    const q = botQuestion(s, bot.id, rng);
    return q ? engine.askQuestion(s, bot.id, q.id, now) : s;
  }
  if (s.guessFrom && now < s.guessFrom) return s;
  const g = botGuess(s, bot.id, rng);
  return g ? engine.guess(s, bot.id, g.targetId, g.itemId, now) : engine.skipGuess(s, bot.id, now);
}
