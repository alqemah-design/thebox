import { describe, expect, it } from 'vitest';
import { CARD_IDS, cardAnnouncement } from '../src/shared/cards';
import { ITEMS_BY_ID } from '../src/shared/content';
import {
  CARD_REVEAL_MS, CARD_TIME_MS, GameError, timeout, addPlayer, askQuestion, createGame, currentPlayer, drawCard, finishHiding, guess, hideItem, hintFor,
  resetToLobby, setCards, setMode, skipGuess, spectatorView, startGame, useCard, viewFor,
} from '../src/shared/gameEngine';
import type { CardId, GameState } from '../src/shared/types';

const P = (id: string) => ({ id, name: id, avatar: '🙂' });

/** Four players (a, b, c, d) hiding cat, car, spoon, apple, with power cards on. */
function hiding(deck: CardId[] = CARD_IDS): GameState {
  let s = createGame('ABCD', P('a'));
  for (const id of ['b', 'c', 'd']) s = addPlayer(s, P(id));
  return startGame(s, 'a', 0, { cards: deck });
}

/** In play, with the cards given (a's turn first). */
function playing(cards: Partial<Record<string, CardId>> = {}): GameState {
  let s = hiding();
  ['cat', 'car', 'spoon', 'apple'].forEach((item, i) => (s = hideItem(s, s.players[i].id, item, 0)));
  s = finishHiding(s, 0, () => 0);
  return { ...s, players: s.players.map((p) => ({ ...p, card: cards[p.id] ?? 'safe', cardUsed: false })) };
}

const pass = (s: GameState, id: string, q: string) => skipGuess(askQuestion(s, id, q, 0), id, 0);

describe('drawing cards', () => {
  it('waits for everyone to hide an item and turn a card over', () => {
    let s = hiding();
    ['cat', 'car', 'spoon', 'apple'].forEach((item, i) => (s = hideItem(s, s.players[i].id, item, 0)));
    expect(s.phase).toBe('hiding');
    for (const id of ['a', 'b', 'c']) s = drawCard(s, id, 0, () => 0.5);
    expect(() => drawCard(s, 'a', 0)).toThrow(GameError);
    s = drawCard(s, 'd', 1_000, () => 0);
    expect(s.players.every((p) => p.card && !p.cardUsed)).toBe(true);
    // A short pause so the last player sees their card turn over, then play starts.
    expect(s.phase).toBe('hiding');
    expect(s.deadline).toBe(1_000 + CARD_REVEAL_MS);
    s = timeout(s, s.deadline!);
    expect(s.phase).toBe('asking');
    expect(s.players.map((p) => p.card)).toEqual(['lock', 'lock', 'lock', 'shield']);
  });

  it('deals from all eight cards, one of them a blank', () => {
    expect(CARD_IDS).toHaveLength(8);
    const seen = new Set(Array.from({ length: 8 }, (_, i) => drawCard(hiding(), 'a', 0, () => i / 8).players[0].card));
    expect(seen).toEqual(new Set(CARD_IDS));
  });

  it('🍀 does nothing, and others still see a card in hand', () => {
    const s = playing({ a: 'luck' });
    expect(() => useCard(s, 'a', {}, 0)).toThrow(/حظ أوفر/);
    expect(viewFor(s, 'b').players[0]).toMatchObject({ card: null, hasCard: true });
  });

  it('deals a random card to whoever ran out of time', () => {
    let s = hiding(['lock']);
    s = drawCard(s, 'a', 0);
    s = finishHiding(s, 0, () => 0);
    expect(s.phase).toBe('asking');
    expect(s.players.map((p) => p.card)).toEqual(['lock', 'lock', 'lock', 'lock']);
  });

  it('keeps each card secret until it is used', () => {
    const s = playing({ a: 'lock', b: 'shield' });
    const forB = viewFor(s, 'b');
    expect(forB.players.find((p) => p.id === 'b')?.card).toBe('shield');
    expect(forB.players.find((p) => p.id === 'a')).toMatchObject({ card: null, hasCard: true });
    expect(spectatorView(s).players.every((p) => p.card === null && p.hasCard)).toBe(true);
    const used = useCard(s, 'a', {}, 0).state;
    expect(viewFor(used, 'b').players.find((p) => p.id === 'a')).toMatchObject({ card: 'lock', hasCard: false });
  });

  it('is off when the host turns cards off, in challenge mode, or with no cards allowed', () => {
    let s = addPlayer(createGame('X', P('a')), P('b'));
    expect(startGame(setCards(s, 'a', false), 'a', 0, { cards: CARD_IDS }).cardDeck).toEqual([]);
    expect(() => setCards(s, 'b', false)).toThrow(GameError);
    expect(startGame(setMode(s, 'a', 'challenge'), 'a', 0, { cards: CARD_IDS }).cardDeck).toEqual([]);
    s = startGame(s, 'a', 0);
    expect(s.cardDeck).toEqual([]);
    expect(() => drawCard(s, 'a', 0)).toThrow(GameError);
    // Without cards, hiding ends as soon as everyone has hidden.
    s = hideItem(hideItem(s, 'a', 'cat', 0), 'b', 'car', 0);
    expect(s.phase).toBe('asking');
  });

  it('keeps the host choice but clears the cards for the next round', () => {
    let s = playing({ a: 'lock' });
    s = useCard(s, 'a', {}, 0).state;
    s = resetToLobby({ ...s, cardsOn: false }, 'a');
    expect(s.cardsOn).toBe(false);
    expect(s.players.every((p) => !p.card && !p.locked && !p.cardUsed)).toBe(true);
  });
});

