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
}

export interface Question {
  id: string;
  text: string;
  attr: string;
  variants: string[];
}

export type Phase = 'lobby' | 'hiding' | 'asking' | 'guessing' | 'finished';

export interface Player {
  id: string;
  name: string;
  avatar: string;
  itemId: string | null;
  eliminated: boolean;
  /** Wrong guess penalty: skip the next turn. */
  skipNext: boolean;
  connected: boolean;
  eliminatedBy?: string;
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
  players: Player[];
  /** Index into players of whose turn it is. */
  turnIndex: number;
  turnNumber: number;
  asked: AskedQuestion[];
  guesses: GuessRecord[];
  /** Epoch ms when the current phase times out, or null. */
  deadline: number | null;
  winnerIds: string[];
}

/** A view of the state safe to send to one player: other players' items are hidden. */
export type PublicPlayer = Omit<Player, 'itemId'> & { itemId: string | null; hasHidden: boolean };
export interface PublicState extends Omit<GameState, 'players'> {
  players: PublicPlayer[];
  you: string;
}

export interface Candidate<T> {
  value: T;
  score: number;
}
