// Statistics for the admin panel (visitors, rooms, players, time played) and the list of questions
// the game did not understand. Everything here is bookkeeping: a failure never affects the game.
import { normalizeArabic } from '../shared/arabicNormalize';

/** The subset of D1 used here (so unit tests can use Node's SQLite). */
export interface StatsDb {
  prepare(sql: string): {
    bind(...p: unknown[]): ReturnType<StatsDb['prepare']>;
    first<T>(): Promise<T | null>;
    all<T>(): Promise<{ results: T[] }>;
    run(): Promise<unknown>;
  };
}

/** Days are counted in Riyadh time (UTC+3, no daylight saving). */
const DAY_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function dayKey(t: number): string {
  return new Date(t + DAY_OFFSET_MS).toISOString().slice(0, 10);
}

/** Midnight (Riyadh) that starts the period of the last `days` days, today included. */
export function periodStart(now: number, days: number): number {
  const startOfToday = Math.floor((now + DAY_OFFSET_MS) / DAY_MS) * DAY_MS - DAY_OFFSET_MS;
  return startOfToday - (days - 1) * DAY_MS;
}

/** What a room keeps about itself (stored with the room, written to room_history). */
export interface RoomStats {
  id: string;
  createdAt: number;
  /** Players who joined (the creator included). Rejoining after a disconnect does not count. */
  players: number;
  /** Most players in one round. */
  maxPlayers: number;
  games: number;
  finished: number;
  /** Time spent in rounds, from the start to the results (or until the round was stopped). */
  playMs: number;
  questions: number;
  /** Most TV screens showing the room at once. */
  screens: number;
  /** Start of the round being played now. */
  gameStart?: number;
}

export function newRoomStats(id: string, now: number): RoomStats {
  return { id, createdAt: now, players: 1, maxPlayers: 0, games: 0, finished: 0, playMs: 0, questions: 0, screens: 0 };
}

const PLAYING = new Set(['hiding', 'asking', 'answering', 'guessing', 'judging', 'writing', 'revealing']);

/**
 * Account for a phase change: a round that ends (results, back to the lobby) adds its time.
 * Returns true when something changed that should be written.
 */
export function onPhaseChange(st: RoomStats, from: string | undefined, to: string, now: number): boolean {
  if (st.gameStart === undefined || !from || !PLAYING.has(from) || PLAYING.has(to)) return false;
  st.playMs += Math.max(0, now - st.gameStart);
  st.gameStart = undefined;
  if (to === 'finished') st.finished++;
  return true;
}

export interface UnmatchedRow {
  norm: string;
  typed: string;
  count: number;
  firstAt: number;
  lastAt: number;
  guessId: string | null;
  pickedId: string | null;
  status: 'new' | 'added' | 'dismissed';
}

export interface DayRow {
  day: string;
  visitors: number;
  newVisitors: number;
  roomsCreated: number;
  roomsPlayed: number;
  games: number;
  gamesFinished: number;
  players: number;
  playMs: number;
  questions: number;
  tvRooms: number;
}

/** Counted events from the players' devices (POST /api/event). */
export const EVENT_NAMES = ['share_opened', 'share_done', 'guest_seen', 'guest_cta', 'room_created:share', 'room_created:guest', 'room_created:direct'] as const;

/** The event's stored name, or null when the device sent something unknown. */
export function eventName(name: unknown, source: unknown): (typeof EVENT_NAMES)[number] | null {
  const key = name === 'room_created_from' ? `room_created:${['share', 'guest'].includes(String(source)) ? source : 'direct'}` : String(name);
  return (EVENT_NAMES as readonly string[]).includes(key) ? (key as (typeof EVENT_NAMES)[number]) : null;
}

export type TermKind = 'item' | 'question';
export type TermSource = 'hide' | 'guess' | 'free';

export class Stats {
  constructor(private db: StatsDb) {}

  /* ---------------- Rooms ---------------- */