describe('using a card', () => {
  it('only on your turn, once, and before asking (except 🛟)', () => {
    const s = playing({ a: 'lock', b: 'lock' });
    expect(() => useCard(s, 'b', {}, 0)).toThrow(GameError);
    const used = useCard(s, 'a', {}, 0).state;
    expect(() => useCard(used, 'a', {}, 0)).toThrow(GameError);
    expect(used.cardLog).toEqual([{ turn: 1, playerId: 'a', card: 'lock' }]);
    const asked = askQuestion(playing({ a: 'lock' }), 'a', 'q_metal', 0);
    expect(() => useCard(asked, 'a', {}, 0)).toThrow(/قبل أن تسأل/);
    expect(useCard(askQuestion(playing({ a: 'safe' }), 'a', 'q_metal', 0), 'a', {}, 0).state.players[0].safeGuess).toBe(true);
  });

  it('leaves time to ask after using it', () => {
    const s = { ...playing({ a: 'lock' }), deadline: 5_000 };
    expect(useCard(s, 'a', {}, 1_000).state.deadline).toBe(1_000 + CARD_TIME_MS);
    expect(useCard({ ...s, deadline: 60_000 }, 'a', {}, 1_000).state.deadline).toBe(60_000);
  });

  it('🙈 hides my answers from the next two questions by others, until the round ends', () => {
    let s = useCard(playing({ a: 'shield' }), 'a', {}, 0).state;
    s = pass(s, 'a', 'q_metal'); // my own question: not hidden, not counted
    expect(s.asked[0].masked).toBeUndefined();
    s = pass(s, 'b', 'q_edible');
    s = pass(s, 'c', 'q_animal');
    s = pass(s, 'd', 'q_electric');
    expect(s.asked.map((a) => a.masked)).toEqual([undefined, ['a'], ['a'], undefined]);
    expect(s.players[0].shield).toBe(0);
    // Everyone (the TV too) sees 🙈 on a's box; the real answers stay on the server.
    expect(viewFor(s, 'b').asked[2].answers).toMatchObject({ a: 'masked', b: 'no' });
    expect(spectatorView(s).asked[1].answers.a).toBe('masked');
    expect(s.asked[2].answers.a).toBe('yes'); // cat is an animal
    // Shown when the round ends.
    const done = { ...s, phase: 'finished' as const };
    expect(viewFor(done, 'b').asked[2].answers.a).toBe('yes');
  });

  it('🤐 makes another player lose their next turn, on top of a wrong guess', () => {
    const s = playing({ a: 'silence' });
    expect(() => useCard(s, 'a', {}, 0)).toThrow(GameError);
    expect(() => useCard(s, 'a', { targetId: 'a' }, 0)).toThrow(GameError);
    let t = useCard(s, 'a', { targetId: 'b' }, 0).state;
    expect(t.cardLog?.[0]).toMatchObject({ card: 'silence', targetId: 'b' });
    t = pass(t, 'a', 'q_metal');
    expect(currentPlayer(t).id).toBe('c');

    // b guessed wrong (skip) and is silenced too: two turns lost.
    let u = askQuestion(playing({ c: 'silence' }), 'a', 'q_metal', 0);
    u = skipGuess(u, 'a', 0);
    u = guess(askQuestion(u, 'b', 'q_edible', 0), 'b', 'a', 'dog', 0); // wrong
    u = useCard(u, 'c', { targetId: 'b' }, 0).state;
    expect(u.players[1]).toMatchObject({ skipNext: true, skipMore: 1 });
    u = pass(u, 'c', 'q_animal');
    u = pass(u, 'd', 'q_electric');
    expect(currentPlayer(u).id).toBe('a');
    u = pass(u, 'a', 'q_wood');
    expect(currentPlayer(u).id).toBe('c'); // b's first lost turn
    u = pass(pass(u, 'c', 'q_sweet'), 'd', 'q_pet');
    u = pass(u, 'a', 'q_fur');
    expect(currentPlayer(u).id).toBe('c'); // b's second lost turn
    u = pass(pass(u, 'c', 'q_eggs'), 'd', 'q_legs');
    u = pass(u, 'a', 'q_flies');
    expect(currentPlayer(u).id).toBe('b'); // back in play
  });

  it('🔍 answers a question about one box, for my eyes only', () => {
    const s = playing({ a: 'secret' });
    expect(() => useCard(s, 'a', { targetId: 'b' }, 0)).toThrow(GameError);
    const { state, secret } = useCard(s, 'a', { targetId: 'b', questionId: 'q_metal' }, 0);
    expect(secret).toMatchObject({ byId: 'a', targetId: 'b', card: 'secret', answer: 'yes' }); // a car is metal
    expect(state.asked).toHaveLength(0); // not a normal question: it can still be asked
    expect(viewFor(state, 'a').cardSecrets).toHaveLength(1);
    expect(viewFor(state, 'b').cardSecrets).toEqual([]);
    expect(spectatorView(state).cardSecrets).toEqual([]);
    expect(state.cardLog?.[0]).toEqual({ turn: 1, playerId: 'a', card: 'secret', targetId: 'b' });
  });

  it('💡 tells me the kind of thing in a box', () => {
    const { secret } = useCard(playing({ a: 'hint' }), 'a', { targetId: 'c' }, 0);
    expect(secret?.text).toBe(`من فئة «${ITEMS_BY_ID.get('spoon')!.category}»`);
    // A category that says nothing ("hard items") gives a true fact instead.
    const tricky = { ...ITEMS_BY_ID.get('spoon')!, category: 'أشياء صعبة 🔥' };
    expect(hintFor(tricky, () => 0)).toMatch(/✅ نعم$/);
  });

  it('🔒 nobody can guess my box until my turn comes back', () => {
    let s = useCard(playing({ a: 'lock' }), 'a', {}, 0).state;
    s = pass(s, 'a', 'q_metal');
    const b = askQuestion(s, 'b', 'q_edible', 0);
    expect(() => guess(b, 'b', 'a', 'cat', 0)).toThrow(/مقفل/);
    s = pass(pass(pass(s, 'b', 'q_edible'), 'c', 'q_animal'), 'd', 'q_electric');
    expect(currentPlayer(s).id).toBe('a');
    expect(s.players[0].locked).toBe(false);
    s = pass(s, 'a', 'q_wood');
    expect(guess(askQuestion(s, 'b', 'q_sweet', 0), 'b', 'a', 'cat', 0).players[0].eliminated).toBe(true);
  });

  it('🔒 also ends when my turn is skipped', () => {
    let s = useCard(playing({ a: 'lock' }), 'a', {}, 0).state;
    s = { ...s, players: s.players.map((p) => (p.id === 'a' ? { ...p, skipNext: true } : p)) };
    s = pass(pass(pass(pass(s, 'a', 'q_metal'), 'b', 'q_edible'), 'c', 'q_animal'), 'd', 'q_electric');
    expect(currentPlayer(s).id).toBe('b');
    expect(s.players[0].locked).toBe(false);
  });

  it('➕ asks two questions in one turn', () => {
    let s = useCard(playing({ a: 'extra' }), 'a', {}, 0).state;
    s = askQuestion(s, 'a', 'q_metal', 1_000);
    expect(s.phase).toBe('asking');
    expect(currentPlayer(s).id).toBe('a');
    s = askQuestion(s, 'a', 'q_edible', 2_000);
    expect(s.phase).toBe('guessing');
    expect(s.asked.map((a) => a.turn)).toEqual([1, 1]);
    s = pass(skipGuess(s, 'a', 2_000), 'b', 'q_animal');
    expect(s.phase).toBe('asking');
  });

  it('🛟 a wrong guess costs nothing, this turn only', () => {
    let s = useCard(playing({ a: 'safe' }), 'a', {}, 0).state;
    s = guess(askQuestion(s, 'a', 'q_metal', 0), 'a', 'b', 'dog', 0);
    expect(s.players[0].skipNext).toBe(false);
    expect(s.players[0].safeGuess).toBe(false);
  });
});

describe('announcements', () => {
  it('names who used the card and on whom', () => {
    expect(cardAnnouncement('silence', 'سارة', 'خالد')).toBe('🤐 إسكات من سارة: الدور القادم يفوت خالد');
    expect(cardAnnouncement('lock', 'سارة')).toBe('🔒 صندوق سارة مقفل حتى يرجع الدور لصاحبه');
  });
});
