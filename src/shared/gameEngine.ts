// Pure game logic: every function takes a state and returns a new state (or throws GameError).
import { SHIELD_QUESTIONS } from './cards';
import { ITEMS_BY_ID, QUESTIONS_BY_ID, answerFor, itemOrUnknown, enabledItems, enabledQuestions, sectionOf } from './content';
import { normalizeArabic } from './arabicNormalize';
import { factSection, isSectionId } from './sections';
import { AVATARS, cleanAvatar, cleanName, cleanText, uniqueName } from './sanitize';
import { addToSeries, emptySeries } from './stats';
import { HARMONY_CATEGORY_MAX, HARMONY_COUNTS, HARMONY_DEFAULT_COUNT, HARMONY_TEXT_MAX, drawCategories, harmonyKey, harmonyScores } from './harmony';
import type { Answer, CardId, CardSecret, GameMode, GameState, Harmony, Item, Player, PublicState, SectionId, ShownAnswer } from './types';
import { countLabel } from './countLabel';

/** Free play: longest hidden thing / guess, and longest question. */
export const FREE_ITEM_MAX = 40;
export const FREE_QUESTION_MAX = 120;

/** Key used for the shared box in challenge mode (in answers and guesses). */
export const MYSTERY_ID = '__box';

import { MAX_PLAYERS, MIN_PLAYERS } from './limits';
export { MAX_PLAYERS, MIN_PLAYERS };
/** «🤖 الروبوت»: at most this many computer players, and only while the people are fewer than BOT_HUMANS_LIMIT. */
export const BOT_MAX = 2;
export const BOT_HUMANS_LIMIT = 4;
const BOT_NAMES = ['الروبوت', 'الروبوت 2'];
export const BOT_AVATAR = '🤖';
/** Turns before a forced draw: at least this many… */
export const MIN_TURNS = 20;
/** …or this many turns per player, whichever is more (capped by the number of questions). */
export const TURNS_PER_PLAYER = 6;
export const HIDE_MS = 60_000;
export const ASK_MS = 45_000;
export const GUESS_MS = 25_000;
/** After a question: everyone reads the answers this long before the player may guess or pass. */
export const REVEAL_MS = 5_000;
/** An offline player's turn is skipped after this long instead of the full timer. */
export const OFFLINE_TURN_MS = 8_000;
/** After using a card, the player has at least this long left to ask their question. */
export const CARD_TIME_MS = 20_000;
/** With cards, the round starts this long after the last player turned a card over (to see it flip). */
export const CARD_REVEAL_MS = 2_500;
/** Free play: time for the box owners to answer a question, and for an owner to judge a guess. */
export const ANSWER_MS = 30_000;
export const JUDGE_MS = 20_000;
/** «صناديق التناغم»: the longest a box stays open for writing (it closes as soon as everyone has sent)… */
export const HARMONY_WRITE_MS = 30_000;
/** …and how long an opened box stays on screen if the host does not press «التالي». */
export const HARMONY_SHOW_MS = 15_000;

/** Timers and turn limits in use. Defaults above; the admin panel can change them (setTimings). */
export const TIMINGS = {
  hideMs: HIDE_MS,
  askMs: ASK_MS,
  guessMs: GUESS_MS,
  revealMs: REVEAL_MS,
  offlineMs: OFFLINE_TURN_MS,
  minTurns: MIN_TURNS,
  turnsPerPlayer: TURNS_PER_PLAYER,
  answerMs: ANSWER_MS,
  judgeMs: JUDGE_MS,
  harmonyWriteMs: HARMONY_WRITE_MS,
  harmonyShowMs: HARMONY_SHOW_MS,
};

export function setTimings(t: Partial<typeof TIMINGS>) {
  Object.assign(TIMINGS, t);
}

export class GameError extends Error {}

/**
 * The answers are in: everyone reads them for `revealMs` (guessFrom), then the player has `guessMs`
 * to guess a box or pass the turn.
 */
const toGuessing = (now: number) => ({ phase: 'guessing' as const, guessFrom: now + TIMINGS.revealMs, deadline: now + TIMINGS.revealMs + TIMINGS.guessMs });

/** Guessing or passing waits until everyone has read the answers. */
const assertAnswersRead = (s: GameState, now: number) => {
  if (s.guessFrom && now < s.guessFrom) fail('انتظر قليلاً حتى يقرأ الجميع الإجابات');
};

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
    cardsOn: true,
  };
}

