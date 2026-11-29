// Pure game logic: every function takes a state and returns a new state (or throws GameError).
import { ITEMS_BY_ID, QUESTIONS_BY_ID, answerFor, enabledItems, enabledQuestions } from './content';
import { AVATARS, cleanAvatar, cleanName, uniqueName } from './sanitize';
import { addToSeries, emptySeries } from './stats';
import type { GameMode, GameState, Item, Player, PublicState } from './types';

/** Key used for the shared box in challenge mode (in answers and guesses). */
export const MYSTERY_ID = '__box';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 12;
/** Turns before a forced draw: at least this many… */
export const MIN_TURNS = 20;
/** …or this many turns per player, whichever is more (capped by the number of questions). */
export const TURNS_PER_PLAYER = 6;
export const HIDE_MS = 60_000;
export const ASK_MS = 45_000;
export const GUESS_MS = 25_000;
/** An offline player's turn is skipped after this long instead of the full timer. */
export const OFFLINE_TURN_MS = 8_000;

/** Timers and turn limits in use. Defaults above; the admin panel can change them (setTimings). */
export const TIMINGS = {
  hideMs: HIDE_MS,
  askMs: ASK_MS,
  guessMs: GUESS_MS,
  offlineMs: OFFLINE_TURN_MS,
  minTurns: MIN_TURNS,
  turnsPerPlayer: TURNS_PER_PLAYER,
};

export function setTimings(t: Partial<typeof TIMINGS>) {
  Object.assign(TIMINGS, t);
}

export class GameError extends Error {}

const fail = (msg: string): never => {
  throw new GameError(msg);
};

type NewPlayer = { id: string; name: string; avatar: string };

export function createGame(code: string, host: NewPlayer): GameState {
  return {
    code,
    hostId: host.id,
    phase: 'lobby',
    mode: 'classic',
    mysteryItemId: null,
    players: [{ ...newPlayer(host, []), ready: true }],
    turnIndex: 0,
    turnNumber: 0,
    maxTurns: TIMINGS.minTurns,
    asked: [],
    guesses: [],
    deadline: null,
    winnerIds: [],
    series: emptySeries(),
  };
}

function newPlayer(p: NewPlayer, others: Player[]): Player {
  return {
    id: p.id,
    name: uniqueName(cleanName(p.name), others.map((o) => o.name)),
    avatar: freeAvatar(others, p.avatar),
    itemId: null,
    eliminated: false,
    skipNext: false,
    connected: true,
    ready: false,
  };
}

/** Avatars in use by players still in the room (optionally ignoring one player). */
export const takenAvatars = (players: Player[], exceptId?: string): Set<string> =>
  new Set(players.filter((o) => !o.left && o.id !== exceptId).map((o) => o.avatar));

/**
 * Each player in a room has their own avatar: the one asked for if it is free, otherwise the first
 * free one. Only if the owner left fewer avatars than players can two share one.
 */
export function freeAvatar(others: Player[], wanted: unknown): string {
  const want = cleanAvatar(wanted);
  const taken = takenAvatars(others);
  if (!taken.has(want)) return want;
  return AVATARS.find((a) => !taken.has(a)) ?? want;
}

/** Lobby: a player picks another avatar. Refused if someone else in the room has it. */
export function setAvatar(s: GameState, id: string, avatar: unknown): GameState {
  if (s.phase !== 'lobby' && s.phase !== 'finished') fail('غيّر شخصيتك قبل بدء الجولة');
  getPlayer(s, id);
  const want = String(avatar ?? '');
  if (!AVATARS.includes(want)) fail('شخصية غير معروفة');
  if (takenAvatars(s.players, id).has(want)) fail('هذه الشخصية مأخوذة، اختر غيرها');
  return { ...s, players: updatePlayer(s, id, { avatar: want }) };
}

const updatePlayer = (s: GameState, id: string, patch: Partial<Player>): Player[] =>
  s.players.map((p) => (p.id === id ? { ...p, ...patch } : p));

