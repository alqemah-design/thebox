import { describe, expect, it } from 'vitest';
import {
  GameError, addPlayer, kick, leave, setConnected, OFFLINE_TURN_MS, askQuestion, createGame, currentPlayer, finishHiding, guess, hideItem,
  everyoneReady, resetToLobby, setReady, skipGuess, setMode, MYSTERY_ID, viewFor as view, startGame, timeout, viewFor,
  setAvatar, setTimings, TIMINGS,
} from '../src/shared/gameEngine';
import { gameStats, leaderboard } from '../src/shared/stats';
import { ITEMS_BY_ID } from '../src/shared/content';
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
  it('after the answers show, guessing and passing wait for the reading pause', () => {
    setTimings({ revealMs: 5_000 });
    try {
      const s = askQuestion(playing(), 'a', 'q_metal', 1_000);
      expect(s.phase).toBe('guessing');
      expect(s.guessFrom).toBe(6_000);
      expect(s.deadline).toBe(6_000 + TIMINGS.guessMs);
      expect(() => skipGuess(s, 'a', 5_999)).toThrow(GameError);
      expect(() => guess(s, 'a', 'b', 'car', 2_000)).toThrow(GameError);
      expect(skipGuess(s, 'a', 6_000).phase).toBe('asking');
      expect(guess(s, 'a', 'b', 'car', 6_000).players.find((p) => p.id === 'b')!.eliminated).toBe(true);
    } finally {
      setTimings({ revealMs: 0 });
    }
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
  it('timeouts move the turn on, and the game ends in a draw after maxTurns', () => {
    let s = playing();
    expect(s.maxTurns).toBe(20);
    for (let i = 0; i < s.maxTurns; i++) s = timeout(s, 0);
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
    // Points: win 30 + a box opened 10 + «نعم» from the cat to their question 2.
    expect(rows[0]).toMatchObject({ won: true, correctGuesses: 1, questionsAsked: 1, questionPoints: 2, points: 42 });
    // a: a box opened 10 + their question: the car «نعم» 2, the spoon «أحياناً» 1 (their own box never counts).
    expect(rows[1]).toMatchObject({ id: 'a', questionPoints: 3, points: 13 });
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
    expect(board[0]).toMatchObject({ id: 'c', wins: 2, games: 2, points: 84 });
  });
});

