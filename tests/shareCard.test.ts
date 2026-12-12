import { describe, expect, it } from 'vitest';
import { CARD_H, CARD_W, cardImages, countOf, drawShareCard, fitText, shareCardData, type Ctx, type ShareCardData } from '../client/src/shareCard';
import type { PublicState } from '../src/shared/types';

/** A 2D context that records the text it draws. Each character is half the font size wide. */
function recorder(width = CARD_W, height = CARD_H) {
  const texts: { text: string; x: number; y: number; size: number; align: string; maxWidth?: number; width: number }[] = [];
  const state = { font: '10px x', textAlign: 'start' };
  const size = () => Number(/(\d+)px/.exec(state.font)?.[1] ?? 10);
  const noop = () => {};
  const gradient = { addColorStop: noop };
  const ctx = {
    canvas: { width, height },
    get font() { return state.font; }, set font(v: string) { state.font = v; },
    get textAlign() { return state.textAlign; }, set textAlign(v: string) { state.textAlign = v; },
    fillStyle: '', strokeStyle: '', lineWidth: 1, textBaseline: '', direction: '', globalAlpha: 1, shadowColor: '', shadowBlur: 0,
    save: noop, restore: noop, beginPath: noop, closePath: noop, arc: noop, moveTo: noop, lineTo: noop, arcTo: noop, fill: noop, stroke: noop, clip: noop, fillRect: noop, drawImage: noop,
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    measureText: (t: string) => ({ width: [...t].length * size() * 0.5 }),
    fillText: (t: string, x: number, y: number, maxWidth?: number) => {
      texts.push({ text: t, x, y, size: size(), align: state.textAlign, maxWidth, width: [...t].length * size() * 0.5 });
    },
  };
  return { ctx: ctx as unknown as Ctx, texts, canvas: ctx.canvas };
}

/** Every text stays inside the picture, and inside its own limit. */
function inside(texts: ReturnType<typeof recorder>['texts']) {
  return texts.every((t) => {
    const left = t.align === 'center' ? t.x - t.width / 2 : t.align === 'right' ? t.x - t.width : t.x;
    const fits = left >= 0 && left + t.width <= CARD_W && t.y >= 0 && t.y <= CARD_H;
    return fits && (t.maxWidth === undefined || t.width <= t.maxWidth + 0.01);
  });
}

const player = (id: string, name: string, extra: Partial<PublicState['players'][number]> = {}) =>
  ({ id, name, avatar: 'box0' + (id.charCodeAt(0) % 9 + 1), itemId: null, eliminated: false, skipNext: false, connected: true, ready: true, ...extra }) as PublicState['players'][number];

function state(over: Partial<PublicState>): PublicState {
  return {
    code: 'QWXZ', phase: 'finished', mode: 'classic', hostId: 'a', you: 'b', players: [], asked: [], guesses: [], winnerIds: [],
    turnIndex: 0, turnNumber: 9, maxTurns: 20, series: { gamesPlayed: 1, totals: {} }, ...over,
  } as unknown as PublicState;
}

const thing = (p: { itemId: string | null }) => (p.itemId ? { icon: '🥄', name: p.itemId } : null);

function draw(d: ShareCardData) {
  const r = recorder();
  drawShareCard(r.ctx, d, {});
  return r;
}