const getPlayer = (s: GameState, id: string): Player =>
  s.players.find((p) => p.id === id) ?? fail('اللاعب غير موجود');

/** Properties already asked about this game (each can be asked once, in any wording). */
export const askedAttrs = (s: Pick<GameState, 'asked'>): string[] =>
  s.asked.map((a) => QUESTIONS_BY_ID.get(a.questionId)!.attr);

export const currentPlayer = (s: GameState): Player => s.players[s.turnIndex];
export const activePlayers = (s: GameState): Player[] => s.players.filter((p) => !p.eliminated);
const inPlay = (s: GameState) => s.phase === 'asking' || s.phase === 'guessing';

export function addPlayer(s: GameState, p: NewPlayer): GameState {
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (s.players.length >= MAX_PLAYERS) fail('الروم ممتلئ');
  if (s.players.some((x) => x.id === p.id)) return s;
  return { ...s, players: [...s.players, newPlayer(p, s.players)] };
}

/** If the host is gone, hand the role to the first connected player who is still in the room. */
export function ensureHost(s: GameState): GameState {
  const host = s.players.find((p) => p.id === s.hostId);
  if (host && host.connected && !host.left) return s;
  const next = s.players.find((p) => p.connected && !p.left);
  if (!next) return s;
  return {
    ...s,
    hostId: next.id,
    players: s.players.map((p) => (p.id === next.id && s.phase === 'lobby' ? { ...p, ready: true } : p)),
  };
}

/**
 * A player leaves on purpose. In the lobby they are removed. While hiding they are dropped.
 * During play they are out of the round (their box is shown) and play moves on without them.
 * The host role passes to someone still here.
 */
export function leave(s: GameState, id: string, now: number): GameState {
  getPlayer(s, id);
  if (s.phase === 'lobby') {
    return ensureHost({ ...s, players: s.players.filter((p) => p.id !== id) });
  }
  if (s.phase === 'hiding') {
    const next = ensureHost({ ...s, players: s.players.filter((p) => p.id !== id) });
    if (next.players.length < MIN_PLAYERS) {
      // Not enough players left to play: back to the lobby.
      return { ...next, phase: 'lobby', deadline: null, players: next.players.map((p) => ({ ...p, itemId: null })) };
    }
    return next.players.every((p) => p.itemId) ? beginPlay(next, now) : next;
  }
  let next: GameState = { ...s, players: updatePlayer(s, id, { connected: false, left: true }) };
  if (inPlay(s)) {
    const wasTurn = currentPlayer(s).id === id;
    next = ensureHost({ ...next, players: updatePlayer(next, id, { eliminated: true, skipNext: false }) });
    const remaining = activePlayers(next);
    if (next.mode === 'challenge' ? remaining.length === 0 : remaining.length <= 1) {
      return finish(next, next.mode === 'challenge' ? [] : remaining);
    }
    return wasTurn ? nextTurn(next, now) : next;
  }
  return ensureHost(next);
}

/** Lobby: the host picks the game mode. */
export function setMode(s: GameState, byId: string, mode: GameMode): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يختار نوع اللعب');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (mode !== 'classic' && mode !== 'challenge') fail('نوع لعب غير معروف');
  return { ...s, mode };
}

/** Remove a player from the lobby (host only). */
export function kick(s: GameState, byId: string, targetId: string): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يستطيع إخراج لاعب');
  if (s.phase !== 'lobby') fail('لا يمكن إخراج لاعب أثناء اللعب');
  if (targetId === byId) fail('لا يمكنك إخراج نفسك');
  getPlayer(s, targetId);
  return { ...s, players: s.players.filter((p) => p.id !== targetId) };
}

/** Mark a player online/offline. An offline player's turn is cut short. */
export function setConnected(s: GameState, id: string, connected: boolean, now = Date.now()): GameState {
  if (!s.players.some((p) => p.id === id)) return s;
  let next: GameState = { ...s, players: updatePlayer(s, id, { connected }) };
  if (!connected && inPlay(s) && currentPlayer(s).id === id && s.deadline) {
    next = { ...next, deadline: Math.min(s.deadline, now + TIMINGS.offlineMs) };
  }
  return next;
}