  /** Write the room's row (insert or update): called on the few events that change it. */
  async saveRoom(code: string, st: RoomStats, now: number, ended = false) {
    await this.db
      .prepare(
        `INSERT INTO room_history (id, code, created_at, last_at, ended_at, players, max_players, games, games_finished, play_ms, questions, screens)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET last_at = excluded.last_at, ended_at = excluded.ended_at, players = excluded.players,
           max_players = excluded.max_players, games = excluded.games, games_finished = excluded.games_finished,
           play_ms = excluded.play_ms, questions = excluded.questions, screens = excluded.screens`,
      )
      .bind(st.id, code, st.createdAt, now, ended ? now : null, st.players, st.maxPlayers, st.games, st.finished, st.playMs, st.questions, st.screens)
      .run();
  }

  /* ---------------- Visitors ---------------- */

  /** One browser's first visit of the day (the browser remembers the day it last counted). */
  async visit(now: number, firstEver: boolean) {
    await this.db
      .prepare(
        `INSERT INTO daily_visits (day, visitors, new_visitors) VALUES (?, 1, ?)
         ON CONFLICT(day) DO UPDATE SET visitors = visitors + 1, new_visitors = new_visitors + excluded.new_visitors`,
      )
      .bind(dayKey(now), firstEver ? 1 : 0)
      .run();
  }

  /* ---------------- Sharing and invitations ---------------- */

  /** One counted event (a name from EVENT_NAMES). */
  async event(name: string, now: number) {
    await this.db
      .prepare('INSERT INTO daily_events (day, name, n) VALUES (?, ?, 1) ON CONFLICT(day, name) DO UPDATE SET n = n + 1')
      .bind(dayKey(now), name)
      .run();
  }

  /* ---------------- Power cards ---------------- */

  async cardUsed(card: string, now: number) {
    await this.db
      .prepare('INSERT INTO card_uses (day, card, uses) VALUES (?, ?, 1) ON CONFLICT(day, card) DO UPDATE SET uses = uses + 1')
      .bind(dayKey(now), card)
      .run();
  }

  /* ---------------- Questions the game did not understand ---------------- */

  async logUnmatched(typed: string, guessId: string | undefined, now: number) {
    const text = typed.replace(/\s+/g, ' ').trim().slice(0, 120);
    const norm = normalizeArabic(text).slice(0, 120);
    if (norm.length < 2) return;
    await this.db
      .prepare(
        `INSERT INTO unmatched_questions (norm, typed, count, first_at, last_at, guess_id, status) VALUES (?, ?, 1, ?, ?, ?, 'new')
         ON CONFLICT(norm) DO UPDATE SET count = count + 1, last_at = excluded.last_at, typed = excluded.typed,
           guess_id = COALESCE(excluded.guess_id, guess_id),
           status = CASE WHEN status = 'added' THEN 'new' ELSE status END`,
      )
      .bind(norm, text, now, now, guessId ?? null)
      .run();
  }

  /**
   * A thing or question a player typed that the content does not have (see player_terms in
   * migrations/0009): counted by its normalized text, for the AI review in the admin panel.
   */
  async logTerm(kind: TermKind, typed: string, source: TermSource, pickedId: string | null, now: number) {
    const text = typed.replace(/\s+/g, ' ').trim().slice(0, 120);
    const norm = normalizeArabic(text).slice(0, 120);
    if (norm.length < 2) return;
    await this.db
      .prepare(
        `INSERT INTO player_terms (kind, norm, typed, source, picked_id, count, first_at, last_at, status) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'new')
         ON CONFLICT(kind, norm) DO UPDATE SET count = count + 1, last_at = excluded.last_at,
           picked_id = COALESCE(excluded.picked_id, picked_id)`,
      )
      .bind(kind, norm, text, source, pickedId, now, now)
      .run();
  }

  /** After "not understood", the player picked one of the offered questions anyway. */
  async unmatchedPicked(typed: string, questionId: string) {
    await this.db.prepare('UPDATE unmatched_questions SET picked_id = ? WHERE norm = ?').bind(questionId, normalizeArabic(typed).slice(0, 120)).run();
  }

  async listUnmatched(status: UnmatchedRow['status'] | 'all', limit = 300): Promise<UnmatchedRow[]> {
    const where = status === 'all' ? '' : 'WHERE status = ?';
    const stmt = this.db.prepare(
      `SELECT norm, typed, count, first_at AS firstAt, last_at AS lastAt, guess_id AS guessId, picked_id AS pickedId, status
       FROM unmatched_questions ${where} ORDER BY count DESC, last_at DESC LIMIT ?`,
    );
    const { results } = await (status === 'all' ? stmt.bind(limit) : stmt.bind(status, limit)).all<UnmatchedRow>();
    return results;
  }