function newPlayer(p: NewPlayer, others: Player[]): Player {
  return {
    id: p.id,
    name: uniqueName(cleanName(p.name), others.map((o) => o.name)),
    avatar: freeAvatar(others, p.avatar),
    itemId: null,
    freeItem: null,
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
  s.asked.flatMap((a) => (a.free ? [] : [QUESTIONS_BY_ID.get(a.questionId)?.attr ?? ''])).filter(Boolean);

export const currentPlayer = (s: GameState): Player => s.players[s.turnIndex];
export const activePlayers = (s: GameState): Player[] => s.players.filter((p) => !p.eliminated);
const inPlay = (s: GameState) => s.phase === 'asking' || s.phase === 'answering' || s.phase === 'guessing' || s.phase === 'judging';
/** Free play: the hidden things, questions and answers come from the players. */
export const isFree = (s: Pick<GameState, 'section'>) => s.section === 'free';
/** The player has put something in their box (a game item, or free text). */
const hasHidden = (p: Pick<Player, 'itemId' | 'freeItem'>) => !!(p.itemId || p.freeItem);

export function addPlayer(s: GameState, p: NewPlayer): GameState {
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (s.players.some((x) => x.id === p.id)) return s;
  // The computer players make room for people: they only play while the people are few.
  const players = humans(s).length + 1 >= BOT_HUMANS_LIMIT ? humans(s) : s.players;
  if (players.length >= MAX_PLAYERS) fail('الغرفة ممتلئة');
  return { ...s, players: [...players, newPlayer(p, players)] };
}

/** The people in the room (not the computer players). */
export const humans = (s: Pick<GameState, 'players'>): Player[] => s.players.filter((p) => !p.bot);
export const bots = (s: Pick<GameState, 'players'>): Player[] => s.players.filter((p) => p.bot);

/** Why «🤖 الروبوت» cannot join this room now (empty = it can). */
export function botBlocked(s: GameState): string {
  if (s.phase !== 'lobby') return 'يُضاف الروبوت قبل بدء الجولة';
  if (isFree(s) && s.mode !== 'harmony') return 'الروبوت لا يلعب في اللعب الحر';
  if (s.mode === 'harmony') return 'الروبوت لا يلعب صناديق التناغم';
  if (humans(s).length >= BOT_HUMANS_LIMIT) return `الروبوت يلعب فقط إذا كنتم أقل من ${BOT_HUMANS_LIMIT}`;
  if (bots(s).length >= BOT_MAX) return `لا يزيد عدد الروبوتات عن ${BOT_MAX}`;
  if (s.players.length >= MAX_PLAYERS) return 'الغرفة ممتلئة';
  return '';
}

/** Lobby: the host adds a computer player. It is always online and ready, and never the host. */
export function addBot(s: GameState, byId: string, id: string): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يضيف الروبوت');
  const why = botBlocked(s);
  if (why) fail(why);
  const taken = s.players.map((p) => p.name);
  const name = BOT_NAMES.find((n) => !taken.includes(n)) ?? uniqueName(BOT_NAMES[0], taken);
  const bot: Player = { ...newPlayer({ id, name, avatar: '' }, s.players), name, avatar: BOT_AVATAR, ready: true, bot: true };
  return { ...s, players: [...s.players, bot] };
}

/** If the host is gone, hand the role to the first connected person who is still in the room. */
export function ensureHost(s: GameState): GameState {
  const host = s.players.find((p) => p.id === s.hostId);
  if (host && host.connected && !host.left) return s;
  const next = s.players.find((p) => p.connected && !p.left && !p.bot);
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
      return { ...next, phase: 'lobby', deadline: null, players: next.players.map((p) => ({ ...p, itemId: null, freeItem: null })) };
    }
    return hidingDone(next) ? whenAllHidden(next, now) : next;
  }
  let next: GameState = { ...s, players: updatePlayer(s, id, { connected: false, left: true }) };
  // «صناديق التناغم»: their boxes stay (empty ones match nobody); nobody waits for them to write.
  if (s.phase === 'writing') return maybeCloseBox(ensureHost(next), now);
  if (inPlay(s)) {
    const wasTurn = currentPlayer(s).id === id;
    next = ensureHost({ ...next, players: updatePlayer(next, id, { eliminated: true, skipNext: false }) });
    const remaining = activePlayers(next);
    if (next.mode === 'challenge' ? remaining.length === 0 : remaining.length <= 1) {
      return finish(next, next.mode === 'challenge' ? [] : remaining);
    }
    if (wasTurn) return nextTurn(next, now);
    // Free play: no more waiting for their answer or for them to judge a guess on their box.
    if (s.phase === 'answering') return stopAwaiting(next, id, now);
    if (s.phase === 'judging' && s.pendingGuess?.targetId === id) return nextTurn(next, now);
    return next;
  }
  return ensureHost(next);
}

export interface HarmonyOptions {
  /** The owner's categories to draw from (empty: the game's own list). */
  pool?: string[];
  rng?: () => number;
}

/** Lobby: the host picks the game mode. «صناديق التناغم» starts with categories drawn at random. */
export function setMode(s: GameState, byId: string, mode: GameMode, opts: HarmonyOptions = {}): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يختار نوع اللعب');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (mode !== 'classic' && mode !== 'challenge' && mode !== 'harmony') fail('نوع لعب غير معروف');
  if (mode === 'challenge' && isFree(s)) fail('تحدي الصندوق الواحد غير متاح في اللعب الحر');
  if (mode === 'harmony') {
    // Nothing is hidden or asked: the computer player has nothing to play.
    const categories = s.harmony?.categories.length ? s.harmony.categories : drawCategories(opts.pool ?? [], HARMONY_DEFAULT_COUNT, opts.rng);
    return { ...s, mode, players: humans(s), harmony: emptyHarmony(categories) };
  }
  return { ...s, mode };
}

const emptyHarmony = (categories: string[]): Harmony => ({ categories, box: 0, answers: {}, keys: [], sent: [] });

const assertHarmonyLobby = (s: GameState, byId: string): Harmony => {
  if (byId !== s.hostId) fail('فقط المضيف يختار الصناديق');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (s.mode !== 'harmony' || !s.harmony) fail('اختر «صناديق التناغم» أولاً');
  return s.harmony!;
};

/** Lobby: the host picks how many boxes (5, 7 or 10); the categories already chosen stay. */
export function setHarmonyCount(s: GameState, byId: string, count: unknown, opts: HarmonyOptions = {}): GameState {
  const h = assertHarmonyLobby(s, byId);
  const n = Number(count);
  if (!(HARMONY_COUNTS as readonly number[]).includes(n)) fail(`عدد الصناديق: ${HARMONY_COUNTS.join(' أو ')}`);
  const categories = n <= h.categories.length ? h.categories.slice(0, n) : drawCategories(opts.pool ?? [], n, opts.rng, h.categories);
  return { ...s, harmony: emptyHarmony(categories) };
}

