import { describe, expect, it } from 'vitest';
import {
  GameError, MAX_TURNS, addPlayer, askQuestion, createGame, currentPlayer, finishHiding, guess, hideItem,
  everyoneReady, resetToLobby, setReady, skipGuess, startGame, timeout, viewFor,
} from '../src/shared/gameEngine';
import { gameStats, leaderboard } from '../src/shared/stats';
import type { GameState } from '../src/shared/types';

const P = (id: string) => ({ id, name: id, avatar: '🙂' });

function playing(items: string[] = ['cat', 'car', 'spoon']): GameState {
  let s = createGame('ABCD', P('a'));
  for (const id of ['b', 'c', 'd'].slice(0, items.length - 1)) s = addPlayer(s, P(id));
  s = startGame(s, 'a', 0);
  s.players.forEach((p, i) => (s = hideItem(s, p.id, items[i], 0)));
  return s;
}

describe('lobby and hiding', () => {
  it('needs 2 players and only the host can start', () => {
    let s = createGame('X', P('a'));
    expect(() => startGame(s, 'a', 0)).toThrow(GameError);
    s = addPlayer(s, P('b'));
    expect(() => startGame(s, 'b', 0)).toThrow(GameError);
    expect(startGame(s, 'a', 0).phase).toBe('hiding');
  });
  it('tracks who is ready; the host may start now or wait', () => {
    let s = addPlayer(addPlayer(createGame('X', P('a')), P('b')), P('c'));
    expect(everyoneReady(s)).toBe(false);
    s = setReady(setReady(s, 'b', true), 'c', true);
    expect(everyoneReady(s)).toBe(true);
    // Starting before everyone is ready is the host's choice
    expect(startGame(setReady(s, 'c', false), 'a', 0).phase).toBe('hiding');
  });
  it('starts play when everyone has hidden an item', () => {
    const s = playing();
    expect(s.phase).toBe('asking');
    expect(currentPlayer(s).id).toBe('a');
  });
  it('gives a random item to players who ran out of time', () => {
    let s = addPlayer(addPlayer(createGame('X', P('a')), P('b')), P('c'));
    s = hideItem(startGame(s, 'a', 0), 'a', 'cat', 0);
    s = finishHiding(s, 0, () => 0);
    expect(s.phase).toBe('asking');
    expect(s.players.every((p) => p.itemId)).toBe(true);
  });
});

describe('turns', () => {
  it('answers a question for every box', () => {
    const s = askQuestion(playing(), 'a', 'q_metal', 0);
    expect(s.asked[0].answers).toEqual({ a: 'no', b: 'yes', c: 'sometimes' });
    expect(s.phase).toBe('guessing');
  });
  it('rejects asking out of turn and repeating a question', () => {
    const s = playing();
    expect(() => askQuestion(s, 'b', 'q_metal', 0)).toThrow(GameError);
    const s2 = skipGuess(askQuestion(s, 'a', 'q_metal', 0), 'a', 0);
    expect(() => askQuestion(s2, 'b', 'q_metal', 0)).toThrow(GameError);
  });
  it('a correct guess eliminates the target', () => {
    let s = askQuestion(playing(), 'a', 'q_metal', 0);
    s = guess(s, 'a', 'b', 'car', 0);
    expect(s.players.find((p) => p.id === 'b')!.eliminated).toBe(true);
    expect(currentPlayer(s).id).toBe('c');
  });
  it('a wrong guess makes the guesser skip their next turn', () => {
    let s = askQuestion(playing(), 'a', 'q_metal', 0);
    s = guess(s, 'a', 'b', 'knife', 0); // wrong
    expect(currentPlayer(s).id).toBe('b');
    s = skipGuess(askQuestion(s, 'b', 'q_edible', 0), 'b', 0);
    s = skipGuess(askQuestion(s, 'c', 'q_animal', 0), 'c', 0);
    expect(currentPlayer(s).id).toBe('b'); // a was skipped
  });
  it('the last closed box wins', () => {
    let s = askQuestion(playing(), 'a', 'q_metal', 0);
    s = guess(s, 'a', 'b', 'car', 0);
    s = askQuestion(s, 'c', 'q_animal', 0);
    s = guess(s, 'c', 'a', 'cat', 0);
    expect(s.phase).toBe('finished');
    expect(s.winnerIds).toEqual(['c']);
  });
  it('timeouts move the turn on, and the game ends in a draw after MAX_TURNS', () => {
    let s = playing();
    for (let i = 0; i < MAX_TURNS; i++) s = timeout(s, 0);
    expect(s.phase).toBe('finished');
    expect(s.winnerIds).toHaveLength(3);
  });
});

describe('privacy', () => {
  it('never shows other players\' hidden items', () => {
    const v = viewFor(playing(), 'a');
    expect(v.players.find((p) => p.id === 'a')!.itemId).toBe('cat');
    expect(v.players.find((p) => p.id === 'b')!.itemId).toBeNull();
    expect(JSON.stringify(v)).not.toContain('"car"');
  });
  it('reveals an item once its box is opened', () => {
    const s = guess(askQuestion(playing(), 'a', 'q_metal', 0), 'a', 'b', 'car', 0);
    expect(viewFor(s, 'c').players.find((p) => p.id === 'b')!.itemId).toBe('car');
  });
});

describe('new round', () => {
  it('returns everyone to the lobby with empty boxes', () => {
    const s = resetToLobby(playing(), 'a');
    expect(s.phase).toBe('lobby');
    expect(s.players.every((p) => !p.itemId && !p.eliminated)).toBe(true);
  });
});

describe('statistics', () => {
  const finished = () => {
    let s = askQuestion(playing(), 'a', 'q_metal', 0);
    s = guess(s, 'a', 'b', 'car', 0);
    s = askQuestion(s, 'c', 'q_animal', 0);
    return guess(s, 'c', 'a', 'cat', 0);
  };
  it('ranks players by how long their box stayed closed', () => {
    const rows = gameStats(finished());
    expect(rows.map((r) => [r.id, r.rank])).toEqual([['c', 1], ['a', 2], ['b', 3]]);
    expect(rows[0]).toMatchObject({ won: true, correctGuesses: 1, questionsAsked: 1, points: 11 });
    expect(rows[2].revealedBy).toBe('a');
  });
  it('keeps running totals across games in the same room', () => {
    const one = finished();
    expect(one.series.gamesPlayed).toBe(1);
    let s = resetToLobby(one, 'a');
    expect(s.series.gamesPlayed).toBe(1);
    s = startGame(s, 'a', 0);
    s.players.forEach((p, i) => (s = hideItem(s, p.id, ['cat', 'car', 'spoon'][i], 0)));
    s = askQuestion(s, 'a', 'q_metal', 0);
    s = guess(s, 'a', 'b', 'car', 0);
    s = askQuestion(s, 'c', 'q_animal', 0);
    s = guess(s, 'c', 'a', 'cat', 0);
    expect(s.series.gamesPlayed).toBe(2);
    const board = leaderboard(s.series);
    expect(board[0]).toMatchObject({ id: 'c', wins: 2, games: 2, points: 22 });
  });
});