  async unmatchedCounts(): Promise<Record<UnmatchedRow['status'], number>> {
    const { results } = await this.db.prepare('SELECT status, COUNT(*) AS n FROM unmatched_questions GROUP BY status').all<{ status: UnmatchedRow['status']; n: number }>();
    const out = { new: 0, added: 0, dismissed: 0 };
    for (const r of results) if (r.status in out) out[r.status] = r.n;
    return out;
  }

  async setUnmatchedStatus(norm: string, status: UnmatchedRow['status']) {
    await this.db.prepare('UPDATE unmatched_questions SET status = ? WHERE norm = ?').bind(status, norm).run();
  }

  /** A wording was added to a question: its row (if any) is done. */
  async markAdded(text: string) {
    await this.setUnmatchedStatus(normalizeArabic(text.replace(/\s+/g, ' ').trim()).slice(0, 120), 'added');
  }

  /* ---------------- Report ---------------- */

  /** Totals and per-day numbers for the last `days` days (0 = everything, per day for the last 90). */
  async report(now: number, days: number) {
    const since = days > 0 ? periodStart(now, days) : 0;
    const dailySince = days > 0 ? since : periodStart(now, 90);
    const sinceDay = dayKey(since);

    const totalsRow = await this.db
      .prepare(
        `SELECT COUNT(*) AS roomsCreated, COALESCE(SUM(games > 0), 0) AS roomsPlayed, COALESCE(SUM(games), 0) AS games,
                COALESCE(SUM(games_finished), 0) AS gamesFinished, COALESCE(SUM(CASE WHEN games > 0 THEN players ELSE 0 END), 0) AS players,
                COALESCE(SUM(play_ms), 0) AS playMs, COALESCE(SUM(questions), 0) AS questions, COALESCE(SUM(screens > 0), 0) AS tvRooms,
                COALESCE(MAX(max_players), 0) AS biggestRoom
         FROM room_history WHERE created_at >= ?`,
      )
      .bind(since)
      .first<Omit<DayRow, 'day' | 'visitors' | 'newVisitors'> & { biggestRoom: number }>();
    const visits = await this.db
      .prepare('SELECT COALESCE(SUM(visitors), 0) AS visitors, COALESCE(SUM(new_visitors), 0) AS newVisitors FROM daily_visits WHERE day >= ?')
      .bind(sinceDay)
      .first<{ visitors: number; newVisitors: number }>();

    const { results: roomDays } = await this.db
      .prepare(
        `SELECT date((created_at + ${DAY_OFFSET_MS}) / 1000, 'unixepoch') AS day, COUNT(*) AS roomsCreated, SUM(games > 0) AS roomsPlayed,
                SUM(games) AS games, SUM(games_finished) AS gamesFinished, SUM(CASE WHEN games > 0 THEN players ELSE 0 END) AS players,
                SUM(play_ms) AS playMs, SUM(questions) AS questions, SUM(screens > 0) AS tvRooms
         FROM room_history WHERE created_at >= ? GROUP BY day`,
      )
      .bind(dailySince)
      .all<Omit<DayRow, 'visitors' | 'newVisitors'>>();
    const { results: visitDays } = await this.db
      .prepare('SELECT day, visitors, new_visitors AS newVisitors FROM daily_visits WHERE day >= ?')
      .bind(dayKey(dailySince))
      .all<{ day: string; visitors: number; newVisitors: number }>();

    const { results: cards } = await this.db
      .prepare('SELECT card, SUM(uses) AS uses FROM card_uses WHERE day >= ? GROUP BY card ORDER BY uses DESC')
      .bind(sinceDay)
      .all<{ card: string; uses: number }>();

    const { results: eventRows } = await this.db
      .prepare('SELECT name, SUM(n) AS n FROM daily_events WHERE day >= ? GROUP BY name')
      .bind(sinceDay)
      .all<{ name: string; n: number }>();
    const events: Record<string, number> = Object.fromEntries(EVENT_NAMES.map((e) => [e, 0]));
    for (const e of eventRows) if (e.name in events) events[e.name] = num(e.n);

    const empty = (day: string): DayRow => ({
      day, visitors: 0, newVisitors: 0, roomsCreated: 0, roomsPlayed: 0, games: 0, gamesFinished: 0, players: 0, playMs: 0, questions: 0, tvRooms: 0,
    });
    const byDay = new Map<string, DayRow>();
    for (const r of roomDays) {
      byDay.set(r.day, {
        ...empty(r.day),
        roomsCreated: num(r.roomsCreated), roomsPlayed: num(r.roomsPlayed), games: num(r.games), gamesFinished: num(r.gamesFinished),
        players: num(r.players), playMs: num(r.playMs), questions: num(r.questions), tvRooms: num(r.tvRooms),
      });
    }
    for (const v of visitDays) byDay.set(v.day, { ...(byDay.get(v.day) ?? empty(v.day)), visitors: num(v.visitors), newVisitors: num(v.newVisitors) });
    const daily = [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day));