describe('leaving, hosts and offline players', () => {
  it('a player who leaves mid-game is out, and the turn moves on', () => {
    const s = leave(playing(), 'a', 0);
    expect(s.players.find((p) => p.id === 'a')).toMatchObject({ eliminated: true, left: true });
    expect(currentPlayer(s).id).toBe('b');
    expect(s.hostId).toBe('b');
  });
  it('the last player left wins; the leaver is ranked last', () => {
    let s = leave(playing(), 'b', 0);
    s = leave(s, 'c', 0);
    expect(s.phase).toBe('finished');
    expect(s.winnerIds).toEqual(['a']);
    expect(gameStats(s).at(-1)!.left).toBe(true);
  });
  it('leaving while hiding drops the player; too few players goes back to the lobby', () => {
    let s = addPlayer(createGame('X', P('a')), P('b'));
    s = startGame(s, 'a', 0);
    s = leave(s, 'b', 0);
    expect(s.phase).toBe('lobby');
    expect(s.players.map((p) => p.id)).toEqual(['a']);
  });
  it('offline players are not dealt in, and an offline turn is cut short', () => {
    let s = addPlayer(addPlayer(addPlayer(createGame('X', P('a')), P('b')), P('c')), P('d'));
    s = setConnected(s, 'd', false);
    s = startGame(s, 'a', 0);
    expect(s.players.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    s.players.forEach((p, i) => (s = hideItem(s, p.id, ['cat', 'car', 'spoon'][i], 0)));
    s = setConnected(s, 'a', false, 1000);
    expect(s.deadline).toBe(1000 + OFFLINE_TURN_MS);
  });
  it('the host can remove players in the lobby only', () => {
    const s = addPlayer(createGame('X', P('a')), P('b'));
    expect(kick(s, 'a', 'b').players).toHaveLength(1);
    expect(() => kick(s, 'b', 'a')).toThrow(GameError);
  });
  it('names are cleaned and made unique; unknown avatars are replaced', () => {
    let s = createGame('X', { id: 'a', name: 'فهد', avatar: '🦁' });
    s = addPlayer(s, { id: 'b', name: ' فهد ', avatar: '<b>' });
    s = addPlayer(s, { id: 'c', name: '\u202Eفهد\u0000', avatar: '🐼' });
    expect(s.players.map((p) => p.name)).toEqual(['فهد', 'فهد 2', 'فهد 3']);
    expect(s.players[1].avatar).toBe('box13'); // unknown → the first free avatar in the picker's order (box01 is the host's)
  });
  it('turn limit grows with the number of players', () => {
    let s = createGame('X', P('a'));
    for (const id of ['b', 'c', 'd', 'e', 'f', 'g', 'h']) s = addPlayer(s, P(id));
    s = startGame(s, 'a', 0);
    s.players.forEach((p) => (s = hideItem(s, p.id, 'cat', 0)));
    expect(s.maxTurns).toBe(48);
  });
});

describe('challenge mode: one shared box', () => {
  const challenge = () => {
    let s = addPlayer(addPlayer(createGame('X', P('a')), P('b')), P('c'));
    s = setMode(s, 'a', 'challenge');
    // rng 0 → first item in the pool (cat)
    return startGame(s, 'a', 0, { rng: () => 0 });
  };
  it('only the host picks the mode, in the lobby', () => {
    const s = addPlayer(createGame('X', P('a')), P('b'));
    expect(() => setMode(s, 'b', 'challenge')).toThrow(GameError);
    expect(setMode(s, 'a', 'challenge').mode).toBe('challenge');
  });
  it('skips hiding: a random item goes in the box and play starts', () => {
    const s = challenge();
    expect(s.phase).toBe('asking');
    expect(s.mysteryItemId).toBe('cat');
    expect(s.players.every((p) => p.itemId === null)).toBe(true);
  });
  it('hard items are only used when allowed', () => {
    let s = addPlayer(createGame('X', P('a')), P('b'));
    s = setMode(s, 'a', 'challenge');
    for (let i = 0; i < 50; i++) {
      const g = startGame(s, 'a', 0, { rng: () => i / 50 });
      expect(ITEMS_BY_ID.get(g.mysteryItemId!)!.hard).toBeFalsy();
    }
  });
  it('the box answers each question; players never see the item until the end', () => {
    const s = askQuestion(challenge(), 'a', 'q_animal', 0);
    expect(s.asked[0].answers).toEqual({ [MYSTERY_ID]: 'yes' });
    expect(view(s, 'b').mysteryItemId).toBeNull();
    expect(JSON.stringify(view(s, 'b'))).not.toContain('"cat"');
  });
  it('turns go in order; a wrong guess loses the next turn', () => {
    let s = askQuestion(challenge(), 'a', 'q_animal', 0);
    s = guess(s, 'a', MYSTERY_ID, 'dog', 0); // wrong
    expect(s.phase).toBe('asking');
    expect(currentPlayer(s).id).toBe('b');
    s = skipGuess(askQuestion(s, 'b', 'q_pet', 0), 'b', 0);
    s = skipGuess(askQuestion(s, 'c', 'q_fur', 0), 'c', 0);
    expect(currentPlayer(s).id).toBe('b'); // a skipped
  });
  it('the first correct guess wins and reveals the box', () => {
    let s = askQuestion(challenge(), 'a', 'q_animal', 0);
    s = skipGuess(s, 'a', 0);
    s = guess(askQuestion(s, 'b', 'q_pet', 0), 'b', MYSTERY_ID, 'cat', 0);
    expect(s.phase).toBe('finished');
    expect(s.winnerIds).toEqual(['b']);
    expect(view(s, 'a').mysteryItemId).toBe('cat');
    const rows = gameStats(s);
    // win 30 + the box opened 10 + «نعم» to «أليف؟» 2
    expect(rows[0]).toMatchObject({ id: 'b', won: true, rank: 1, points: 42 });
  });
  it('if nobody guesses in time, the box wins (no winner)', () => {
    let s = challenge();
    for (let i = 0; i < s.maxTurns; i++) s = timeout(s, 0);
    expect(s.phase).toBe('finished');
    expect(s.winnerIds).toEqual([]);
  });
  it('a new round keeps the mode', () => {
    let s = askQuestion(challenge(), 'a', 'q_animal', 0);
    s = guess(s, 'a', MYSTERY_ID, 'cat', 0);
    expect(resetToLobby(s, 'a').mode).toBe('challenge');
  });
});

describe('each player has their own avatar in a room', () => {
  const A = (id: string, avatar: string) => ({ id, name: id, avatar });
  it('a taken avatar is replaced by a free one on joining', () => {
    let s = createGame('X', A('a', 'box03'));
    s = addPlayer(s, A('b', 'box03'));
    s = addPlayer(s, A('c', 'box03'));
    const avatars = s.players.map((p) => p.avatar);
    expect(avatars[0]).toBe('box03');
    expect(new Set(avatars).size).toBe(3);
  });
  it('12 players asking for the same avatar all get different ones', () => {
    let s = createGame('X', A('p0', 'box01'));
    for (let i = 1; i < 12; i++) s = addPlayer(s, A(`p${i}`, 'box01'));
    expect(new Set(s.players.map((p) => p.avatar)).size).toBe(12);
  });
  it('changing to a taken avatar is refused; a free one is allowed; leaving frees it', () => {
    let s = createGame('X', A('a', 'box01'));
    s = addPlayer(s, A('b', 'box02'));
    expect(() => setAvatar(s, 'b', 'box01')).toThrow('مأخوذة');
    expect(() => setAvatar(s, 'b', 'nope')).toThrow();
    s = setAvatar(s, 'b', 'box05');
    expect(s.players[1].avatar).toBe('box05');
    s = leave(s, 'a', 0);
    s = setAvatar(s, 'b', 'box01');
    expect(s.players[0].avatar).toBe('box01');
  });
});
