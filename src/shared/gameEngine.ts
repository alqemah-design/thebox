// Pure game logic: every function takes a state and returns a new state (or throws GameError).
import { ITEMS, ITEMS_BY_ID, QUESTIONS_BY_ID, answerFor } from './content';
import type { GameState, Player, PublicState } from './types';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const MAX_TURNS = 20;
export const HIDE_MS = 60_000;
export const ASK_MS = 45_000;
export const GUESS_MS = 25_000;

export class GameError extends Error {}

const fail = (msg: string): never => {
  throw new GameError(msg);
};

export function createGame(code: string, host: { id: string; name: string; avatar: string }): GameState {
  return {
    code,
    hostId: host.id,
    phase: 'lobby',
    players: [newPlayer(host)],
    turnIndex: 0,
    turnNumber: 0,
    asked: [],
    guesses: [],
    deadline: null,
    winnerIds: [],
  };
}

function newPlayer(p: { id: string; name: string; avatar: string }): Player {
  return { ...p, itemId: null, eliminated: false, skipNext: false, connected: true };
}

const updatePlayer = (s: GameState, id: string, patch: Partial<Player>): Player[] =>
  s.players.map((p) => (p.id === id ? { ...p, ...patch } : p));

const getPlayer = (s: GameState, id: string): Player =>
  s.players.find((p) => p.id === id) ?? fail('اللاعب غير موجود');

/** Properties already asked about this game (each can be asked once, in any wording). */
export const askedAttrs = (s: GameState): string[] => s.asked.map((a) => QUESTIONS_BY_ID.get(a.questionId)!.attr);

export const currentPlayer = (s: GameState): Player => s.players[s.turnIndex];
export const activePlayers = (s: GameState): Player[] => s.players.filter((p) => !p.eliminated);

export function addPlayer(s: GameState, p: { id: string; name: string; avatar: string }): GameState {
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (s.players.length >= MAX_PLAYERS) fail('الروم ممتلئ');
  if (s.players.some((x) => x.id === p.id)) return s;
  return { ...s, players: [...s.players, newPlayer(p)] };
}

export function removePlayer(s: GameState, id: string): GameState {
  if (s.phase !== 'lobby') return { ...s, players: updatePlayer(s, id, { connected: false }) };
  const players = s.players.filter((p) => p.id !== id);
  const hostId = s.hostId === id && players.length ? players[0].id : s.hostId;
  return { ...s, players, hostId };
}

export function setConnected(s: GameState, id: string, connected: boolean): GameState {
  return { ...s, players: updatePlayer(s, id, { connected }) };
}

export function startGame(s: GameState, byId: string, now: number): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يبدأ اللعبة');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (s.players.length < MIN_PLAYERS) fail(`تحتاج ${MIN_PLAYERS} لاعبين على الأقل`);
  return { ...s, phase: 'hiding', deadline: now + HIDE_MS };
}

export function hideItem(s: GameState, playerId: string, itemId: string, now: number): GameState {
  if (s.phase !== 'hiding') fail('ليس وقت الإخفاء');
  if (!ITEMS_BY_ID.has(itemId)) fail('صنف غير معروف');
  const next = { ...s, players: updatePlayer(s, playerId, { itemId }) };
  return next.players.every((p) => p.itemId) ? beginPlay(next, now) : next;
}

/** End of the hiding timer: anyone who did not choose gets a random item. */
export function finishHiding(s: GameState, now: number, rng: () => number = Math.random): GameState {
  if (s.phase !== 'hiding') return s;
  const players = s.players.map((p) =>
    p.itemId ? p : { ...p, itemId: ITEMS[Math.floor(rng() * ITEMS.length)].id },
  );
  return beginPlay({ ...s, players }, now);
}

function beginPlay(s: GameState, now: number): GameState {
  return { ...s, phase: 'asking', turnIndex: 0, turnNumber: 1, deadline: now + ASK_MS };
}

