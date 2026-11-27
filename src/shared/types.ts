export type Answer = 'yes' | 'no' | 'sometimes';

export interface Attribute {
  id: string;
  label: string;
}

export interface Item {
  id: string;
  name: string;
  aliases: string[];
  icon: string;
  category: string;
  /** Attributes that are true. Anything not listed in yes/sometimes is "no". */
  yes: string[];
  sometimes: string[];
  /** Unusual or tricky item, suggested as a challenge when hiding. */
  hard?: boolean;
  /** Archived from the admin panel: not offered to players, kept so games in progress still work. */
  disabled?: boolean;
}

export interface Question {
  id: string;
  text: string;
  attr: string;
  variants: string[];
  /** Archived from the admin panel: no longer offered or matched. */
  disabled?: boolean;
}

export type Phase = 'lobby' | 'hiding' | 'asking' | 'guessing' | 'finished';

/**
 * classic: every player hides an item, last closed box wins.
 * challenge: the game picks one random item for a single shared box; players take turns asking,
 * the first correct guess wins, a wrong guess loses the guesser's next turn.
 */
export type GameMode = 'classic' | 'challenge';

export interface Player {
  id: string;
  name: string;
  avatar: string;
  itemId: string | null;
  eliminated: boolean;
  /** Wrong guess penalty: skip the next turn. */
  skipNext: boolean;
  connected: boolean;
  /** Lobby: the player says they are ready to start. */
  ready: boolean;
  eliminatedBy?: string;
  /** Left the game on purpose: out of the round, box shown, no more turns. */
  left?: boolean;
}

export interface AskedQuestion {
  turn: number;
  askerId: string;
  questionId: string;
  text: string;
  answers: Record<string, Answer>;
}

export interface GuessRecord {
  turn: number;
  guesserId: string;
  targetId: string;
  itemId: string;
  correct: boolean;
}

export interface GameState {
  code: string;
  hostId: string;
  phase: Phase;
  mode: GameMode;
  /** Challenge mode: the item in the shared box. Never sent to players before the round ends. */
  mysteryItemId: string | null;
  players: Player[];
  /** Index into players of whose turn it is. */
  turnIndex: number;
  turnNumber: number;
  /** The round ends in a draw after this many turns (set when play begins, scales with players). */
  maxTurns: number;
  asked: AskedQuestion[];
  guesses: GuessRecord[];
  /** Epoch ms when the current phase times out, or null. */
  deadline: number | null;
  winnerIds: string[];
  /** Running totals for every game played in this room. */
  series: Series;
}

export interface SeriesTotals {
  name: string;
  avatar: string;
  games: number;
  wins: number;
  points: number;
  correctGuesses: number;
  wrongGuesses: number;
  questionsAsked: number;
  timesRevealed: number;
}

export interface Series {
  gamesPlayed: number;
  totals: Record<string, SeriesTotals>;
}

/** A view of the state safe to send to one player: other players' items are hidden. */
export type PublicPlayer = Omit<Player, 'itemId'> & { itemId: string | null; hasHidden: boolean };
export interface PublicState extends Omit<GameState, 'players'> {
  players: PublicPlayer[];
  you: string;
  /** Added by the server: what the room's owner has unlocked. */
  perks?: Perks;
}

export interface Candidate<T> {
  value: T;
  score: number;
}

/** What the room's owner has unlocked (sent with every state update). */
export interface Perks {
  paid: boolean;
  maxPlayers: number;
  hardItemsLocked: boolean;
  presenterLocked: boolean;
  /** TV/presenter screens currently showing this room. */
  screens: number;
  /** Content version the server uses; the client reloads its content when this changes. */
  contentVersion?: number;
}