describe('share card (صورة النتيجة)', () => {
  it('one winner: hid «…», nobody opened the box in N turns, the next places, never the room code', () => {
    const s = state({
      players: [player('a', 'نورة', { itemId: 'ملعقة' }), player('b', 'فهد', { itemId: 'قلم' }), player('c', 'سارة', { itemId: 'مفتاح' }), player('d', 'خالد', { itemId: 'كوب' })],
      winnerIds: ['a'],
      guesses: [
        { turn: 3, guesserId: 'a', targetId: 'b', itemId: 'قلم', correct: true },
        { turn: 6, guesserId: 'a', targetId: 'c', itemId: 'مفتاح', correct: true },
        { turn: 8, guesserId: 'b', targetId: 'd', itemId: 'كوب', correct: true },
      ] as PublicState['guesses'],
    });
    const d = shareCardData(s, thing);
    expect(d.heroes.map((h) => h.name)).toEqual(['نورة']);
    expect(d.heroes[0].chest).toBe(1);
    expect(d.line1).toBe('خبّى «ملعقة»');
    expect(d.line2).toBe('وما أحد كشف صندوقه في 9 أدوار');
    expect(d.others.map((o) => [o.name, o.place])).toEqual([['خالد', 'الثاني'], ['سارة', 'الثالث'], ['فهد', 'الرابع']]);
    expect(d.dare).toBe('تقدرون تهزمونه؟');
    const r = draw(d);
    expect([r.canvas.width, r.canvas.height]).toEqual([1080, 1920]);
    expect(inside(r.texts)).toBe(true);
    expect(r.texts.some((t) => t.text.includes('QWXZ'))).toBe(false);
    expect(r.texts.map((t) => t.text)).toEqual(expect.arrayContaining(['نورة', 'albox.fun', 'العبوها من الجوال، بدون تحميل', '⭐ نجم السهرة', 'لعبة الصندوق']));
  });

  it('a very long name is made smaller, then cut with «…», and stays inside the picture', () => {
    const long = 'عبدالرحمن بن عبدالعزيز بن محمد آل سعود الكبير جداً جداً جداً جداً';
    const s = state({ players: [player('a', long, { itemId: 'ملعقة' }), player('b', long + ' الثاني', { itemId: 'قلم' })], winnerIds: ['a'] });
    const r = draw(shareCardData(s, thing));
    expect(inside(r.texts)).toBe(true);
    const name = r.texts.find((t) => t.text.startsWith('عبدالرحمن') && t.size >= 64);
    expect(name?.text.endsWith('…')).toBe(true);
    expect(name!.width).toBeLessThanOrEqual(960);
    // The small card of the second player is cut too.
    expect(r.texts.filter((t) => t.text.startsWith('عبدالرحمن')).every((t) => t.text.endsWith('…'))).toBe(true);
  });

  it('fitText: shrinks first, cuts only below the smallest size', () => {
    const { ctx } = recorder();
    expect(fitText(ctx, 'abcdefghij', 400, 80, 40)).toEqual({ text: 'abcdefghij', size: 80 });
    expect(fitText(ctx, 'abcdefghij', 300, 80, 40).size).toBe(60);
    const cut = fitText(ctx, 'abcdefghijklmnopqrstuvwxyz', 300, 80, 40);
    expect(cut.size).toBe(40);
    expect(cut.text.endsWith('…')).toBe(true);
    expect([...cut.text].length * 20).toBeLessThanOrEqual(300);
  });

  it('a draw between two winners: both shown, plural sentences and «تهزمونهم؟»', () => {
    const s = state({
      players: [player('a', 'نورة', { itemId: 'ملعقة' }), player('b', 'فهد', { itemId: 'قلم' }), player('c', 'سارة', { itemId: 'مفتاح' })],
      winnerIds: ['a', 'b'],
      turnNumber: 12,
      guesses: [{ turn: 5, guesserId: 'a', targetId: 'c', itemId: 'مفتاح', correct: true }] as PublicState['guesses'],
    });
    const d = shareCardData(s, thing);
    expect(d.heroes.map((h) => h.name)).toEqual(['نورة', 'فهد']);
    expect(d.line1).toBe('خبّوا «ملعقة» و«قلم»');
    expect(d.line2).toBe('وما أحد كشف صناديقهم في 12 دوراً');
    expect(d.dare).toBe('تقدرون تهزمونهم؟');
    expect(d.others.map((o) => o.name)).toEqual(['سارة']);
    const r = draw(d);
    expect(inside(r.texts)).toBe(true);
    expect(r.texts.some((t) => t.text === 'نورة وفهد')).toBe(true);
  });

  it('harmony: the star has the most points, «فكّروا مثل بعض في N صناديق»', () => {
    const keys = [
      { a: 'x', b: 'x', c: 'y' },
      { a: 'm', b: 'n', c: 'm' },
      { a: 'p', b: 'q', c: 'r' },
      { a: 'k', b: 'k', c: 'k' },
    ];
    const s = state({
      mode: 'harmony',
      players: [player('a', 'نورة'), player('b', 'فهد'), player('c', 'سارة')],
      winnerIds: ['a'],
      harmony: { categories: ['أكلة', 'لون', 'مدينة', 'سيارة'], box: 3, answers: { a: [], b: [], c: [] }, keys, sent: [] },
    });
    const d = shareCardData(s, thing);
    expect(d.mode).toBe('harmony');
    expect(d.heroes.map((h) => h.name)).toEqual(['نورة']);
    expect(d.line2).toBe('فكّروا مثل بعض في 3 صناديق');
    expect(d.others.map((o) => [o.name, o.place])).toEqual([['فهد', 'الثاني'], ['سارة', 'الثاني']]);
    const r = draw(d);
    expect([r.canvas.width, r.canvas.height]).toEqual([1080, 1920]);
    expect(inside(r.texts)).toBe(true);
  });

  it('the shared box won (challenge, nobody guessed): the box is the star', () => {
    const s = state({ mode: 'challenge', players: [player('a', 'نورة'), player('b', 'فهد')], winnerIds: [], turnNumber: 2 });
    const d = shareCardData(s, thing, { icon: '🐱', name: 'قطة' });
    expect(d.heroes).toEqual([]);
    expect(d.line1).toBe('كان فيه «قطة»');
    expect(d.line2).toBe('وما أحد خمّنه في دورين');
    expect(cardImages(d)).toContain('/chests/o08.webp');
    expect(inside(draw(d).texts)).toBe(true);
  });

  it('counts in Arabic', () => {
    expect(countOf(1, 'دور', 'دورين', 'أدوار', 'دوراً')).toBe('دور واحد');
    expect(countOf(7, 'صندوق', 'صندوقين', 'صناديق', 'صندوقاً')).toBe('7 صناديق');
    expect(countOf(15, 'صندوق', 'صندوقين', 'صناديق', 'صندوقاً')).toBe('15 صندوقاً');
  });

  it('only pictures from this site', () => {
    const s = state({ players: [player('a', 'نورة', { itemId: 'ملعقة' }), player('b', 'فهد')], winnerIds: ['a'] });
    expect(cardImages(shareCardData(s, thing)).every((u) => u.startsWith('/') && !u.startsWith('//'))).toBe(true);
  });
});
