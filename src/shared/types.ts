export type Answer = 'yes' | 'no' | 'sometimes';
/** What players see: an answer, or "masked" while the box's owner hides it with the 🙈 card. */
export type ShownAnswer = Answer | 'masked';

/** Power cards (see cards.ts). */
export type CardId = 'shield' | 'silence' | 'secret' | 'hint' | 'lock' | 'extra' | 'safe' | 'luck';

/** Content sections: the everyday things (default) and footballers. */
export type SectionId = 'general' | 'football';

export interface Attribute {
  id: string;
  label: string;
  /** Absent for the general section. */
  section?: SectionId;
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
  /** Absent for the general section. */
  section?: SectionId;
  /** Football: the facts its answers are worked out from (yes/sometimes are derived, see football.ts). */
  facts?: import('./football').PlayerFacts;
}

export interface Question {
  id: string;
  text: string;
  attr: string;
  variants: string[];
  /** Archived from the admin panel: no longer offered or matched. */
  disabled?: boolean;
  /** Absent for the general section. */
  section?: SectionId;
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
  /** Power card drawn this round (other players only see it once it is used). */
  card?: CardId | null;
  cardUsed?: boolean;
  /** 🙈: answers on this box are hidden for this many more questions asked by others. */
  shield?: number;
  /** 🔒: nobody can guess this box until this player's turn comes back. */
  locked?: boolean;
  /** Turns to skip after the one in skipNext (🤐 on top of a wrong guess). */
  skipMore?: number;
  /** ➕: this turn has a second question. */
  extraAsk?: boolean;
  /** 🛟: a wrong guess this turn costs nothing. */
  safeGuess?: boolean;
}

export interface AskedQuestion {
  turn: number;
  askerId: string;
  questionId: string;
  text: string;
  answers: Record<string, Answer>;
  /** Boxes whose answer is hidden (🙈) until the round ends. */
  masked?: string[];
}

/** A power card someone used: everyone sees this. */
export interface CardUse {
  turn: number;
  playerId: string;
  card: CardId;
  targetId?: string;
}

/** What 🔍 or 💡 revealed: only the player who used the card receives it. */
export interface CardSecret {
  turn: number;
  byId: string;
  targetId: string;
  card: 'secret' | 'hint';
  /** The question asked (🔍) or the hint (💡). */
  text: string;
  answer?: Answer;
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
  /** What the hidden things are: everyday things (default) or footballers. Chosen by the host. */
  section?: SectionId;
  /** The host's choice in the lobby: play with power cards (kept between rounds; default on). */
  cardsOn?: boolean;
  /** Cards that can be drawn this round (empty or missing: no cards this round). */
  cardDeck?: CardId[];
  cardLog?: CardUse[];
  cardSecrets?: CardSecret[];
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
export type PublicPlayer = Omit<Player, 'itemId'> & { itemId: string | null; hasHidden: boolean; hasCard?: boolean };
export type PublicAsked = Omit<AskedQuestion, 'answers'> & { answers: Record<string, ShownAnswer> };
export interface PublicState extends Omit<GameState, 'players' | 'asked'> {
  players: PublicPlayer[];
  asked: PublicAsked[];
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
  /** Power cards are only for rooms owned by paid accounts, and this one is not. */
  cardsLocked?: boolean;
  /** The owner turned power cards on (at least one card is enabled in the admin panel). */
  cardsAvailable?: boolean;
  /** The football section is on (and has enough players and questions). */
  footballAvailable?: boolean;
  /** The football section is only for rooms owned by paid accounts, and this one is not. */
  footballLocked?: boolean;
  /** Suggestions and the browse list while hiding / guessing (absent = shown). */
  hideSuggestions?: boolean;
  guessSuggestions?: boolean;
  /** TV/presenter screens currently showing this room. */
  screens: number;
  /** Content version the server uses; the client reloads its content when this changes. */
  contentVersion?: number;
}