const assertTurn = (s: GameState, playerId: string, phase: GameState['phase']) => {
  if (s.phase !== phase) fail('ليس هذا وقت هذه الخطوة');
  if (currentPlayer(s).id !== playerId) fail('ليس دورك');
};

export function askQuestion(s: GameState, playerId: string, questionId: string, now: number): GameState {
  assertTurn(s, playerId, 'asking');
  const q = QUESTIONS_BY_ID.get(questionId) ?? fail('سؤال غير معروف');
  if (askedAttrs(s).includes(q.attr)) fail('هذا السؤال سُئل من قبل');
  const answers = Object.fromEntries(
    s.players.map((p) => [p.id, answerFor(ITEMS_BY_ID.get(p.itemId!)!, q.attr)]),
  );
  const asked = [...s.asked, { turn: s.turnNumber, askerId: playerId, questionId, text: q.text, answers }];
  return { ...s, asked, phase: 'guessing', deadline: now + GUESS_MS };
}

export function guess(s: GameState, guesserId: string, targetId: string, itemId: string, now: number): GameState {
  assertTurn(s, guesserId, 'guessing');
  if (targetId === guesserId) fail('لا يمكنك تخمين صندوقك');
  const target = getPlayer(s, targetId);
  if (target.eliminated) fail('هذا الصندوق مكشوف');
  if (!ITEMS_BY_ID.has(itemId)) fail('صنف غير معروف');
  const correct = target.itemId === itemId;
  const guesses = [...s.guesses, { turn: s.turnNumber, guesserId, targetId, itemId, correct }];
  const players = correct
    ? updatePlayer(s, targetId, { eliminated: true, eliminatedBy: guesserId })
    : updatePlayer(s, guesserId, { skipNext: true });
  return nextTurn({ ...s, guesses, players }, now);
}

export function skipGuess(s: GameState, playerId: string, now: number): GameState {
  assertTurn(s, playerId, 'guessing');
  return nextTurn(s, now);
}

/** Called when the current phase's timer runs out. */
export function timeout(s: GameState, now: number): GameState {
  if (s.phase === 'hiding') return finishHiding(s, now);
  if (s.phase === 'asking' || s.phase === 'guessing') return nextTurn(s, now);
  return s;
}

function finish(s: GameState, winners: Player[]): GameState {
  return { ...s, phase: 'finished', deadline: null, winnerIds: winners.map((p) => p.id) };
}

function nextTurn(s: GameState, now: number): GameState {
  const active = activePlayers(s);
  if (active.length <= 1) return finish(s, active);
  if (s.turnNumber >= MAX_TURNS) return finish(s, active);

  let players = s.players;
  let idx = s.turnIndex;
  // Walk to the next active player, consuming skip penalties. Bounded so it always ends.
  for (let steps = 0; steps < players.length * 2; steps++) {
    idx = (idx + 1) % players.length;
    const p = players[idx];
    if (p.eliminated) continue;
    if (p.skipNext) {
      players = players.map((x) => (x.id === p.id ? { ...x, skipNext: false } : x));
      continue;
    }
    break;
  }
  return { ...s, players, turnIndex: idx, turnNumber: s.turnNumber + 1, phase: 'asking', deadline: now + ASK_MS };
}

export function resetToLobby(s: GameState, byId: string): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يبدأ جولة جديدة');
  const players = s.players
    .filter((p) => p.connected)
    .map((p) => ({ ...p, itemId: null, eliminated: false, skipNext: false, eliminatedBy: undefined }));
  const hostId = players.some((p) => p.id === s.hostId) ? s.hostId : players[0]?.id ?? s.hostId;
  return { ...createGame(s.code, players[0] ?? s.players[0]), hostId, players };
}

/** What one player is allowed to see. Other players' items stay hidden until revealed. */
export function viewFor(s: GameState, playerId: string): PublicState {
  return {
    ...s,
    you: playerId,
    players: s.players.map((p) => ({
      ...p,
      hasHidden: !!p.itemId,
      itemId: p.id === playerId || p.eliminated || s.phase === 'finished' ? p.itemId : null,
    })),
  };
}
