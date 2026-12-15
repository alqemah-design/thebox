import { describe, expect, it } from 'vitest';
import {
  GameError, TIMINGS, addBot, addPlayer, botBlocked, createGame, leave, mergeHarmony, nextHarmonyBox, resetToLobby, setConnected, setHarmonyCategory,
  setHarmonyCount, setMode, setSection, shuffleHarmony, spectatorView, startGame, timeout, viewFor, writeHarmony,
} from '../src/shared/gameEngine';
import { HARMONY_CATEGORIES, drawCategories, duoRating, harmonyGroups, harmonyKey, harmonyNorm, harmonyScores, harmonyTitles, pairPercent } from '../src/shared/harmony';
import { gameStats } from '../src/shared/stats';
import type { GameState } from '../src/shared/types';

const P = (id: string) => ({ id, name: id, avatar: '🙂' });
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

/** Host «a» with «b» and «c», in «صناديق التناغم» with the given categories. */
function lobby(categories = ['وجبة', 'لون', 'مدينة']): GameState {
  let s = addPlayer(addPlayer(createGame('ABCD', P('a')), P('b')), P('c'));
  s = setMode(s, 'a', 'harmony', { pool: categories, rng: seq(0) });
  return { ...s, harmony: { ...s.harmony!, categories } };
}

/** Everyone writes their answers for the open box. */
const box = (s: GameState, answers: Record<string, string>, now = 0) =>
  Object.entries(answers).reduce((x, [id, text]) => writeHarmony(x, id, text, now), s);

describe('matching answers', () => {
  it('the same thing however it is spelt', () => {
    expect(harmonyNorm('الهلال 💙')).toBe(harmonyNorm('هلال'));
    expect(harmonyNorm('نادي الهلال')).toBe(harmonyNorm('الهلال'));
    expect(harmonyNorm('كبسة')).toBe(harmonyNorm('الكبسه'));
    expect(harmonyNorm('أحمر!')).toBe(harmonyNorm('احمر'));
    expect(harmonyNorm('بيتزا')).not.toBe(harmonyNorm('برجر'));
    expect(harmonyKey('   ')).toBe('');
  });
  it('the names the game knows for one thing count as one («ميسي» = «ليونيل ميسي»)', () => {
    expect(harmonyKey('ميسي')).toBe(harmonyKey('ليونيل ميسي'));
    expect(harmonyKey('ميسي')).toBe('i:fb_messi');
  });
  it('groups the players who wrote the same thing, biggest first; nothing written matches nobody', () => {
    expect(harmonyGroups({ a: 't:x', b: 't:y', c: 't:x', d: '', e: '' })).toEqual([['a', 'c'], ['b']]);
  });
});

describe('scores and titles', () => {
  const h = { keys: [{ a: 't:1', b: 't:1', c: 't:1' }, { a: 't:2', b: 't:2', c: 't:3' }, { a: 't:4', b: 't:4', c: '' }] };
  const sc = harmonyScores(h, ['a', 'b', 'c']);
  it('a point for every other player who wrote the same, in every box', () => {
    expect(sc.points).toEqual({ a: 4, b: 4, c: 2 });
    expect(pairPercent(sc, 'a', 'b', 3)).toBe(100);
    expect(pairPercent(sc, 'b', 'c', 3)).toBe(33);
  });
  it('twins, the odd one out and the team spirit', () => {
    const t = harmonyTitles(sc, ['a', 'b', 'c']);
    expect(t.twins).toEqual([['a', 'b']]);
    expect(t.odd).toEqual(['c']);
    expect(t.spirit).toEqual(['a', 'b']);
  });
  it('no titles when nobody matched', () => {
    const t = harmonyTitles(harmonyScores({ keys: [{ a: 't:1', b: 't:2' }] }, ['a', 'b']), ['a', 'b']);
    expect(t).toEqual({ twins: [], odd: [], spirit: [] });
  });
});

