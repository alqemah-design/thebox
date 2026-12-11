import type { Look } from './look';
export type Answer = 'yes' | 'no' | 'sometimes';
/** What players see: an answer, or "masked" while the box's owner hides it with the 🙈 card. */
export type ShownAnswer = Answer | 'masked';

/** Power cards (see cards.ts). */
export type CardId = 'shield' | 'silence' | 'secret' | 'hint' | 'lock' | 'extra' | 'safe' | 'luck';

/**
 * Content sections: the everyday things (default), footballers, artists, cities, and free play (players hide
 * anything they like, ask any question, and answer for their own box: nothing comes from the game).
 * Footballers, artists, cities, cars and brands are «facts» sections (see sections.ts).
 */
export type SectionId = 'general' | 'football' | 'artists' | 'cities' | 'cars' | 'brands' | 'free';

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
  /** Facts sections: the facts its answers are worked out from (yes/sometimes are derived, see sections.ts). */
  facts?: import('./football').PlayerFacts | import('./artists').ArtistFacts | import('./cities').CityFacts | import('./cars').CarFacts | import('./brands').BrandFacts;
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

/** answering and judging: free play only (players answer the question / say if a guess is right). */
export type Phase = 'lobby' | 'hiding' | 'asking' | 'answering' | 'guessing' | 'judging' | 'finished';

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
  /** Free play: what the player hid, as they typed it. */
  freeItem?: string | null;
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
  /** «🤖 الروبوت»: a computer player (the room plays its turns; never host, always online). */
  bot?: boolean;
}

export interface AskedQuestion {
  turn: number;
  askerId: string;
  questionId: string;
  text: string;
  answers: Record<string, Answer>;
  /** Boxes whose answer is hidden (🙈) until the round ends. */
  masked?: string[];
  /** Free play: the question as the player typed it; the box owners answer it themselves. */
  free?: boolean;
  /** Free play: the boxes asked to answer (still in the round and online when it was asked). */
  answerers?: string[];
  /** Free play: owners who have not answered yet (a missing answer once this is empty: no answer in time). */
  awaiting?: string[];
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
  /** Free play: the guess as typed. */
  text?: string;
  /** Free play: the box's owner said whether it was right (it was not the same words). */
  judged?: boolean;
}

/** Free play: a guess the box's owner is asked to confirm. */
export interface PendingGuess {
  guesserId: string;
  targetId: string;
  text: string;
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
  /** While guessing: the player may guess or pass from this time (everyone reads the answers first). */
  guessFrom?: number | null;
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
  /** Free play, phase «judging»: the guess waiting for the box owner's word. */
  pendingGuess?: PendingGuess | null;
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
export type PublicPlayer = Omit<Player, 'itemId'> & { itemId: string | null; freeItem?: string | null; hasHidden: boolean; hasCard?: boolean };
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
  /** The other facts sections (artists…): on and playable, and locked for this room (paid only). */
  sections?: Record<string, { available: boolean; locked: boolean }>;
  /** Free play is on (players write the things, the questions and the answers). */
  freeAvailable?: boolean;
  /** Suggestions and the browse list while hiding / guessing (absent = shown). */
  hideSuggestions?: boolean;
  guessSuggestions?: boolean;
  /** The same, when guessing the game's box in «تحدي الصندوق الواحد». */
  challengeSuggestions?: boolean;
  /** TV/presenter screens currently showing this room. */
  screens: number;
  /** Content version the server uses; the client reloads its content when this changes. */
  contentVersion?: number;
  /** The owner allows «🤖 الروبوت» (the host may add it to rooms of fewer than 4 people). */
  botAvailable?: boolean;
  /** The owner's seasonal theme and the TV's mode. */
  look?: Look;
}