/** Lobby: a player marks themselves ready (or not). The host is always ready. */
export function setReady(s: GameState, id: string, ready: boolean): GameState {
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  getPlayer(s, id);
  return { ...s, players: updatePlayer(s, id, { ready: id === s.hostId || ready }) };
}

/** Lobby: true when every connected player has said they are ready. */
export const everyoneReady = (s: GameState): boolean => s.players.every((p) => p.ready || !p.connected);

export interface StartOptions {
  rng?: () => number;
  /** Challenge mode: may the random item be one of the hard items? */
  allowHard?: boolean;
  /** Tests only: put this item in the challenge box instead of a random one. */
  forceItemId?: string;
}

export function startGame(s: GameState, byId: string, now: number, opts: StartOptions = {}): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يبدأ اللعبة');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  // Players who went offline in the lobby are not dealt in.
  const players = s.players.filter((p) => p.connected);
  if (players.length < MIN_PLAYERS) fail(`تحتاج ${MIN_PLAYERS} لاعبين متصلين على الأقل`);
  // The host may start before everyone is ready: they choose to start now or wait.
  if (s.mode === 'challenge') {
    // No hiding: the game puts one random item in the shared box and play starts at once.
    const pool: Item[] = enabledItems().filter((i) => opts.allowHard || !i.hard);
    const forced = opts.forceItemId ? ITEMS_BY_ID.get(opts.forceItemId) : undefined;
    const item = forced ?? pool[Math.floor((opts.rng ?? Math.random)() * pool.length)];
    return beginPlay({ ...s, players, mysteryItemId: item.id }, now);
  }
  return { ...s, players, phase: 'hiding', deadline: now + TIMINGS.hideMs };
}

export function hideItem(s: GameState, playerId: string, itemId: string, now: number): GameState {
  if (s.phase !== 'hiding') fail('ليس وقت الإخفاء');
  if (!ITEMS_BY_ID.has(itemId) || ITEMS_BY_ID.get(itemId)!.disabled) fail('صنف غير معروف');
  getPlayer(s, playerId);
  const next = { ...s, players: updatePlayer(s, playerId, { itemId }) };
  return next.players.every((p) => p.itemId) ? beginPlay(next, now) : next;
}

/** End of the hiding timer: anyone who did not choose gets a random item. */
export function finishHiding(s: GameState, now: number, rng: () => number = Math.random): GameState {
  if (s.phase !== 'hiding') return s;
  const pool = enabledItems();
  const players = s.players.map((p) =>
    p.itemId ? p : { ...p, itemId: pool[Math.floor(rng() * pool.length)].id },
  );
  return beginPlay({ ...s, players }, now);
}

function beginPlay(s: GameState, now: number): GameState {
  const maxTurns = Math.min(enabledQuestions().length, Math.max(TIMINGS.minTurns, s.players.length * TIMINGS.turnsPerPlayer));
  const turnMs = s.players[0].connected ? TIMINGS.askMs : TIMINGS.offlineMs;
  return { ...s, phase: 'asking', turnIndex: 0, turnNumber: 1, maxTurns, deadline: now + turnMs };
}

const assertTurn = (s: GameState, playerId: string, phase: GameState['phase']) => {
  if (s.phase !== phase) fail('ليس هذا وقت هذه الخطوة');
  if (currentPlayer(s).id !== playerId) fail('ليس دورك');
};

