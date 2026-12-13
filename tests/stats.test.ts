import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { Stats, dayKey, eventName, newRoomStats, onPhaseChange, periodStart } from '../src/worker/stats';
import { fakeD1 } from './helpers/fakeD1';

const MIGRATION = ['0006_stats.sql', '0007_cards.sql', '0009_content_review.sql', '0013_events.sql'].map((f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8')).join('\n');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// 30 Nov 2026, 09:00 in Riyadh (06:00 UTC).
const NOW = Date.UTC(2026, 10, 30, 6, 0, 0);

describe('days in Riyadh time', () => {
  it('counts the day from midnight in Riyadh', () => {
    expect(dayKey(Date.UTC(2026, 10, 29, 20, 59))).toBe('2026-11-29'); // 23:59 Riyadh
    expect(dayKey(Date.UTC(2026, 10, 29, 21, 0))).toBe('2026-11-30'); // 00:00 Riyadh
  });
  it('starts a period at midnight, today included', () => {
    expect(new Date(periodStart(NOW, 1)).toISOString()).toBe('2026-11-29T21:00:00.000Z');
    expect(new Date(periodStart(NOW, 7)).toISOString()).toBe('2026-11-23T21:00:00.000Z');
  });
});

describe('time in rounds', () => {
  it('adds a round when it reaches the results or goes back to the lobby', () => {
    const st = newRoomStats('r1', 0);
    st.gameStart = 1000;
    expect(onPhaseChange(st, 'lobby', 'hiding', 1500)).toBe(false);
    expect(onPhaseChange(st, 'hiding', 'asking', 2000)).toBe(false);
    expect(onPhaseChange(st, 'guessing', 'finished', 61_000)).toBe(true);
    expect(st).toMatchObject({ playMs: 60_000, finished: 1, gameStart: undefined });

    st.gameStart = 100_000;
    expect(onPhaseChange(st, 'asking', 'lobby', 130_000)).toBe(true);
    expect(st).toMatchObject({ playMs: 90_000, finished: 1 });
    // No round running: nothing to add.
    expect(onPhaseChange(st, 'asking', 'finished', 200_000)).toBe(false);
  });
});

describe('Stats', () => {
  let db: ReturnType<typeof fakeD1>;
  let stats: Stats;
  beforeEach(() => {
    db = fakeD1();
    db.exec(MIGRATION);
    stats = new Stats(db);
  });

  it('reports rooms, players, rounds and time, per day and in total', async () => {
    // Today: a room with 5 players and 2 rounds (20 min), a room nobody played, a room with a TV.
    const a = { ...newRoomStats('a', NOW - 2 * HOUR), players: 5, maxPlayers: 5, games: 2, finished: 2, playMs: 20 * 60_000, questions: 30 };
    const b = newRoomStats('b', NOW - HOUR);
    const c = { ...newRoomStats('c', NOW - 30 * 60_000), players: 3, maxPlayers: 3, games: 1, finished: 0, playMs: 10 * 60_000, screens: 1 };
    // Three days ago: one room with 8 players.
    const old = { ...newRoomStats('d', NOW - 3 * DAY), players: 8, maxPlayers: 8, games: 1, finished: 1, playMs: 15 * 60_000 };
    for (const [st, code] of [[a, 'AAAA'], [b, 'BBBB'], [c, 'CCCC'], [old, 'DDDD']] as const) await stats.saveRoom(code, st, st.createdAt + 1000);
    // Updating a room replaces its row (no double counting).
    await stats.saveRoom('AAAA', a, NOW, true);

    await stats.visit(NOW, true);
    await stats.visit(NOW, false);
    await stats.visit(NOW - 3 * DAY, true);

    const today = await stats.report(NOW, 1);
    expect(today.totals).toMatchObject({
      visitors: 2, newVisitors: 1, roomsCreated: 3, roomsPlayed: 2, games: 3, gamesFinished: 2,
      players: 8, playMs: 30 * 60_000, questions: 30, tvRooms: 1, biggestRoom: 5, avgPlayers: 4, avgPlayMs: 15 * 60_000, avgGames: 1.5,
    });
    expect(today.daily).toHaveLength(1);
    expect(today.daily[0]).toMatchObject({ day: '2026-11-30', visitors: 2, roomsCreated: 3, roomsPlayed: 2 });

    const week = await stats.report(NOW, 7);
    expect(week.totals).toMatchObject({ visitors: 3, roomsCreated: 4, roomsPlayed: 3, players: 16, biggestRoom: 8 });
    expect(week.daily.map((x) => x.day)).toEqual(['2026-11-30', '2026-11-27']);

    const all = await stats.report(NOW, 0);
    expect(all.totals.roomsCreated).toBe(4);

    // Power cards used, most used first.
    await stats.cardUsed('lock', NOW);
    await stats.cardUsed('lock', NOW);
    await stats.cardUsed('shield', NOW);
    await stats.cardUsed('silence', NOW - 3 * DAY);
    expect((await stats.report(NOW, 1)).cards).toEqual([{ card: 'lock', uses: 2 }, { card: 'shield', uses: 1 }]);
    expect((await stats.report(NOW, 7)).cards).toHaveLength(3);

    const rooms = await stats.recentRooms();
    expect(rooms.map((r) => r.code)).toEqual(['CCCC', 'BBBB', 'AAAA', 'DDDD']);
    expect(rooms.find((r) => r.code === 'AAAA')).toMatchObject({ endedAt: NOW, players: 5, games: 2, playMs: 20 * 60_000 });
    expect(rooms.find((r) => r.code === 'BBBB')?.endedAt).toBeNull();
  });

  it('reports zeros when nothing happened yet', async () => {
    const r = await stats.report(NOW, 7);
    expect(r.totals).toMatchObject({ visitors: 0, roomsCreated: 0, roomsPlayed: 0, avgPlayers: 0, avgPlayMs: 0 });
    expect(r.daily).toEqual([]);
  });

  it('counts sharing and guests opening rooms, only known names', async () => {
    expect(eventName('share_done', undefined)).toBe('share_done');
    expect(eventName('room_created_from', 'guest')).toBe('room_created:guest');
    expect(eventName('room_created_from', 'evil')).toBe('room_created:direct');
    expect(eventName('room_created:share', undefined)).toBe('room_created:share');
    expect(eventName('drop table', undefined)).toBeNull();
    for (const e of ['share_opened', 'share_done', 'share_done', 'guest_seen', 'guest_cta', 'room_created:guest'] as const) await stats.event(e, NOW);
    await stats.event('share_done', NOW - 10 * DAY); // outside the last 7 days
    const r = await stats.report(NOW, 7);
    expect(r.events).toMatchObject({ share_opened: 1, share_done: 2, guest_seen: 1, guest_cta: 1, 'room_created:guest': 1, 'room_created:share': 0, 'room_created:direct': 0 });
    expect((await stats.report(NOW, 0)).events.share_done).toBe(3);
  });

  it('keeps the questions it did not understand, grouped by spelling', async () => {
    await stats.logUnmatched('هل هو  مالح؟', 'q_salty', NOW);
    await stats.logUnmatched('هل هوَ مالح', undefined, NOW + 1000);
    await stats.logUnmatched('هل يطير بالليل', undefined, NOW + 2000);
    await stats.logUnmatched('؟', undefined, NOW); // nothing to keep
    let rows = await stats.listUnmatched('new');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ typed: 'هل هوَ مالح', count: 2, guessId: 'q_salty', status: 'new', firstAt: NOW, lastAt: NOW + 1000 });

    // The player picked a question after "not understood".
    await stats.unmatchedPicked('هل يطير بالليل', 'q_flies');
    rows = await stats.listUnmatched('new');
    expect(rows.find((r) => r.typed === 'هل يطير بالليل')?.pickedId).toBe('q_flies');

    // Added as a wording: off the list. Not understood again later: back on it.
    await stats.markAdded('هل يطير بالليل');
    expect((await stats.listUnmatched('new')).map((r) => r.typed)).toEqual(['هل هوَ مالح']);
    expect(await stats.unmatchedCounts()).toEqual({ new: 1, added: 1, dismissed: 0 });
    await stats.logUnmatched('هل يطير بالليل', undefined, NOW + 5000);
    expect((await stats.listUnmatched('new')).map((r) => r.typed)).toContain('هل يطير بالليل');

    // Dismissed stays dismissed, but still counts.
    const salty = (await stats.listUnmatched('new')).find((r) => r.typed === 'هل هوَ مالح')!;
    await stats.setUnmatchedStatus(salty.norm, 'dismissed');
    await stats.logUnmatched('هل هو مالح', undefined, NOW + 6000);
    expect((await stats.listUnmatched('dismissed'))[0]).toMatchObject({ count: 3 });
    expect((await stats.listUnmatched('all')).length).toBe(2);
  });

  it('cleans up old history and keeps the review list bounded', async () => {
    await stats.saveRoom('OLDD', newRoomStats('old', NOW - 500 * DAY), NOW - 500 * DAY);
    await stats.saveRoom('NEWW', newRoomStats('new', NOW - DAY), NOW - DAY);
    await stats.logUnmatched('سؤال قديم تم تجاهله', undefined, NOW - 100 * DAY);
    const old = (await stats.listUnmatched('new'))[0];
    await stats.setUnmatchedStatus(old.norm, 'dismissed');
    for (let i = 0; i < 2010; i++) await stats.logUnmatched(`سؤال رقم ${i}`, undefined, NOW + i);
    await stats.sweep(NOW + 3000);
    expect((await stats.recentRooms()).map((r) => r.code)).toEqual(['NEWW']);
    expect(await stats.unmatchedCounts()).toEqual({ new: 2000, added: 0, dismissed: 0 });
  });
});