/** Lobby: a new random draw of every box's category. */
export function shuffleHarmony(s: GameState, byId: string, opts: HarmonyOptions = {}): GameState {
  const h = assertHarmonyLobby(s, byId);
  return { ...s, harmony: emptyHarmony(drawCategories(opts.pool ?? [], h.categories.length, opts.rng)) };
}

/** Lobby: the host writes (or picks) one box's category. */
export function setHarmonyCategory(s: GameState, byId: string, index: unknown, text: unknown): GameState {
  const h = assertHarmonyLobby(s, byId);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= h.categories.length) fail('صندوق غير معروف');
  const category = cleanText(text, HARMONY_CATEGORY_MAX);
  if (!category) fail('اكتب فئة الصندوق');
  return { ...s, harmony: emptyHarmony(h.categories.map((c, j) => (j === i ? category : c))) };
}

/** The section a game is played in. */
export const sectionOfGame = (s: Pick<GameState, 'section'>): SectionId => s.section ?? 'general';

/** Lobby: the host picks what is hidden: everyday things, footballers, artists, or free play. */
export function setSection(s: GameState, byId: string, section: SectionId): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يختار القسم');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  if (!isSectionId(section)) fail('قسم غير معروف');
  // Free play has no game item to put in a shared box: classic only. Nor a computer player: it
  // could not answer questions written in the players' own words.
  return section === 'free' ? { ...s, section, mode: s.mode === 'challenge' ? 'classic' : s.mode, players: humans(s) } : { ...s, section };
}

/** An item of this game's section (archived items are kept for games already started). */
const sectionItem = (s: GameState, itemId: string): Item => {
  if (isFree(s)) fail('اكتب الشيء بنفسك في اللعب الحر');
  const item = ITEMS_BY_ID.get(itemId);
  if (!item || sectionOf(item) !== sectionOfGame(s)) fail(factSection(sectionOfGame(s)) ? `${factSection(sectionOfGame(s))!.one} غير معروف` : 'صنف غير معروف');
  return item!;
};

/** Lobby: the host turns power cards on or off for the room. */
export function setCards(s: GameState, byId: string, on: boolean): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يختار كروت المساعدة');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  return { ...s, cardsOn: on };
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
  if (!connected && (s.phase === 'asking' || s.phase === 'guessing') && currentPlayer(s).id === id && s.deadline) {
    next = { ...next, deadline: Math.min(s.deadline, now + TIMINGS.offlineMs) };
  }
  // Free play: an owner who went offline is not waited for.
  if (!connected && s.phase === 'answering') next = stopAwaiting(next, id, now);
  // «صناديق التناغم»: nor a player who went offline while writing.
  if (!connected && s.phase === 'writing') next = maybeCloseBox(next, now);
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
  /** Power cards the owner allows (empty or missing: no cards). Used when the host has cards on. */
  cards?: CardId[];
}

/** A player's per-round card fields, cleared. */
const NO_CARD: Partial<Player> = { card: null, cardUsed: false, shield: 0, locked: false, skipMore: 0, extraAsk: false, safeGuess: false };

export function startGame(s: GameState, byId: string, now: number, opts: StartOptions = {}): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يبدأ اللعبة');
  if (s.phase !== 'lobby') fail('اللعبة بدأت بالفعل');
  // Players who went offline in the lobby are not dealt in.
  const players = s.players.filter((p) => p.connected);
  if (players.length < MIN_PLAYERS) fail(`تحتاج ${countLabel(MIN_PLAYERS, 'لاعب', { oblique: true })} متصلين على الأقل`);
  // Power cards: classic mode only (in challenge mode nobody has a box of their own).
  // Not in free play either: 🔍 and 💡 need the game to know what is in the box.
  const cardDeck = s.mode === 'classic' && !isFree(s) && s.cardsOn !== false ? [...(opts.cards ?? [])] : [];
  const fresh = { ...s, players: players.map((p) => ({ ...p, ...NO_CARD })), cardDeck, cardLog: [], cardSecrets: [] };
  if (s.mode === 'harmony') {
    // Every box opens for writing in turn: the first one now.
    const categories = s.harmony?.categories.length ? s.harmony.categories : drawCategories([], HARMONY_DEFAULT_COUNT, opts.rng);
    const answers = Object.fromEntries(fresh.players.map((p) => [p.id, categories.map(() => '')]));
    return { ...fresh, cardDeck: [], phase: 'writing', harmony: { categories, box: 0, answers, keys: [], sent: [] }, deadline: now + TIMINGS.harmonyWriteMs };
  }
  // The host may start before everyone is ready: they choose to start now or wait.
  if (s.mode === 'challenge' && !isFree(s)) {
    // No hiding: the game puts one random item in the shared box and play starts at once.
    const pool: Item[] = enabledItems(sectionOfGame(s)).filter((i) => opts.allowHard || !i.hard);
    const forced = opts.forceItemId ? ITEMS_BY_ID.get(opts.forceItemId) : undefined;
    const item = forced ?? pool[Math.floor((opts.rng ?? Math.random)() * pool.length)];
    return beginPlay({ ...fresh, mysteryItemId: item.id }, now);
  }
  // The computer players hide at once (and turn their card over).
  const rng = opts.rng ?? Math.random;
  const pool = enabledItems(sectionOfGame(s)).filter((i) => opts.allowHard || !i.hard);
  const hidden = fresh.players.map((p) =>
    p.bot && pool.length ? { ...p, itemId: pool[Math.floor(rng() * pool.length)].id, ...(cardDeck.length ? { card: pickCard(fresh, rng) } : {}) } : p,
  );
  return { ...fresh, players: hidden, phase: 'hiding', deadline: now + TIMINGS.hideMs };
}