describe('the lobby', () => {
  it('choosing the mode draws 10 categories, and sends the computer player away', () => {
    let s = addBot(addPlayer(createGame('X', P('a')), P('b')), 'a', 'r1');
    s = setMode(s, 'a', 'harmony');
    expect(s.harmony!.categories).toHaveLength(10);
    expect(new Set(s.harmony!.categories).size).toBe(10);
    expect(s.harmony!.categories.every((c) => HARMONY_CATEGORIES.includes(c))).toBe(true);
    expect(s.players.some((p) => p.bot)).toBe(false);
    expect(botBlocked(s)).toMatch(/التناغم/);
  });
  it('the host picks 5, 7 or 10 boxes; the categories already chosen stay', () => {
    let s = setMode(addPlayer(createGame('X', P('a')), P('b')), 'a', 'harmony');
    s = setHarmonyCategory(s, 'a', 0, 'شيء أزرق');
    s = setHarmonyCount(s, 'a', 5);
    expect(s.harmony!.categories).toHaveLength(5);
    expect(s.harmony!.categories[0]).toBe('شيء أزرق');
    s = setHarmonyCount(s, 'a', 7);
    expect(s.harmony!.categories).toHaveLength(7);
    expect(s.harmony!.categories[0]).toBe('شيء أزرق');
    expect(() => setHarmonyCount(s, 'a', 6)).toThrow(GameError);
    expect(() => setHarmonyCount(s, 'b', 5)).toThrow(/المضيف/);
  });
  it('a new draw, and categories written by the host', () => {
    let s = lobby();
    s = shuffleHarmony(s, 'a', { pool: ['أ', 'ب', 'ج', 'د'], rng: seq(0) });
    expect(s.harmony!.categories).toEqual(['أ', 'ب', 'ج']);
    expect(() => setHarmonyCategory(s, 'a', 9, 'x')).toThrow(GameError);
    expect(() => setHarmonyCategory(s, 'a', 0, '  ')).toThrow(/اكتب/);
  });
  it('free play keeps the harmony mode', () => {
    const s = setSection(lobby(), 'a', 'free');
    expect(s.mode).toBe('harmony');
  });
  it('draws without repeats while the pool lasts', () => {
    expect(drawCategories(['x', 'y'], 4, seq(0))).toEqual(['x', 'y', 'x', 'y']);
  });
});

describe('writing, one box at a time', () => {
  it('starts with the first box open for 30 seconds', () => {
    const s = startGame(lobby(), 'a', 1000);
    expect(s.phase).toBe('writing');
    expect(s.harmony!.box).toBe(0);
    expect(s.deadline).toBe(1000 + TIMINGS.harmonyWriteMs);
    expect(s.harmony!.answers).toEqual({ a: ['', '', ''], b: ['', '', ''], c: ['', '', ''] });
  });
  it('moves on as soon as everyone has sent, without waiting for the timer', () => {
    let s = startGame(lobby(), 'a', 0);
    s = writeHarmony(s, 'a', 'كبسة', 5000);
    s = writeHarmony(s, 'b', 'الكبسه', 6000);
    expect(s.harmony!.box).toBe(0);
    expect(s.harmony!.sent).toEqual(['a', 'b']);
    s = writeHarmony(s, 'c', 'برجر', 7000);
    expect(s.harmony!.box).toBe(1);
    expect(s.harmony!.sent).toEqual([]);
    expect(s.deadline).toBe(7000 + TIMINGS.harmonyWriteMs);
    expect(s.harmony!.keys[0].a).toBe(s.harmony!.keys[0].b);
  });
  it('an answer may change until the box closes; an empty one is refused', () => {
    let s = startGame(lobby(), 'a', 0);
    s = writeHarmony(s, 'a', 'كبسة', 0);
    s = writeHarmony(s, 'a', 'مندي', 0);
    expect(s.harmony!.answers.a[0]).toBe('مندي');
    expect(() => writeHarmony(s, 'a', ' ', 0)).toThrow(/اكتب/);
    expect(() => writeHarmony(s, 'zz', 'x', 0)).toThrow(GameError);
  });
  it('the timer closes the box: whoever did not write has an empty box', () => {
    let s = startGame(lobby(), 'a', 0);
    s = writeHarmony(s, 'a', 'كبسة', 0);
    s = timeout(s, 30_000);
    expect(s.harmony!.box).toBe(1);
    expect(s.harmony!.answers.b[0]).toBe('');
    expect(s.harmony!.keys[0].b).toBe('');
  });
  it('nobody waits for a player who went offline or left', () => {
    let s = startGame(lobby(), 'a', 0);
    s = box(s, { a: 'كبسة', b: 'كبسة' });
    expect(s.harmony!.box).toBe(0);
    s = setConnected(s, 'c', false, 1000);
    expect(s.harmony!.box).toBe(1);
    s = writeHarmony(s, 'a', 'أحمر', 2000);
    s = leave(s, 'b', 3000);
    expect(s.harmony!.box).toBe(2);
  });
  it('the host leaving passes the role on, and the round goes on', () => {
    let s = startGame(lobby(), 'a', 0);
    s = leave(s, 'a', 0);
    expect(s.hostId).not.toBe('a');
    expect(s.phase).toBe('writing');
  });
});