    const t = totalsRow ?? ({} as Partial<NonNullable<typeof totalsRow>>);
    const played = num(t.roomsPlayed);
    const players = num(t.players);
    const playMs = num(t.playMs);
    const games = num(t.games);
    return {
      since,
      totals: {
        visitors: num(visits?.visitors),
        newVisitors: num(visits?.newVisitors),
        roomsCreated: num(t.roomsCreated),
        roomsPlayed: played,
        games,
        gamesFinished: num(t.gamesFinished),
        players,
        playMs,
        questions: num(t.questions),
        tvRooms: num(t.tvRooms),
        biggestRoom: num(t.biggestRoom),
        avgPlayers: played ? Math.round((players / played) * 10) / 10 : 0,
        avgPlayMs: played ? Math.round(playMs / played) : 0,
        avgGames: played ? Math.round((games / played) * 10) / 10 : 0,
      },
      cards: cards.map((c) => ({ card: c.card, uses: num(c.uses) })),
      events,
      daily,
    };
  }

  /** The latest rooms, newest first. */
  async recentRooms(limit = 100) {
    const { results } = await this.db
      .prepare(
        `SELECT code, created_at AS createdAt, last_at AS lastAt, ended_at AS endedAt, players, max_players AS maxPlayers, games,
                games_finished AS gamesFinished, play_ms AS playMs, questions, screens
         FROM room_history ORDER BY created_at DESC LIMIT ?`,
      )
      .bind(limit)
      .all<{
        code: string; createdAt: number; lastAt: number; endedAt: number | null; players: number; maxPlayers: number; games: number;
        gamesFinished: number; playMs: number; questions: number; screens: number;
      }>();
    return results;
  }

  /** Hourly: keep a year of history, and the review list from growing without end. */
  async sweep(now: number) {
    await this.db.prepare('DELETE FROM room_history WHERE created_at < ?').bind(now - 400 * DAY_MS).run();
    await this.db.prepare('DELETE FROM daily_visits WHERE day < ?').bind(dayKey(now - 400 * DAY_MS)).run();
    await this.db.prepare('DELETE FROM card_uses WHERE day < ?').bind(dayKey(now - 400 * DAY_MS)).run();
    await this.db.prepare("DELETE FROM unmatched_questions WHERE status != 'new' AND last_at < ?").bind(now - 90 * DAY_MS).run();
    // Typed things and questions: reviewed ones go after 90 days, and at most 3000 wait for review.
    await this.db.prepare("DELETE FROM player_terms WHERE status != 'new' AND last_at < ?").bind(now - 90 * DAY_MS).run();
    await this.db
      .prepare(
        `DELETE FROM player_terms WHERE status = 'new' AND (kind || ':' || norm) NOT IN
           (SELECT kind || ':' || norm FROM player_terms WHERE status = 'new' ORDER BY count DESC, last_at DESC LIMIT 3000)`,
      )
      .run();
    await this.db
      .prepare(
        `DELETE FROM unmatched_questions WHERE status = 'new' AND norm NOT IN
           (SELECT norm FROM unmatched_questions WHERE status = 'new' ORDER BY count DESC, last_at DESC LIMIT 2000)`,
      )
      .run();
  }
}

/** SQLite sums come back as numbers or null. */
const num = (v: unknown) => Number(v ?? 0) || 0;