const cardsInPlay = (s: GameState) => (s.cardDeck?.length ?? 0) > 0;

/** Hiding ends early once everyone has hidden an item (and drawn a card, when cards are on). */
const hidingDone = (s: GameState) => s.players.every((p) => hasHidden(p) && (!cardsInPlay(s) || p.card));

/** Everyone is ready: play starts now, or (with cards) after a short pause to see the cards turn over. */
const whenAllHidden = (s: GameState, now: number): GameState =>
  cardsInPlay(s) ? { ...s, deadline: Math.min(s.deadline ?? Infinity, now + CARD_REVEAL_MS) } : beginPlay(s, now);

/** Hiding: the player turns over one of the face-down cards (the card itself is random). */
export function drawCard(s: GameState, playerId: string, now: number, rng: () => number = Math.random): GameState {
  if (s.phase !== 'hiding') fail('ليس وقت سحب الكروت');
  if (!cardsInPlay(s)) fail('الكروت غير مفعّلة في هذه الجولة');
  if (getPlayer(s, playerId).card) fail('سحبت كرتك');
  const next = { ...s, players: updatePlayer(s, playerId, { card: pickCard(s, rng), cardUsed: false }) };
  return hidingDone(next) ? whenAllHidden(next, now) : next;
}

const pickCard = (s: GameState, rng: () => number): CardId => {
  const deck = s.cardDeck!;
  return deck[Math.floor(rng() * deck.length)] ?? deck[0];
};

export function hideItem(s: GameState, playerId: string, itemId: string, now: number): GameState {
  if (s.phase !== 'hiding') fail('ليس وقت الإخفاء');
  if (sectionItem(s, itemId).disabled) fail('صنف غير معروف');
  getPlayer(s, playerId);
  const next = { ...s, players: updatePlayer(s, playerId, { itemId }) };
  return hidingDone(next) ? whenAllHidden(next, now) : next;
}

/** Free play: the player writes what they hide, anything at all. */
export function hideFree(s: GameState, playerId: string, text: unknown, now: number): GameState {
  if (s.phase !== 'hiding') fail('ليس وقت الإخفاء');
  if (!isFree(s)) fail('اختر شيئاً من القائمة');
  getPlayer(s, playerId);
  const freeItem = cleanText(text, FREE_ITEM_MAX);
  if (!freeItem) fail('اكتب الشيء الذي تخبّئه');
  const next = { ...s, players: updatePlayer(s, playerId, { freeItem }) };
  return hidingDone(next) ? whenAllHidden(next, now) : next;
}

/** End of the hiding timer: anyone who did not choose gets a random item. */
export function finishHiding(s: GameState, now: number, rng: () => number = Math.random): GameState {
  if (s.phase !== 'hiding') return s;
  if (isFree(s)) {
    // Free play: an everyday thing at random, written as a name (the owner answers for it).
    const pool = enabledItems('general');
    const players = s.players.map((p) => (hasHidden(p) ? p : { ...p, freeItem: pool[Math.floor(rng() * pool.length)].name }));
    return beginPlay({ ...s, players }, now);
  }
  const pool = enabledItems(sectionOfGame(s));
  const players = s.players.map((p) => ({
    ...p,
    itemId: p.itemId ?? pool[Math.floor(rng() * pool.length)].id,
    // Anyone who did not turn a card over gets one at random.
    card: cardsInPlay(s) ? p.card ?? pickCard(s, rng) : p.card,
  }));
  return beginPlay({ ...s, players }, now);
}

function beginPlay(s: GameState, now: number): GameState {
  const turns = Math.max(TIMINGS.minTurns, s.players.length * TIMINGS.turnsPerPlayer);
  const maxTurns = isFree(s) ? turns : Math.min(enabledQuestions(sectionOfGame(s)).length, turns);
  const turnMs = s.players[0].connected ? TIMINGS.askMs : TIMINGS.offlineMs;
  return { ...s, phase: 'asking', turnIndex: 0, turnNumber: 1, maxTurns, deadline: now + turnMs };
}

const assertTurn = (s: GameState, playerId: string, phase: GameState['phase']) => {
  if (s.phase !== phase) fail('ليس هذا وقت هذه الخطوة');
  if (currentPlayer(s).id !== playerId) fail('ليس دورك');
};

export function askQuestion(s: GameState, playerId: string, questionId: string, now: number): GameState {
  assertTurn(s, playerId, 'asking');
  if (isFree(s)) fail('اكتب سؤالك بنفسك في اللعب الحر');
  const q = QUESTIONS_BY_ID.get(questionId) ?? fail('سؤال غير معروف');
  if (q.disabled || sectionOf(q) !== sectionOfGame(s)) fail('سؤال غير معروف');
  if (askedAttrs(s).includes(q.attr)) fail('هذا السؤال سُئل من قبل');
  const answers =
    s.mode === 'challenge'
      ? { [MYSTERY_ID]: answerFor(itemOrUnknown(s.mysteryItemId), q.attr) }
      : Object.fromEntries(s.players.map((p) => [p.id, answerFor(itemOrUnknown(p.itemId), q.attr)]));
  // 🙈: boxes whose owners hide them from other players' questions.
  const masked = s.players.filter((p) => p.id !== playerId && !p.eliminated && (p.shield ?? 0) > 0).map((p) => p.id);
  const players = masked.length ? s.players.map((p) => (masked.includes(p.id) ? { ...p, shield: (p.shield ?? 0) - 1 } : p)) : s.players;
  const asked = [...s.asked, { turn: s.turnNumber, askerId: playerId, questionId, text: q.text, answers, ...(masked.length ? { masked } : {}) }];
  // ➕: a second question this turn (answers to the first are shown meanwhile).
  if (getPlayer(s, playerId).extraAsk) {
    return { ...s, asked, players: players.map((p) => (p.id === playerId ? { ...p, extraAsk: false } : p)), phase: 'asking', deadline: now + TIMINGS.askMs };
  }
  return { ...s, asked, players, ...toGuessing(now) };
}

