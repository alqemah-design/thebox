// Per-game statistics and running totals across all games played in one room.
import { harmonyScores } from './harmony';
import type { GameState, Series, SeriesTotals } from './types';

/**
 * Points: winning the round 30, each box you open 10, and each question you ask earns 2 for every
 * other box that answers «نعم» and 1 for every «أحياناً» (a useful question is rewarded).
 */
export const WIN_POINTS = 30;
export const GUESS_POINTS = 10;
export const YES_POINTS = 2;
export const SOMETIMES_POINTS = 1;

export interface PlayerGameStats {
  id: string;
  name: string;
  avatar: string;
  rank: number;
  won: boolean;
  points: number;
  /** Points from the answers to their questions. */
  questionPoints: number;
  questionsAsked: number;
  correctGuesses: number;
  wrongGuesses: number;
  revealedBy?: string;
  /** Turn on which this player's box was opened. */
  revealedOnTurn?: number;
  /** Left the round before it ended. */
  left: boolean;
}

export function emptySeries(): Series {
  return { gamesPlayed: 0, totals: {} };
}

/** Stats for one finished game, best player first. */
export function gameStats(s: Pick<GameState, 'players' | 'guesses' | 'winnerIds'> & Partial<Pick<GameState, 'mode' | 'harmony'>> & { asked: { askerId: string; answers: Record<string, string> }[]; players: { left?: boolean }[] }): PlayerGameStats[] {
  // «صناديق التناغم»: a point for everyone who wrote the same thing as you, in every box.
  const harmony = s.mode === 'harmony' && s.harmony ? harmonyScores(s.harmony, s.players.map((p) => p.id)).points : null;
  const rows = s.players.map((p) => {
    const mine = s.guesses.filter((g) => g.guesserId === p.id);
    const correctGuesses = mine.filter((g) => g.correct).length;
    const won = s.winnerIds.includes(p.id);
    const revealed = s.guesses.find((g) => g.correct && g.targetId === p.id);
    const questionPoints = s.asked
      .filter((a) => a.askerId === p.id)
      .reduce((sum, a) => sum + Object.entries(a.answers).reduce((n, [box, ans]) => n + (box === p.id ? 0 : ans === 'yes' ? YES_POINTS : ans === 'sometimes' ? SOMETIMES_POINTS : 0), 0), 0);
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      rank: 0,
      won,
      points: harmony ? harmony[p.id] ?? 0 : (won ? WIN_POINTS : 0) + correctGuesses * GUESS_POINTS + questionPoints,
      questionPoints,
      questionsAsked: s.asked.filter((a) => a.askerId === p.id).length,
      correctGuesses,
      wrongGuesses: mine.length - correctGuesses,
      revealedBy: revealed?.guesserId,
      revealedOnTurn: revealed?.turn,
      left: !!p.left && !won,
    };
  });
  // Winners first, then whoever stayed hidden longest, then by points. Players who left come last.
  // Finite numbers so comparisons never produce NaN.
  const survival = (r: PlayerGameStats) => (r.won ? 1e9 : r.left ? -1 : r.revealedOnTurn ?? 1e8);
  rows.sort((a, b) => survival(b) - survival(a) || b.points - a.points || a.wrongGuesses - b.wrongGuesses);
  let rank = 0;
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (!prev || survival(prev) !== survival(r)) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}

/** Add a finished game to the room's running totals. */
export function addToSeries(series: Series, s: GameState): Series {
  const totals: Record<string, SeriesTotals> = { ...series.totals };
  for (const r of gameStats(s)) {
    const t = totals[r.id] ?? {
      name: r.name, avatar: r.avatar, games: 0, wins: 0, points: 0,
      correctGuesses: 0, wrongGuesses: 0, questionsAsked: 0, timesRevealed: 0,
    };
    totals[r.id] = {
      ...t,
      name: r.name,
      avatar: r.avatar,
      games: t.games + 1,
      wins: t.wins + (r.won ? 1 : 0),
      points: t.points + r.points,
      correctGuesses: t.correctGuesses + r.correctGuesses,
      wrongGuesses: t.wrongGuesses + r.wrongGuesses,
      questionsAsked: t.questionsAsked + r.questionsAsked,
      timesRevealed: t.timesRevealed + (r.revealedBy ? 1 : 0),
    };
  }
  return { gamesPlayed: series.gamesPlayed + 1, totals };
}

/** Overall leaderboard, highest points first. */
export function leaderboard(series: Series): (SeriesTotals & { id: string })[] {
  return Object.entries(series.totals)
    .map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.correctGuesses - a.correctGuesses);
}
