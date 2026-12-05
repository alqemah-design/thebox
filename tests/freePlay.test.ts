import { describe, expect, it } from 'vitest';
import {
  GameError, addPlayer, answerFree, askFree, askQuestion, createGame, currentPlayer, finishHiding, guessFree, hideFree, hideItem,
  judgeGuess, leave, sameFreeThing, setConnected, setMode, setSection, skipGuess, startGame, timeout, viewFor, TIMINGS,
} from '../src/shared/gameEngine';
import { gameStats } from '../src/shared/stats';
import type { GameState } from '../src/shared/types';

const P = (id: string) => ({ id, name: id, avatar: '🙂' });

function lobby(n = 3): GameState {
  let s = createGame('FREE', P('a'));
  for (const id of ['b', 'c', 'd'].slice(0, n - 1)) s = addPlayer(s, P(id));
  return setSection(s, 'a', 'free');
}

function playing(things = ['برج خليفة', 'الكبسة', 'قطتي مشمش']): GameState {
  let s = startGame(lobby(things.length), 'a', 0, { cards: ['shield'] });
  s.players.forEach((p, i) => (s = hideFree(s, p.id, things[i], 0)));
  return s;
}

describe('free play: lobby and hiding', () => {
  it('is classic only and has no power cards', () => {
    const s = lobby();
    expect(() => setMode(s, 'a', 'challenge')).toThrow(GameError);
    // Choosing free play after challenge goes back to classic
    expect(setSection(setSection(lobby(), 'a', 'general'), 'a', 'free').mode).toBe('classic');
    const started = startGame(s, 'a', 0, { cards: ['shield', 'lock'] });
    expect(started.phase).toBe('hiding');
    expect(started.cardDeck).toEqual([]);
  });

  it('accepts any text, not a game item, and starts once everyone has written something', () => {
    let s = startGame(lobby(2), 'a', 0);
    expect(() => hideItem(s, 'a', 'cat', 0)).toThrow(GameError);
    expect(() => hideFree(s, 'a', '   ', 0)).toThrow(GameError);
    s = hideFree(s, 'a', '  جدتي   أم سعد  ', 0);
    expect(s.players[0].freeItem).toBe('جدتي أم سعد');
    expect(s.phase).toBe('hiding');
    s = hideFree(s, 'b', 'x'.repeat(200), 0);
    expect(Array.from(s.players[1].freeItem!).length).toBe(40);
    expect(s.phase).toBe('asking');
  });

  it('gives a written everyday thing to anyone who ran out of time', () => {
    let s = startGame(lobby(2), 'a', 0);
    s = hideFree(s, 'a', 'شي', 0);
    s = finishHiding(s, 0, () => 0);
    expect(s.phase).toBe('asking');
    expect(s.players[1].freeItem).toBeTruthy();
    expect(s.players[1].itemId).toBeNull();
  });

  it('never shows another player what they wrote until their box opens', () => {
    const s = playing();
    const v = viewFor(s, 'a');
    expect(v.players[0].freeItem).toBe('برج خليفة');
    expect(v.players[1].freeItem).toBeNull();
    expect(v.players[1].hasHidden).toBe(true);
  });
});

describe('free play: questions answered by the players', () => {
  it('only takes questions in the player\'s own words', () => {
    const s = playing();
    expect(() => askQuestion(s, 'a', 'q1', 0)).toThrow(GameError);
    expect(() => askFree(s, 'b', 'لونه أخضر؟', 0)).toThrow(GameError); // not their turn
  });

  it('waits for every other owner, then the asker may guess', () => {
    let s = askFree(playing(), 'a', 'لونه أخضر؟', 1000);
    expect(s.phase).toBe('answering');
    expect(s.deadline).toBe(1000 + TIMINGS.answerMs);
    const q = s.asked[0];
    expect(q).toMatchObject({ free: true, text: 'لونه أخضر؟', answerers: ['b', 'c'], awaiting: ['b', 'c'], answers: {} });
    expect(() => answerFree(s, 'a', 'yes', 0)).toThrow(GameError); // the asker does not answer
    expect(() => answerFree(s, 'b', 'maybe', 0)).toThrow(GameError);
    s = answerFree(s, 'b', 'no', 2000);
    expect(() => answerFree(s, 'b', 'yes', 0)).toThrow(GameError); // once
    expect(s.phase).toBe('answering');
    s = answerFree(s, 'c', 'sometimes', 3000);
    expect(s.phase).toBe('guessing');
    expect(s.deadline).toBe(3000 + TIMINGS.guessMs);
    expect(s.asked[0].answers).toEqual({ b: 'no', c: 'sometimes' });
    s = skipGuess(s, 'a', 4000);
    expect(currentPlayer(s).id).toBe('b');
  });

  it('does not wait for owners who are offline or do not answer in time', () => {
    let s = setConnected(playing(), 'c', false);
    s = askFree(s, 'a', 'يؤكل؟', 0);
    expect(s.asked[0].awaiting).toEqual(['b']);
    s = timeout(s, 50_000);
    expect(s.phase).toBe('guessing');
    expect(s.asked[0].awaiting).toEqual([]);
    expect(s.asked[0].answers).toEqual({});
  });

  it('stops waiting for an owner who drops out mid-question', () => {
    let s = askFree(playing(), 'a', 'يؤكل؟', 0);
    s = answerFree(s, 'b', 'yes', 0);
    s = setConnected(s, 'c', false, 0);
    expect(s.phase).toBe('guessing');
    let t = askFree(playing(), 'a', 'يؤكل؟', 0);
    t = answerFree(t, 'b', 'yes', 0);
    t = leave(t, 'c', 0);
    expect(t.phase).toBe('guessing'); // a and b still play: a may guess now
    expect(t.asked[0].awaiting).toEqual([]);
  });

  it('counts points from the players\' answers', () => {
    let s = askFree(playing(), 'a', 'كبير؟', 0);
    s = answerFree(answerFree(s, 'b', 'yes', 0), 'c', 'sometimes', 0);
    const a = gameStats({ ...s, winnerIds: [] }).find((r) => r.id === 'a')!;
    expect(a.questionPoints).toBe(3);
  });
});

