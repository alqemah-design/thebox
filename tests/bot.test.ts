import { describe, expect, it } from 'vitest';
import {
  BOT_AVATAR, GameError, MYSTERY_ID, TIMINGS, addBot, addPlayer, askQuestion, botBlocked, createGame, currentPlayer, ensureHost, guess, hideItem,
  humans, kick, leave, resetToLobby, setConnected, setMode, setSection, skipGuess, startGame, timeout, viewFor,
} from '../src/shared/gameEngine';
import { BOT_ASK_MS, BOT_GUESS_MS, botAct, botDue, botGuess, botQuestion, botTargets } from '../src/shared/bot';
import { ITEMS_BY_ID, answerFor, enabledItems, enabledQuestions } from '../src/shared/content';
import type { GameState } from '../src/shared/types';

const P = (id: string) => ({ id, name: id, avatar: '🙂' });
/** A fixed sequence of "random" numbers, repeated. */
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

/** Host «a» and one computer player, both hidden, «a» to play. */
function soloWithBot(item = 'cat', rng = seq(0)): GameState {
  let s = addBot(createGame('ABCD', P('a')), 'a', 'r1');
  s = startGame(s, 'a', 0, { rng });
  return hideItem(s, 'a', item, 0);
}

describe('adding the computer player', () => {
  it('the host adds up to two, named «الروبوت» and «الروبوت ٢», always ready and online', () => {
    let s = addBot(createGame('X', P('a')), 'a', 'r1');
    s = addBot(s, 'a', 'r2');
    const bots = s.players.filter((p) => p.bot);
    expect(bots.map((p) => p.name)).toEqual(['الروبوت', 'الروبوت ٢']);
    expect(bots.every((p) => p.avatar === BOT_AVATAR && p.ready && p.connected)).toBe(true);
    expect(() => addBot(s, 'a', 'r3')).toThrow(/لا يزيد/);
  });
  it('only the host, only in the lobby, never in free play', () => {
    const s = addPlayer(createGame('X', P('a')), P('b'));
    expect(() => addBot(s, 'b', 'r1')).toThrow(/المضيف/);
    expect(() => addBot(setSection(s, 'a', 'free'), 'a', 'r1')).toThrow(/اللعب الحر/);
    const started = startGame(s, 'a', 0);
    expect(() => addBot(started, 'a', 'r1')).toThrow(GameError);
  });
  it('plays only while the people are fewer than 4: a 4th person takes its place', () => {
    let s = addBot(addPlayer(addPlayer(createGame('X', P('a')), P('b')), P('c')), 'a', 'r1');
    expect(s.players).toHaveLength(4);
    s = addPlayer(s, P('d'));
    expect(s.players.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(botBlocked(s)).toMatch(/أقل من 4/);
  });
  it('switching to free play sends the computer players away', () => {
    const s = setSection(addBot(createGame('X', P('a')), 'a', 'r1'), 'a', 'free');
    expect(s.players.some((p) => p.bot)).toBe(false);
  });
  it('is removed with ✕ like anyone, and never becomes the host', () => {
    let s = addBot(addPlayer(createGame('X', P('a')), P('b')), 'a', 'r1');
    expect(kick(s, 'a', 'r1').players.some((p) => p.bot)).toBe(false);
    s = setConnected(s, 'a', false);
    expect(ensureHost(s).hostId).toBe('b');
    s = leave(s, 'b', 0);
    expect(ensureHost(s).hostId).not.toBe('r1');
  });
  it('stays for the next round, ready', () => {
    let s = soloWithBot();
    s = { ...s, phase: 'finished' };
    const lobby = resetToLobby(s, 'a');
    expect(lobby.players.find((p) => p.bot)?.ready).toBe(true);
    expect(humans(lobby)).toHaveLength(1);
  });
});

describe('playing', () => {
  it('hides a thing of the section as soon as the round starts', () => {
    const s = startGame(addBot(createGame('X', P('a')), 'a', 'r1'), 'a', 0, { rng: seq(0.5) });
    const bot = s.players.find((p) => p.bot)!;
    expect(s.phase).toBe('hiding');
    expect(ITEMS_BY_ID.get(bot.itemId!)?.section ?? 'general').toBe('general');
    // The person hides too: play starts.
    expect(hideItem(s, 'a', 'cat', 0).phase).toBe('asking');
  });
  it('hides no 🔥 hard thing unless the room may use them', () => {
    for (let i = 0; i < 20; i++) {
      const s = startGame(addBot(createGame('X', P('a')), 'a', 'r1'), 'a', 0, { rng: seq(i / 20) });
      expect(ITEMS_BY_ID.get(s.players[1].itemId!)?.hard).toBeFalsy();
    }
  });
  it('a solo player against it: plays at its own pace, before the timer', () => {
    let s = soloWithBot();
    s = skipGuess(askQuestion(s, 'a', 'q_metal', 0), 'a', TIMINGS.revealMs);
    expect(currentPlayer(s).bot).toBe(true);
    const due = botDue(s)!;
    expect(due).toBe(TIMINGS.revealMs + BOT_ASK_MS);
    expect(due).toBeLessThan(s.deadline!);
    s = botAct(s, due, seq(0));
    expect(s.phase).toBe('guessing');
    expect(s.asked).toHaveLength(2);
    expect(s.asked[1].askerId).toBe('r1');
    // It waits for the reading pause like everyone, then guesses or passes.
    expect(botDue(s)).toBe(s.guessFrom! + BOT_GUESS_MS);
    expect(botAct(s, s.guessFrom! - 1, seq(0))).toBe(s);
    const after = botAct(s, botDue(s)!, seq(0.99));
    expect(currentPlayer(after).id).toBe('a');
  });
  it('is not its turn: does nothing', () => {
    const s = soloWithBot();
    expect(botDue(s)).toBeNull();
    expect(botAct(s, 0)).toBe(s);
  });
  it('asks a question that splits the things still possible, never one already asked', () => {
    let s = soloWithBot('cat');
    s = skipGuess(askQuestion(s, 'a', 'q_animal', 0), 'a', TIMINGS.revealMs);
    const asked = new Set(['animal']);
    for (let i = 0; i < 10; i++) {
      const q = botQuestion(s, 'r1', seq(i / 10))!;
      expect(asked.has(q.attr)).toBe(false);
      // It tells it something: not every remaining thing answers the same.
      const left = botTargets(s, 'r1')[0].candidates;
      expect(new Set(left.map((c) => answerFor(c, q.attr))).size).toBeGreaterThan(1);
    }
  });
  it('keeps only the things that fit every answer it saw', () => {
    let s = soloWithBot('cat');
    s = skipGuess(askQuestion(s, 'a', 'q_animal', 0), 'a', TIMINGS.revealMs);
    const left = botTargets(s, 'r1')[0].candidates;
    expect(left.length).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(enabledItems().length);
    expect(enabledQuestions().length).toBeGreaterThan(0);
    expect(left.every((c) => answerFor(c, 'animal') === 'yes')).toBe(true);
    expect(left.some((c) => c.id === 'cat')).toBe(true);
  });
  it('does not see answers hidden with 🙈, nor the other boxes', () => {
    let s = soloWithBot('cat');
    s = { ...s, players: s.players.map((p) => (p.id === 'a' ? { ...p, shield: 1 } : p)) };
    // The bot's own question is the one that is masked (asked by someone other than «a»).
    s = skipGuess(askQuestion(s, 'a', 'q_animal', 0), 'a', TIMINGS.revealMs);
    s = askQuestion(s, 'r1', 'q_metal', 10_000);
    expect(viewFor(s, 'r1').asked[1].answers.a).toBe('masked');
    // The masked answer tells it nothing: the same things fit as before that question.
    const before = botTargets({ ...s, asked: s.asked.slice(0, 1) }, 'r1')[0].candidates.length;
    expect(botTargets(s, 'r1')[0].candidates).toHaveLength(before);
  });
  it('guesses once one thing is left, and never a thing already guessed wrong', () => {
    const s = soloWithBot('cat');
    const cat = ITEMS_BY_ID.get('cat')!;
    // Ask every question about «a»'s box: only things answering exactly like the cat remain.
    let t = s;
    const qs = enabledQuestions().slice(0, 200);
    t = { ...t, asked: qs.map((q, i) => ({ turn: i + 1, askerId: 'r1', questionId: q.id, text: q.text, answers: { a: answerFor(cat, q.attr) } })) };
    const left = botTargets(t, 'r1')[0].candidates;
    expect(left.map((c) => c.id)).toContain('cat');
    if (left.length === 1) expect(botGuess(t, 'r1', seq(0))).toEqual({ targetId: 'a', itemId: 'cat' });
    const wrong = { ...t, guesses: [{ turn: 1, guesserId: 'r1', targetId: 'a', itemId: 'cat', correct: false }] };
    expect(botTargets(wrong, 'r1')[0].candidates.some((c) => c.id === 'cat')).toBe(false);
  });
  it('always keeps the answers to its own questions, and about half of the others’', () => {
    const s = soloWithBot('cat');
    const cat = ITEMS_BY_ID.get('cat')!;
    const qs = enabledQuestions().slice(0, 60);
    const mine = { ...s, asked: qs.map((q, i) => ({ turn: i + 1, askerId: 'r1', questionId: q.id, text: q.text, answers: { a: answerFor(cat, q.attr) } })) };
    const theirs = { ...mine, asked: mine.asked.map((a) => ({ ...a, askerId: 'a' })) };
    const fit = (st: GameState) => botTargets(st, 'r1')[0].candidates.length;
    expect(fit(mine)).toBeLessThan(fit(theirs));
    // Never loses the real thing: forgetting only leaves more possibilities.
    expect(botTargets(theirs, 'r1')[0].candidates.some((c) => c.id === 'cat')).toBe(true);
  });
  it('with many things left it passes instead of guessing blindly', () => {
    let s = soloWithBot('cat');
    s = skipGuess(askQuestion(s, 'a', 'q_animal', 0), 'a', TIMINGS.revealMs);
    expect(botGuess(s, 'r1', seq(0))).toBeNull();
  });
  it('does not guess a 🔒 locked box', () => {
    const s = soloWithBot('cat');
    const locked = { ...s, players: s.players.map((p) => (p.id === 'a' ? { ...p, locked: true } : p)) };
    expect(botTargets(locked, 'r1')[0].guessable).toBe(false);
    expect(botGuess(locked, 'r1', seq(0))).toBeNull();
  });
  it('plays «تحدي الصندوق الواحد»: works on the shared box', () => {
    let s = setMode(addBot(createGame('X', P('a')), 'a', 'r1'), 'a', 'challenge');
    s = startGame(s, 'a', 0, { forceItemId: 'cat' });
    s = skipGuess(askQuestion(s, 'a', 'q_animal', 0), 'a', TIMINGS.revealMs);
    expect(botTargets(s, 'r1').map((t) => t.id)).toEqual([MYSTERY_ID]);
    const next = botAct(s, botDue(s)!, seq(0));
    expect(next.asked[1].answers[MYSTERY_ID]).toBeDefined();
  });
  it('a whole game against two computer players always ends', () => {
    let s = addBot(addBot(createGame('X', P('a')), 'a', 'r1'), 'a', 'r2');
    s = hideItem(startGame(s, 'a', 0, { rng: seq(0.1, 0.7) }), 'a', 'cat', 0);
    let now = 0;
    for (let step = 0; step < 2000 && s.phase !== 'finished'; step++) {
      const due = botDue(s);
      if (due !== null) {
        now = Math.max(now, due);
        s = botAct(s, now, seq(0.3, 0.6, 0.1));
      } else {
        // The person lets every timer run out.
        now = s.deadline!;
        s = timeout(s, now);
      }
    }
    expect(s.phase).toBe('finished');
  });
  it('a person who guesses right against it wins', () => {
    const s = soloWithBot('cat', seq(0));
    const botItem = s.players.find((p) => p.bot)!.itemId!;
    const after = guess(askQuestion(s, 'a', 'q_animal', 0), 'a', 'r1', botItem, TIMINGS.revealMs);
    expect(after.phase).toBe('finished');
    expect(after.winnerIds).toEqual(['a']);
  });
});