describe('opening the boxes', () => {
  function written(): GameState {
    let s = startGame(lobby(), 'a', 0);
    s = box(s, { a: 'كبسة', b: 'الكبسه', c: 'برجر' });
    s = box(s, { a: 'أحمر', b: 'ازرق', c: 'أزرق' });
    return box(s, { a: 'الرياض', b: 'جدة', c: 'جده' }, 10_000);
  }
  it('after the last box, the boxes open one at a time', () => {
    const s = written();
    expect(s.phase).toBe('revealing');
    expect(s.harmony!.box).toBe(0);
    expect(s.deadline).toBe(10_000 + TIMINGS.harmonyShowMs);
  });
  it('nobody sees another player\'s answers before their box opens', () => {
    let s = startGame(lobby(), 'a', 0);
    s = writeHarmony(s, 'a', 'كبسة', 0);
    expect(viewFor(s, 'b').harmony!.answers.a).toEqual([null, null, null]);
    expect(viewFor(s, 'a').harmony!.answers.a[0]).toBe('كبسة');
    const r = written();
    const v = spectatorView(r).harmony!;
    expect(v.answers.a).toEqual(['كبسة', null, null]);
    expect(v.keys).toHaveLength(1);
  });
  it('the host opens the next box; only the host', () => {
    let s = written();
    expect(() => nextHarmonyBox(s, 'b', 0)).toThrow(/المضيف/);
    s = nextHarmonyBox(s, 'a', 11_000);
    expect(s.harmony!.box).toBe(1);
    expect(viewFor(s, 'c').harmony!.answers.a).toEqual(['كبسة', 'أحمر', null]);
  });
  it('the next box opens by itself after 15 seconds', () => {
    const s = timeout(written(), 25_000);
    expect(s.harmony!.box).toBe(1);
  });
  it('after the last box: the results, and the most points win', () => {
    let s = written();
    s = nextHarmonyBox(s, 'a', 0);
    s = nextHarmonyBox(s, 'a', 0);
    s = nextHarmonyBox(s, 'a', 0);
    expect(s.phase).toBe('finished');
    // a: kabsa with b (1). b: kabsa with a, blue with c, Jeddah with c (3). c: 2.
    expect(s.winnerIds).toEqual(['b']);
    const rows = gameStats(s);
    expect(rows.map((r) => [r.id, r.points])).toEqual([['b', 3], ['c', 2], ['a', 1]]);
    expect(s.series.totals.b.points).toBe(3);
    expect(s.series.totals.b.wins).toBe(1);
  });
  it('the host joins two answers that mean the same thing', () => {
    let s = written();
    expect(() => mergeHarmony(s, 'b', 0, 'a', 'c', 0)).toThrow(/المضيف/);
    expect(() => mergeHarmony(s, 'a', 2, 'a', 'c', 0)).toThrow(/لم يُفتح/);
    s = mergeHarmony(s, 'a', 0, 'a', 'c', 12_000);
    expect(new Set(Object.values(s.harmony!.keys[0])).size).toBe(1);
    expect(s.deadline).toBe(12_000 + TIMINGS.harmonyShowMs);
    expect(harmonyScores(s.harmony!, ['a', 'b', 'c']).points).toEqual({ a: 2, b: 4, c: 4 });
  });
  it('a new round: back to the lobby with new categories, as many boxes as before', () => {
    let s = written();
    s = timeout(timeout(timeout(s, 0), 0), 0);
    s = resetToLobby(s, 'a', { pool: ['س', 'ص', 'ع', 'ق'], rng: seq(0) });
    expect(s.phase).toBe('lobby');
    expect(s.mode).toBe('harmony');
    expect(s.harmony!.categories).toEqual(['س', 'ص', 'ع']);
    expect(s.harmony!.keys).toEqual([]);
  });
});

describe('the harmony pack name', () => {
  it('reads «🤝 صناديق التناغم», and sections keep their names', async () => {
    const { packLabel } = await import('../src/shared/sectionLabels');
    expect(packLabel('harmony')).toEqual({ icon: '🤝', title: 'صناديق التناغم' });
    expect(packLabel('artists')?.title).toBe('فنانين');
    expect(packLabel('nope')).toBeNull();
  });
});

describe('two players: a rating instead of titles', () => {
  it('a line for each share of matched boxes', () => {
    expect(duoRating(0).line).toBe('ولا تطابق! كل واحد في عالم');
    expect(duoRating(20).emoji).toBe('🌱');
    expect(duoRating(40).line).toContain('لا بأس به');
    expect(duoRating(50).emoji).toBe('😊');
    expect(duoRating(80).emoji).toBe('🔥');
    expect(duoRating(100).line).toContain('توأم روح');
  });
});