describe('free play: guesses', () => {
  const guessing = () => {
    let s = askFree(playing(), 'a', 'يؤكل؟', 0);
    return answerFree(answerFree(s, 'b', 'yes', 0), 'c', 'no', 0);
  };

  it('compares spellings, not exact characters', () => {
    expect(sameFreeThing('الكبسه', 'كبسة')).toBe(true);
    expect(sameFreeThing('برج  خليفة', 'برج خليفه')).toBe(true);
    expect(sameFreeThing('أسد', 'اسد')).toBe(true);
    expect(sameFreeThing('جوال', 'هاتف')).toBe(false);
    expect(sameFreeThing('', '')).toBe(false);
  });

  it('opens the box at once when the guess is the same words', () => {
    const s = guessFree(guessing(), 'a', 'b', 'كبسه', 0);
    expect(s.players[1].eliminated).toBe(true);
    expect(s.guesses[0]).toMatchObject({ guesserId: 'a', targetId: 'b', correct: true, text: 'كبسه' });
    expect(s.phase).toBe('asking');
  });

  it('asks the owner when the words differ: right opens the box', () => {
    let s = guessFree(guessing(), 'a', 'c', 'قطة', 0);
    expect(s.phase).toBe('judging');
    expect(s.pendingGuess).toEqual({ guesserId: 'a', targetId: 'c', text: 'قطة' });
    expect(() => judgeGuess(s, 'a', true, 0)).toThrow(GameError); // only the owner
    s = judgeGuess(s, 'c', true, 0);
    expect(s.players[2].eliminated).toBe(true);
    expect(s.guesses[0]).toMatchObject({ correct: true, judged: true });
    expect(s.pendingGuess).toBeNull();
  });

  it('asks the owner when the words differ: wrong costs the next turn', () => {
    let s = judgeGuess(guessFree(guessing(), 'a', 'c', 'كلب', 0), 'c', false, 0);
    expect(s.players[2].eliminated).toBe(false);
    expect(s.players[0].skipNext).toBe(true);
    expect(s.guesses[0]).toMatchObject({ correct: false, judged: true });
    expect(currentPlayer(s).id).toBe('b');
  });

  it('an owner who does not judge in time does not cost the guesser anything', () => {
    const s = timeout(guessFree(guessing(), 'a', 'c', 'كلب', 0), 99_000);
    expect(s.guesses).toHaveLength(0);
    expect(s.players[0].skipNext).toBe(false);
    expect(currentPlayer(s).id).toBe('b');
  });

  it('an offline owner cannot judge: only the same words count', () => {
    const s = setConnected(guessing(), 'c', false, 0);
    expect(() => guessFree(s, 'a', 'c', 'قطة', 0)).toThrow(GameError);
    expect(guessFree(s, 'a', 'c', 'قطتي مشمش', 0).players[2].eliminated).toBe(true);
  });

  it('the last closed box wins', () => {
    let s = guessFree(guessing(), 'a', 'b', 'الكبسة', 0);
    // b is out: c asks
    s = askFree(s, 'c', 'طويل؟', 0);
    s = answerFree(s, 'a', 'yes', 0);
    s = guessFree(s, 'c', 'a', 'برج خليفه', 0);
    expect(s.phase).toBe('finished');
    expect(s.winnerIds).toEqual(['c']);
    expect(viewFor(s, 'a').players.map((p) => p.freeItem)).toEqual(['برج خليفة', 'الكبسة', 'قطتي مشمش']);
  });
});