/**
 * Free play: the player asks a question in their own words. Every other box still in the round
 * answers it: its owner picks yes / no / sometimes. Offline owners are not waited for.
 */
export function askFree(s: GameState, playerId: string, text: unknown, now: number): GameState {
  assertTurn(s, playerId, 'asking');
  if (!isFree(s)) fail('اختر سؤالاً من الأسئلة');
  const q = cleanText(text, FREE_QUESTION_MAX);
  if (Array.from(q).length < 2) fail('اكتب سؤالك');
  const awaiting = s.players.filter((p) => p.id !== playerId && !p.eliminated && !p.left && p.connected).map((p) => p.id);
  const asked = [...s.asked, { turn: s.turnNumber, askerId: playerId, questionId: `free-${s.asked.length + 1}`, text: q, answers: {}, free: true, answerers: awaiting, awaiting }];
  if (!awaiting.length) return { ...s, asked, ...toGuessing(now) };
  return { ...s, asked, phase: 'answering', deadline: now + TIMINGS.answerMs };
}

const ANSWERS: Answer[] = ['yes', 'no', 'sometimes'];

/** Free play: a box owner answers the question about their own box. */
export function answerFree(s: GameState, playerId: string, answer: unknown, now: number): GameState {
  if (s.phase !== 'answering') fail('ليس وقت الإجابة');
  const last = s.asked[s.asked.length - 1];
  if (!last?.awaiting?.includes(playerId)) fail('أجبت على هذا السؤال');
  if (!ANSWERS.includes(answer as Answer)) fail('اختر نعم أو لا أو أحياناً');
  const asked = [...s.asked.slice(0, -1), { ...last, answers: { ...last.answers, [playerId]: answer as Answer } }];
  return stopAwaiting({ ...s, asked }, playerId, now);
}

/** Free play: stop waiting for one owner's answer; once nobody is left, the asker may guess. */
function stopAwaiting(s: GameState, playerId: string, now: number): GameState {
  const last = s.asked[s.asked.length - 1];
  if (s.phase !== 'answering' || !last?.awaiting) return s;
  const awaiting = last.awaiting.filter((id) => id !== playerId);
  const asked = [...s.asked.slice(0, -1), { ...last, awaiting }];
  return awaiting.length ? { ...s, asked } : { ...s, asked, ...toGuessing(now) };
}

/** Free play: the same thing, however it is spelt («السيارة» = «سياره»). */
export function sameFreeThing(a: string, b: string): boolean {
  const norm = (x: string) => normalizeArabic(x).split(' ').map((w) => w.replace(/^(ال|لل)(?=..)/, '')).join('');
  return !!norm(a) && norm(a) === norm(b);
}

/**
 * Free play: guess what is in a box by typing it. The same words open it at once; otherwise its
 * owner says whether the guess is right («جوال» for «هاتف») while everyone waits.
 */
export function guessFree(s: GameState, guesserId: string, targetId: string, text: unknown, now: number): GameState {
  assertTurn(s, guesserId, 'guessing');
  assertAnswersRead(s, now);
  if (!isFree(s)) fail('اختر تخمينك من القائمة');
  if (targetId === guesserId) fail('لا يمكنك تخمين صندوقك');
  const target = getPlayer(s, targetId);
  if (target.eliminated) fail('هذا الصندوق مكشوف');
  const guessText = cleanText(text, FREE_ITEM_MAX);
  if (!guessText) fail('اكتب تخمينك');
  if (sameFreeThing(guessText, target.freeItem ?? '')) return settleGuess(s, guesserId, targetId, '', true, now, guessText);
  // The owner is offline: nobody can say whether it is right.
  if (!target.connected) fail(`${target.name} غير متصل الآن، اكتب الاسم كما خبّأه بالضبط أو خمّن صندوقاً آخر`);
  return { ...s, phase: 'judging', pendingGuess: { guesserId, targetId, text: guessText }, deadline: now + TIMINGS.judgeMs };
}

/** Free play: the box's owner says whether the guess is what they hid (no answer in time: wrong). */
export function judgeGuess(s: GameState, playerId: string, correct: boolean, now: number): GameState {
  if (s.phase !== 'judging' || !s.pendingGuess) fail('لا يوجد تخمين بانتظار حكمك');
  const g = s.pendingGuess!;
  if (g.targetId !== playerId) fail('صاحب الصندوق فقط يحكم على التخمين');
  return settleGuess(s, g.guesserId, g.targetId, '', correct, now, g.text, true);
}

/** A turn to skip: a second one stacks after the first (🤐 on top of a wrong guess). */
const addSkip = (p: Player): Partial<Player> => (p.skipNext ? { skipMore: (p.skipMore ?? 0) + 1 } : { skipNext: true });