export function askQuestion(s: GameState, playerId: string, questionId: string, now: number): GameState {
  assertTurn(s, playerId, 'asking');
  const q = QUESTIONS_BY_ID.get(questionId) ?? fail('سؤال غير معروف');
  if (q.disabled) fail('سؤال غير معروف');
  if (askedAttrs(s).includes(q.attr)) fail('هذا السؤال سُئل من قبل');
  const answers =
    s.mode === 'challenge'
      ? { [MYSTERY_ID]: answerFor(ITEMS_BY_ID.get(s.mysteryItemId!)!, q.attr) }
      : Object.fromEntries(s.players.map((p) => [p.id, answerFor(ITEMS_BY_ID.get(p.itemId!)!, q.attr)]));
  const asked = [...s.asked, { turn: s.turnNumber, askerId: playerId, questionId, text: q.text, answers }];
  return { ...s, asked, phase: 'guessing', deadline: now + TIMINGS.guessMs };
}

export function guess(s: GameState, guesserId: string, targetId: string, itemId: string, now: number): GameState {
  assertTurn(s, guesserId, 'guessing');
  if (s.mode === 'challenge') {
    // One shared box: the first correct guess wins; a wrong guess skips the guesser's next turn.
    if (!ITEMS_BY_ID.has(itemId)) fail('صنف غير معروف');
    const correct = s.mysteryItemId === itemId;
    const guesses = [...s.guesses, { turn: s.turnNumber, guesserId, targetId: MYSTERY_ID, itemId, correct }];
    if (correct) return finish({ ...s, guesses }, [getPlayer(s, guesserId)]);
    return nextTurn({ ...s, guesses, players: updatePlayer(s, guesserId, { skipNext: true }) }, now);
  }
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
  if (inPlay(s)) return nextTurn(s, now);
  return s;
}

function finish(s: GameState, winners: Player[]): GameState {
  const done = { ...s, phase: 'finished' as const, deadline: null, winnerIds: winners.map((p) => p.id) };
  return { ...done, series: addToSeries(s.series, done) };
}

function nextTurn(s: GameState, now: number): GameState {
  const active = activePlayers(s);
  // Challenge: nobody guessed in time, so the box wins (no winner).
  const outOfTurns = s.turnNumber >= s.maxTurns || askedAttrs(s).length >= enabledQuestions().length;
  if (s.mode === 'challenge') {
    if (active.length === 0 || outOfTurns) return finish(s, []);
  } else {
    if (active.length <= 1) return finish(s, active);
    if (outOfTurns) return finish(s, active);
  }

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
  const turnMs = players[idx].connected ? TIMINGS.askMs : TIMINGS.offlineMs;
  return { ...s, players, turnIndex: idx, turnNumber: s.turnNumber + 1, phase: 'asking', deadline: now + turnMs };
}

export function resetToLobby(s: GameState, byId: string): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يبدأ جولة جديدة');
  const players = s.players
    .filter((p) => p.connected && !p.left)
    .map((p) => ({ ...p, itemId: null, eliminated: false, skipNext: false, eliminatedBy: undefined, ready: false }));
  const hostId = players.some((p) => p.id === s.hostId) ? s.hostId : players[0]?.id ?? s.hostId;
  return {
    ...createGame(s.code, players[0] ?? s.players[0]),
    hostId,
    players: players.map((p) => (p.id === hostId ? { ...p, ready: true } : p)),
    series: s.series,
    mode: s.mode,
  };
}

/** What a TV/presenter screen may see: nobody's hidden item until it is revealed. */
export function spectatorView(s: GameState): PublicState {
  return {
    ...s,
    mysteryItemId: s.phase === 'finished' ? s.mysteryItemId : null,
    you: '',
    players: s.players.map((p) => ({
      ...p,
      hasHidden: !!p.itemId,
      itemId: p.eliminated || s.phase === 'finished' ? p.itemId : null,
    })),
  };
}

/** What one player is allowed to see. Other players' items stay hidden until revealed. */
export function viewFor(s: GameState, playerId: string): PublicState {
  return {
    ...s,
    mysteryItemId: s.phase === 'finished' ? s.mysteryItemId : null,
    you: playerId,
    players: s.players.map((p) => ({
      ...p,
      hasHidden: !!p.itemId,
      itemId: p.id === playerId || p.eliminated || s.phase === 'finished' ? p.itemId : null,
    })),
  };
}