/** Who can be picked for 🤐, 🔍 and 💡: another player still in the round. */
function cardTarget(s: GameState, playerId: string, targetId: string | undefined): Player {
  if (!targetId) fail('اختر لاعباً');
  if (targetId === playerId) fail('اختر لاعباً غيرك');
  const t = getPlayer(s, targetId!);
  if (t.eliminated || t.left) fail('هذا اللاعب خرج من الجولة');
  return t;
}

const GENERIC_CATEGORIES = new Set(['متفرقات', 'أشياء صعبة 🔥']);

/** 💡: the item's category, or (when that says nothing) one thing that is true about it. */
export function hintFor(item: Item, rng: () => number = Math.random): string {
  const def = item.facts ? factSection(item.section) : undefined;
  if (def && item.facts) return def.hint(item.facts, rng);
  if (item.category && !GENERIC_CATEGORIES.has(item.category)) return `من فئة «${item.category}»`;
  const facts = item.yes.map((attr) => enabledQuestions(sectionOf(item)).find((q) => q.attr === attr)).filter((q): q is NonNullable<typeof q> => !!q);
  const fact = facts[Math.floor(rng() * facts.length)];
  return fact ? `${fact.text} ✅ نعم` : `من فئة «${item.category}»`;
}

export interface CardChoice {
  targetId?: string;
  /** 🔍: the question to ask about the target's box. */
  questionId?: string;
}

/** Use your power card, on your own turn. Returns the new state and, for 🔍/💡, what you learn. */
export function useCard(s: GameState, playerId: string, choice: CardChoice, now: number, rng: () => number = Math.random): { state: GameState; secret?: CardSecret } {
  if (s.phase !== 'asking' && s.phase !== 'guessing') fail('ليس هذا وقت الكروت');
  if (currentPlayer(s).id !== playerId) fail('تستخدم كرتك في دورك');
  const me = getPlayer(s, playerId);
  const card = me.card ?? fail('ليس معك كرت');
  if (me.cardUsed) fail('استخدمت كرتك في هذه الجولة');
  if (card === 'luck') fail('كرت «حظ أوفر» ما يسوي شيء 🍀');
  // Every card is used before asking, except 🛟 which also works while deciding to guess.
  if (s.phase !== 'asking' && card !== 'safe') fail('استخدم هذا الكرت قبل أن تسأل');

  let players = updatePlayer(s, playerId, { cardUsed: true });
  const set = (id: string, patch: Partial<Player>) => (players = players.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  let targetId: string | undefined;
  let secret: CardSecret | undefined;

  switch (card) {
    case 'shield':
      set(playerId, { shield: SHIELD_QUESTIONS });
      break;
    case 'lock':
      set(playerId, { locked: true });
      break;
    case 'extra':
      set(playerId, { extraAsk: true });
      break;
    case 'safe':
      set(playerId, { safeGuess: true });
      break;
    case 'silence': {
      const t = cardTarget(s, playerId, choice.targetId);
      targetId = t.id;
      set(t.id, addSkip(t));
      break;
    }
    case 'secret': {
      const t = cardTarget(s, playerId, choice.targetId);
      const q = QUESTIONS_BY_ID.get(String(choice.questionId ?? ''));
      if (!q || q.disabled || sectionOf(q) !== sectionOfGame(s)) fail('اختر سؤالاً');
      const answer: Answer = answerFor(itemOrUnknown(t.itemId), q!.attr);
      targetId = t.id;
      secret = { turn: s.turnNumber, byId: playerId, targetId, card: 'secret', text: q!.text, answer };
      break;
    }
    case 'hint': {
      const t = cardTarget(s, playerId, choice.targetId);
      targetId = t.id;
      secret = { turn: s.turnNumber, byId: playerId, targetId, card: 'hint', text: hintFor(itemOrUnknown(t.itemId), rng) };
      break;
    }
  }

  const state: GameState = {
    ...s,
    players,
    cardLog: [...(s.cardLog ?? []), { turn: s.turnNumber, playerId, card, ...(targetId ? { targetId } : {}) }],
    cardSecrets: secret ? [...(s.cardSecrets ?? []), secret] : s.cardSecrets ?? [],
    // Time to use the card does not eat the whole turn.
    deadline: s.phase === 'asking' && s.deadline ? Math.max(s.deadline, now + CARD_TIME_MS) : s.deadline,
  };
  return { state, secret };
}

export function guess(s: GameState, guesserId: string, targetId: string, itemId: string, now: number): GameState {
  assertTurn(s, guesserId, 'guessing');
  assertAnswersRead(s, now);
  if (s.mode === 'challenge') {
    // One shared box: the first correct guess wins; a wrong guess skips the guesser's next turn.
    sectionItem(s, itemId);
    const correct = s.mysteryItemId === itemId;
    const guesses = [...s.guesses, { turn: s.turnNumber, guesserId, targetId: MYSTERY_ID, itemId, correct }];
    if (correct) return finish({ ...s, guesses }, [getPlayer(s, guesserId)]);
    return nextTurn({ ...s, guesses, players: updatePlayer(s, guesserId, { skipNext: true }) }, now);
  }
  if (targetId === guesserId) fail('لا يمكنك تخمين صندوقك');
  const target = getPlayer(s, targetId);
  if (target.eliminated) fail('هذا الصندوق مكشوف');
  if (target.locked) fail(`🔒 صندوق ${target.name} مقفل حتى يرجع له الدور`);
  sectionItem(s, itemId);
  return settleGuess(s, guesserId, targetId, itemId, target.itemId === itemId, now);
}

/** Record a guess: a right one opens the box, a wrong one costs the guesser their next turn. */
function settleGuess(s: GameState, guesserId: string, targetId: string, itemId: string, correct: boolean, now: number, text?: string, judged?: boolean): GameState {
  const guesses = [...s.guesses, { turn: s.turnNumber, guesserId, targetId, itemId, correct, ...(text !== undefined ? { text } : {}), ...(judged ? { judged } : {}) }];
  const guesser = getPlayer(s, guesserId);
  const players = correct
    ? updatePlayer(s, targetId, { eliminated: true, eliminatedBy: guesserId })
    : guesser.safeGuess
      ? s.players // 🛟: a wrong guess costs nothing this turn
      : updatePlayer(s, guesserId, addSkip(guesser));
  return nextTurn({ ...s, guesses, players, pendingGuess: null }, now);
}

export function skipGuess(s: GameState, playerId: string, now: number): GameState {
  assertTurn(s, playerId, 'guessing');
  assertAnswersRead(s, now);
  return nextTurn(s, now);
}

/** Called when the current phase's timer runs out. */
export function timeout(s: GameState, now: number): GameState {
  if (s.phase === 'hiding') return finishHiding(s, now);
  if (s.phase === 'writing') return closeBox(s, now);
  if (s.phase === 'revealing') return showNextBox(s, now);
  // Free play: owners who did not answer in time are not waited for.
  if (s.phase === 'answering') {
    const last = s.asked[s.asked.length - 1];
    return { ...s, asked: [...s.asked.slice(0, -1), { ...last, awaiting: [] }], ...toGuessing(now) };
  }
  // The owner did not judge in time: the guess does not count against the guesser.
  if (s.phase === 'judging') return nextTurn({ ...s, pendingGuess: null }, now);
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
  const outOfTurns = s.turnNumber >= s.maxTurns || (!isFree(s) && askedAttrs(s).length >= enabledQuestions(sectionOfGame(s)).length);
  if (s.mode === 'challenge') {
    if (active.length === 0 || outOfTurns) return finish(s, []);
  } else {
    if (active.length <= 1) return finish(s, active);
    if (outOfTurns) return finish(s, active);
    // Only computer players are left in the round: nobody is waiting to watch them play it out.
    if (active.every((p) => p.bot)) return finish(s, active);
  }

  // This turn's ➕ and 🛟 end with it.
  let players = s.players.map((p) => (p.extraAsk || p.safeGuess ? { ...p, extraAsk: false, safeGuess: false } : p));
  let idx = s.turnIndex;
  // Walk to the next active player, consuming skip penalties. Bounded so it always ends.
  for (let steps = 0; steps < players.length * 3; steps++) {
    idx = (idx + 1) % players.length;
    const p = players[idx];
    if (p.eliminated) continue;
    // 🔒 lasts until the turn comes back to its owner (played or skipped).
    if (p.locked) players = players.map((x) => (x.id === p.id ? { ...x, locked: false } : x));
    if (p.skipNext) {
      const more = p.skipMore ?? 0;
      players = players.map((x) => (x.id === p.id ? { ...x, locked: false, skipNext: more > 0, skipMore: Math.max(0, more - 1) } : x));
      continue;
    }
    break;
  }
  const turnMs = players[idx].connected ? TIMINGS.askMs : TIMINGS.offlineMs;
  return { ...s, players, turnIndex: idx, turnNumber: s.turnNumber + 1, phase: 'asking', deadline: now + turnMs, pendingGuess: null };
}

export function resetToLobby(s: GameState, byId: string, opts: HarmonyOptions = {}): GameState {
  if (byId !== s.hostId) fail('فقط المضيف يبدأ جولة جديدة');
  const players = s.players
    .filter((p) => p.connected && !p.left)
    .map((p) => ({ ...p, ...NO_CARD, itemId: null, freeItem: null, eliminated: false, skipNext: false, eliminatedBy: undefined, ready: !!p.bot }));
  const hostId = players.some((p) => p.id === s.hostId) ? s.hostId : players.find((p) => !p.bot)?.id ?? s.hostId;
  return {
    ...createGame(s.code, players[0] ?? s.players[0]),
    hostId,
    players: players.map((p) => (p.id === hostId ? { ...p, ready: true } : p)),
    series: s.series,
    mode: s.mode,
    ...(s.section ? { section: s.section } : {}),
    cardsOn: s.cardsOn !== false,
    // «صناديق التناغم»: a new round, new categories (as many boxes as last time).
    ...(s.mode === 'harmony' ? { harmony: emptyHarmony(drawCategories(opts.pool ?? [], s.harmony?.categories.length || HARMONY_DEFAULT_COUNT, opts.rng)) } : {}),
  };
}

/** What a TV/presenter screen may see: nobody's hidden item or card until it is revealed. */
export function spectatorView(s: GameState): PublicState {
  return { ...viewFor(s, ''), you: '' };
}

/**
 * What one player is allowed to see. Other players' items stay hidden until revealed; so do their
 * cards until used, answers hidden with 🙈 (until the round ends) and what others learned with 🔍/💡.
 */
export function viewFor(s: GameState, playerId: string): PublicState {
  const done = s.phase === 'finished';
  return {
    ...s,
    mysteryItemId: done ? s.mysteryItemId : null,
    you: playerId,
    players: s.players.map((p) => ({
      ...p,
      hasHidden: hasHidden(p),
      itemId: (playerId && p.id === playerId) || p.eliminated || done ? p.itemId : null,
      freeItem: (playerId && p.id === playerId) || p.eliminated || done ? p.freeItem ?? null : null,
      card: (playerId && p.id === playerId) || p.cardUsed || done ? p.card ?? null : null,
      hasCard: !!p.card && !p.cardUsed,
    })),
    asked: s.asked.map((a) =>
      !a.masked?.length || done
        ? a
        : { ...a, answers: Object.fromEntries(Object.entries(a.answers).map(([id, ans]) => [id, a.masked!.includes(id) ? 'masked' : ans])) as Record<string, ShownAnswer> },
    ),
    cardSecrets: (s.cardSecrets ?? []).filter((x) => playerId && x.byId === playerId),
    harmony: s.harmony ? harmonyView(s, s.harmony, playerId) : s.harmony,
  };
}

/**
 * «صناديق التناغم»: each player sees their own boxes; everyone else's open only when the reveal
 * reaches them (all of them once the round is over).
 */
function harmonyView(s: GameState, h: Harmony, playerId: string): Harmony {
  const shown = s.phase === 'finished' ? h.categories.length : s.phase === 'revealing' ? h.box + 1 : 0;
  return {
    ...h,
    answers: Object.fromEntries(Object.entries(h.answers).map(([id, list]) => [id, id === playerId ? list : list.map((a, i) => (i < shown ? a : null))])),
    keys: h.keys.slice(0, shown),
  };
}

/* ---------------- «صناديق التناغم» ---------------- */

/** Players the current box waits for: still in the room and online. */
const writers = (s: GameState, h: Harmony) => s.players.filter((p) => p.id in h.answers && p.connected && !p.left);

/** Writing: the player sends their answer for the open box (they may change it until the box closes). */
export function writeHarmony(s: GameState, playerId: string, text: unknown, now: number): GameState {
  if (s.phase !== 'writing' || !s.harmony) fail('ليس وقت الكتابة');
  const h = s.harmony!;
  const mine = h.answers[playerId] ?? fail('لست في هذه الجولة');
  const answer = cleanText(text, HARMONY_TEXT_MAX);
  if (!answer) fail('اكتب شيئاً في الصندوق');
  const answers = { ...h.answers, [playerId]: mine!.map((a, i) => (i === h.box ? answer : a)) };
  const sent = h.sent.includes(playerId) ? h.sent : [...h.sent, playerId];
  return maybeCloseBox({ ...s, harmony: { ...h, answers, sent } }, now);
}

/** The box closes as soon as everyone still here has sent: the round does not wait for the timer. */
function maybeCloseBox(s: GameState, now: number): GameState {
  const h = s.harmony;
  if (s.phase !== 'writing' || !h) return s;
  const waiting = writers(s, h).filter((p) => !h.sent.includes(p.id));
  return waiting.length ? s : closeBox(s, now);
}

/** Close the open box: match its answers, then open the next box (or start the reveal after the last). */
function closeBox(s: GameState, now: number): GameState {
  const h = s.harmony!;
  const keys = Object.fromEntries(Object.entries(h.answers).map(([id, list]) => [id, harmonyKey(list[h.box] ?? '')]));
  const all = [...h.keys.slice(0, h.box), keys];
  if (h.box + 1 < h.categories.length) {
    return { ...s, harmony: { ...h, keys: all, box: h.box + 1, sent: [] }, deadline: now + TIMINGS.harmonyWriteMs };
  }
  return { ...s, phase: 'revealing', harmony: { ...h, keys: all, box: 0, sent: [] }, deadline: now + TIMINGS.harmonyShowMs };
}

/** Revealing: the next box opens (after the last one, the results). */
function showNextBox(s: GameState, now: number): GameState {
  const h = s.harmony!;
  if (h.box + 1 < h.categories.length) return { ...s, harmony: { ...h, box: h.box + 1 }, deadline: now + TIMINGS.harmonyShowMs };
  const ids = Object.keys(h.answers);
  const { points } = harmonyScores(h, ids);
  const top = Math.max(0, ...Object.values(points));
  return finish(s, top > 0 ? s.players.filter((p) => (points[p.id] ?? 0) === top) : []);
}

/** The host moves the reveal on («التالي»). */
export function nextHarmonyBox(s: GameState, byId: string, now: number): GameState {
  if (s.phase !== 'revealing' || !s.harmony) fail('ليس وقت فتح الصناديق');
  if (byId !== s.hostId) fail('المضيف يفتح الصندوق التالي');
  return showNextBox(s, now);
}

/**
 * The host joins two answers of an opened box that mean the same thing («بيتزا» and «بيتزا هت»
 * when the box is «وجبة»): everyone who wrote either now counts as matching.
 */
export function mergeHarmony(s: GameState, byId: string, box: unknown, a: unknown, b: unknown, now: number): GameState {
  if (s.phase !== 'revealing' || !s.harmony) fail('ليس وقت فتح الصناديق');
  if (byId !== s.hostId) fail('المضيف فقط يجمع الإجابات');
  const h = s.harmony!;
  const i = Number(box);
  if (!Number.isInteger(i) || i < 0 || i > h.box) fail('هذا الصندوق لم يُفتح بعد');
  const keys = h.keys[i];
  const ka = keys[String(a)], kb = keys[String(b)];
  if (!ka || !kb) fail('اختر إجابتين مكتوبتين');
  if (ka === kb) return s;
  const joined = Object.fromEntries(Object.entries(keys).map(([id, k]) => [id, k === kb ? ka : k]));
  return {
    ...s,
    harmony: { ...h, keys: h.keys.map((k, j) => (j === i ? joined : k)) },
    // Time to talk it over: the box stays on screen a little longer.
    deadline: i === h.box ? now + TIMINGS.harmonyShowMs : s.deadline,
  };
}
