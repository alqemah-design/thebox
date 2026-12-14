// GameRoom Durable Object: one object per room code. Holds the room's state, its players'
// WebSockets (Hibernation API) and its timers (one storage alarm). This is the Cloudflare
// counterpart of the room handling in src/server/index.ts and keeps the same event contract.
import { activeSeason } from '../shared/look';
import { DurableObject } from 'cloudflare:workers';
import { ITEMS_BY_ID, QUESTIONS_BY_ID, enabledItems, enabledQuestions, refreshDatedAnswers, sectionPlayable } from '../shared/content';
import * as engine from '../shared/gameEngine';
import { botAct, botDue } from '../shared/bot';
import { normalizeArabic } from '../shared/arabicNormalize';
import { DECK_CARD_IDS } from '../shared/cards';
import { ITEM_EXACT_SCORE, matchItems, matchQuestion } from '../shared/matcher';
import { REACTIONS, truncate } from '../shared/sanitize';
import type { GameMode, GameState, Perks, SectionId } from '../shared/types';
import { factSection, isSectionId, sectionAccess } from '../shared/sections';
import { AccountError } from '../server/accountsCore';
import { EVENT_LIMITS, MAX_MESSAGE_BYTES, RateLimiter } from '../server/limits';
import type { Env } from './env';
import { OWN_SETTING_SECTIONS, harmonyPool, sectionSetting, timingsFrom } from '../server/settingsCore';
import { ensureSchema } from './schema';
import { Stats, newRoomStats, onPhaseChange, type RoomStats } from './stats';
import { D1Accounts, D1Packs, D1Live, D1RateLimit, D1Screens, D1Settings, PairError, ensureContent, randomToken, sectionContentVersion } from './stores';
import { countLabel } from '../shared/countLabel';

/** Rooms with no activity for this long are deleted (same as the Node server). */
export const IDLE_MS = 3 * 60 * 60 * 1000;
/** A reserved code that never got its host is freed after this long. */
const RESERVATION_MS = 10 * 60 * 1000;
/** How long a disconnected host keeps the role, and an offline player keeps a lobby seat. */
const HOST_GRACE_MS = 20_000;
const LOBBY_GRACE_MS = 60_000;
const MAX_SCREENS_PER_ROOM = 3;
/** The admin panel's live row: players going on/off line are written at most this often… */
const LIVE_ROW_MS = 30_000;
/** …and a busy room refreshes its row this often (its «last activity»). */
const LIVE_ROW_REFRESH_MS = 10 * 60_000;
const NOT_FOUND = 'الغرفة غير موجودة، تأكد من الكود';

/** What survives hibernation and redeploys. */
interface Stored {
  code: string;
  state: GameState | null;
  /** [secret token, player id] pairs used to rejoin. */
  tokens: [string, string][];
  lastActivity: number;
  ownerEmail?: string;
  reservedAt: number;
  /** Pending "still offline?" checks for disconnected players. */
  graces: { playerId: string; kind: 'host' | 'lobby'; due: number }[];
  /** For the admin panel's statistics (rooms created before this existed have none). */
  stats?: RoomStats;
  /** A computer player's move that could not be made (this turn's key): its timer decides instead. */
  botStuck?: string;
}

/** One moment of the game: the same turn, phase and number of questions. */
const momentKey = (s: GameState) => `${s.turnNumber}|${s.phase}|${s.asked.length}|${s.guesses.length}`;

/** Kept on each socket (survives hibernation). */
interface Attachment {
  sid: string;
  playerId?: string;
  screen?: boolean;
}

type Reply = { ok: true; [k: string]: unknown } | { ok: false; error: string; code?: string };

/** Trim, cap length (without splitting emoji) and stringify anything a client sends. */
const clean = (s: unknown, max: number) => truncate(String(s ?? '').trim(), max);

export class GameRoom extends DurableObject<Env> {
  private data: Stored | null = null;
  private limiters = new Map(Object.entries(EVENT_LIMITS).map(([k, [max, ms]]) => [k, new RateLimiter(max, ms)]));
  private settings: D1Settings;
  private accounts: D1Accounts;
  private live: D1Live;
  private stats: Stats;
  /** Per player: the last question the game did not understand (to note what they picked next). */
  private lastUnmatched = new Map<string, string>();
  /** The admin panel's live row as last written (in memory: after hibernation the next update writes). */
  private liveRow: { key: string; online: number; at: number } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.settings = new D1Settings(env.DB, env as unknown as Record<string, string | undefined>);
    this.accounts = new D1Accounts(env.DB, async () => (await this.settings.get()).freeGames);
    this.live = new D1Live(env.DB);
    this.stats = new Stats(env.DB);
    // Keep-alive pings are answered by the runtime without waking a hibernating room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    // Reload the room before any event is handled (after hibernation or a redeploy).
    ctx.blockConcurrencyWhile(async () => {
      this.data = (await ctx.storage.get<Stored>('room')) ?? null;
    });
  }

  /* ---------------- HTTP entry points (from the Worker) ---------------- */

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/init' && request.method === 'POST') return this.init(request);
    if (url.pathname === '/admin-close' && request.method === 'POST') {
      // Closed by the owner from the admin panel: tell everyone, then delete the room.
      if (!this.data) return new Response('not found', { status: 404 });
      for (const ws of this.ctx.getWebSockets()) this.send(ws, { event: 'room:closed' });
      await this.destroy();
      return new Response('closed');
    }
    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ sid: randomToken(9) } satisfies Attachment);
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('Not found', { status: 404 });
  }

  /** Reserve this code for a new room. 409 if the code is already taken. */
  private async init(request: Request): Promise<Response> {
    if (this.data) return new Response('taken', { status: 409 });
    const body = await request.json<{ code: string; ownerEmail?: string }>();
    const now = Date.now();
    this.data = { code: body.code, state: null, tokens: [], lastActivity: now, ownerEmail: body.ownerEmail, reservedAt: now, graces: [] };
    await this.save();
    return new Response('ok');
  }

  /* ---------------- WebSocket events ---------------- */

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const size = typeof message === 'string' ? message.length : message.byteLength;
    if (size > MAX_MESSAGE_BYTES) {
      ws.close(1009, 'message too big');
      return;
    }
    let msg: { id?: unknown; event?: unknown; payload?: unknown };
    try {
      msg = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    const id = msg.id;
    const event = String(msg.event ?? '');
    const payload = msg.payload && typeof msg.payload === 'object' ? (msg.payload as Record<string, unknown>) : {};
    const reply = (r: Reply) => {
      if (id !== undefined) this.send(ws, { id, reply: r });
    };

    const att = ws.deserializeAttachment() as Attachment;
    const limiter = this.limiters.get(event) ?? this.limiters.get('default')!;
    if (!limiter.take(`${att.sid}:${event}`)) return reply({ ok: false, error: 'طلبات كثيرة، انتظر قليلاً', code: 'rate_limited' });

    // A code nobody created: answer every request with the usual message, then hang up.
    if (!this.data) {
      reply({ ok: false, error: NOT_FOUND });
      ws.close(4004, 'room not found');
      return;
    }
    try {
      await this.prepare();
      await this.handle(ws, att, event, payload, reply);
    } catch (err) {
      if (err instanceof engine.GameError) reply({ ok: false, error: err.message });
      else if (err instanceof AccountError) reply({ ok: false, error: err.message, code: err.code });
      else {
        console.error(err);
        reply({ ok: false, error: 'حدث خطأ غير متوقع' });
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    await this.onSocketGone(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.onSocketGone(ws);
  }

  /* ---------------- Event handlers (same contract as the Node server) ---------------- */

  private async handle(ws: WebSocket, att: Attachment, event: string, p: Record<string, unknown>, reply: (r: Reply) => void) {
    const d = this.data!;
    const state = () => d.state ?? fail(NOT_FOUND);
    const me = () => {
      const s = state();
      if (!att.playerId) throw new engine.GameError('لست داخل غرفة');
      if (!s.players.some((x) => x.id === att.playerId)) throw new engine.GameError('لست داخل هذه الغرفة');
      return att.playerId;
    };

    switch (event) {
      case 'room:create': {
        // The Worker reserved this code (and checked maintenance, limits and the account).
        if (d.state) throw new engine.GameError(NOT_FOUND);
        const id = crypto.randomUUID();
        const token = randomToken(18);
        const next = engine.createGame(d.code, { id, name: clean(p.name, 40), avatar: clean(p.avatar, 8) });
        d.tokens.push([token, id]);
        d.stats = newRoomStats(crypto.randomUUID(), Date.now());
        this.attach(ws, att, { playerId: id });
        reply({ ok: true, code: d.code, token });
        this.background(this.live.bump('roomsCreated'));
        await this.commit(next);
        this.recordRoom();
        return;
      }
      case 'room:join': {
        const s = state();
        const limit = (await this.perks()).maxPlayers;
        // The limit counts people: a computer player leaves to make room (engine.addPlayer).
        if (s.phase === 'lobby' && engine.humans(s).length >= limit) {
          throw new engine.GameError(`الغرفة المجانية تتسع لـ ${countLabel(limit, 'لاعب', { oblique: true })}. صاحب الغرفة يستطيع الاشتراك لزيادة العدد`);
        }
        const id = crypto.randomUUID();
        const token = randomToken(18);
        const next = engine.addPlayer(s, { id, name: clean(p.name, 40), avatar: clean(p.avatar, 8) });
        d.tokens.push([token, id]);
        if (d.stats) d.stats.players++;
        this.attach(ws, att, { playerId: id });
        reply({ ok: true, code: d.code, token });
        await this.commit(next);
        this.recordRoom();
        return;
      }
      case 'room:rejoin': {
        const s = state();
        const id = d.tokens.find(([t]) => t === clean(p.token, 64))?.[1];
        const player = id ? s.players.find((x) => x.id === id) : undefined;
        if (!id || !player || player.left) throw new engine.GameError('انتهت جلستك في هذه الغرفة');
        this.attach(ws, att, { playerId: id });
        d.graces = d.graces.filter((g) => g.playerId !== id);
        reply({ ok: true, code: d.code });
        await this.commit(engine.ensureHost(engine.setConnected(s, id, true, Date.now())));
        return;
      }
      case 'room:leave': {
        const id = me();
        this.attach(ws, att, {});
        await this.leaveRoom(id);
        reply({ ok: true });
        return;
      }
      case 'player:kick': {
        const target = clean(p.playerId, 64);
        const next = engine.kick(state(), me(), target);
        for (const s of this.socketsOf(target)) this.send(s, { event: 'kicked' });
        this.dropPlayer(target);
        await this.commit(next);
        reply({ ok: true });
        return;
      }
      case 'room:mode': {
        const mode = clean(p.mode, 20) as GameMode;
        if (mode === 'harmony') {
          const perks = await this.perks();
          if (!perks.harmonyAvailable) throw new engine.GameError('صناديق التناغم غير متاحة الآن');
          if (perks.harmonyLocked) throw new AccountError('صناديق التناغم 🤝 متاحة للمشتركين', 'payment_required');
        }
        await this.commit(engine.setMode(state(), me(), mode, await this.harmonyOptions()));
        reply({ ok: true });
        return;
      }
      // ----- «صناديق التناغم» -----
      case 'harmony:count': {
        await this.commit(engine.setHarmonyCount(state(), me(), p.count, await this.harmonyOptions()));
        reply({ ok: true });
        return;
      }
      case 'harmony:shuffle': {
        await this.commit(engine.shuffleHarmony(state(), me(), await this.harmonyOptions()));
        reply({ ok: true });
        return;
      }
      case 'harmony:category': {
        await this.commit(engine.setHarmonyCategory(state(), me(), p.index, clean(p.text, 40)));
        reply({ ok: true });
        return;
      }
      case 'harmony:write': {
        await this.commit(engine.writeHarmony(state(), me(), clean(p.text, 80), Date.now()));
        reply({ ok: true });
        return;
      }
      case 'harmony:next': {
        await this.commit(engine.nextHarmonyBox(state(), me(), Date.now()));
        reply({ ok: true });
        return;
      }
      case 'harmony:merge': {
        await this.commit(engine.mergeHarmony(state(), me(), p.box, clean(p.a, 120), clean(p.b, 120), Date.now()));
        reply({ ok: true });
        return;
      }
      case 'room:section': {
        const asked = clean(p.section, 20);
        const section = isSectionId(asked) ? asked : 'general';
        const perks = await this.perks();
        if (section === 'free' && !perks.freeAvailable) throw new engine.GameError('اللعب الحر غير متاح الآن');
        const def = factSection(section);
        if (def) {
          const { available, locked } = sectionAccess(perks, section);
          if (!available) throw new engine.GameError(`قسم ${def.name} غير متاح الآن`);
          if (locked) throw new AccountError(`قسم ${def.name} ${def.icon} متاح للمشتركين`, 'payment_required');
        }
        await this.commit(engine.setSection(state(), me(), section));
        reply({ ok: true });
        return;
      }
      case 'room:cards': {
        const on = p.on === true;
        if (on) {
          const perks = await this.perks();
          if (!perks.cardsAvailable) throw new engine.GameError('كروت المساعدة غير متاحة الآن');
          if (perks.cardsLocked) throw new AccountError('كروت المساعدة 🔒 متاحة للمشتركين', 'payment_required');
        }
        await this.commit(engine.setCards(state(), me(), on));
        reply({ ok: true });
        return;
      }
      case 'card:draw': {
        await this.commit(engine.drawCard(state(), me(), Date.now()));
        reply({ ok: true });
        return;
      }
      case 'card:use': {
        const pid = me();
        const { state: next, secret } = engine.useCard(state(), pid, { targetId: clean(p.targetId, 64) || undefined, questionId: clean(p.questionId, 40) || undefined }, Date.now());
        const card = next.cardLog![next.cardLog!.length - 1].card;
        await this.commit(next);
        reply({ ok: true, card, secret: secret ? { text: secret.text, answer: secret.answer } : null });
        this.background(this.stats.cardUsed(card, Date.now()));
        return;
      }
      case 'bot:add': {
        if (!(await this.perks()).botAvailable) throw new engine.GameError('الروبوت غير متاح الآن');
        await this.commit(engine.addBot(state(), me(), crypto.randomUUID()));
        reply({ ok: true });
        return;
      }
      case 'player:avatar': {
        await this.commit(engine.setAvatar(state(), me(), clean(p.avatar, 8)));
        reply({ ok: true });
        return;
      }
      case 'player:ready': {
        await this.commit(engine.setReady(state(), me(), p.ready === true));
        reply({ ok: true });
        return;
      }
      case 'game:start': {
        const s = state();
        const perks = await this.perks();
        // The owner may have turned the section off (or made it paid) since it was chosen.
        const def = factSection(engine.sectionOfGame(s));
        if (def) {
          const { available, locked } = sectionAccess(perks, def.id);
          if (!available || locked) {
            await this.commit(engine.setSection(s, me(), 'general'));
            throw new engine.GameError(`قسم ${def.name} لم يعد متاحاً لهذه الغرفة، فرجعنا للقسم العام`);
          }
        }
        if (s.mode === 'harmony' && (!perks.harmonyAvailable || perks.harmonyLocked)) {
          await this.commit(engine.setMode(s, me(), 'classic'));
          throw new engine.GameError('صناديق التناغم لم تعد متاحة لهذه الغرفة، فرجعنا للعبة العادية');
        }
        if (engine.isFree(s) && !perks.freeAvailable) {
          await this.commit(engine.setSection(s, me(), 'general'));
          throw new engine.GameError('اللعب الحر لم يعد متاحاً، فرجعنا للقسم العام');
        }
        const next = engine.startGame(s, me(), Date.now(), {
          allowHard: !perks.hardItemsLocked,
          cards: await this.cardDeck(perks),
          // Automated tests only (needs both variables): a known item in the challenge box.
          forceItemId: this.env.ALLOW_TEST_HOOKS === '1' ? this.env.TEST_MYSTERY_ITEM : undefined,
        });
        // Each started game counts against the room creator's free games.
        if ((await this.settings.get()).requireAccount && d.ownerEmail) await this.accounts.recordGame(d.ownerEmail);
        this.background(this.live.bump('gamesStarted'));
        // Players dropped for being offline lose their seat.
        for (const x of s.players) if (!next.players.some((y) => y.id === x.id)) this.dropPlayer(x.id);
        if (d.stats) {
          d.stats.games++;
          d.stats.maxPlayers = Math.max(d.stats.maxPlayers, engine.humans(next).length);
          d.stats.gameStart = Date.now();
        }
        await this.commit(next);
        this.recordRoom();
        reply({ ok: true, account: d.ownerEmail ? await this.accounts.view(d.ownerEmail).catch(() => null) : null });
        return;
      }
      case 'item:hide': {
        const itemId = clean(p.itemId, 40);
        if (ITEMS_BY_ID.get(itemId)?.hard && (await this.perks()).hardItemsLocked) {
          throw new AccountError('الأشياء الصعبة 🔥 متاحة للمشتركين', 'payment_required');
        }
        await this.commit(engine.hideItem(state(), me(), itemId, Date.now()));
        reply({ ok: true });
        this.noteTypedItem(clean(p.typed, 80), 'hide', itemId);
        return;
      }
      // ----- Free play: the players write the things, the questions and the answers -----
      case 'free:hide': {
        const text = clean(p.text, 80);
        await this.commit(engine.hideFree(state(), me(), text, Date.now()));
        reply({ ok: true });
        this.noteTypedItem(text, 'free', null);
        return;
      }
      case 'free:ask': {
        const text = clean(p.text, 200);
        const next = engine.askFree(state(), me(), text, Date.now());
        if (d.stats) d.stats.questions++;
        await this.commit(next);
        reply({ ok: true });
        // A free question the everyday questions do not cover: an idea for a new question.
        if (!matchQuestion(text, enabledQuestions('general')).understood) this.background(this.stats.logTerm('question', text, 'free', null, Date.now()));
        return;
      }
      case 'free:answer': {
        await this.commit(engine.answerFree(state(), me(), clean(p.answer, 12), Date.now()));
        reply({ ok: true });
        return;
      }
      case 'free:guess': {
        const next = engine.guessFree(state(), me(), clean(p.targetId, 64), clean(p.text, 80), Date.now());
        await this.commit(next);
        // Opened at once (same words), or waiting for the box owner to judge.
        reply({ ok: true, pending: next.phase === 'judging', correct: next.phase === 'judging' ? undefined : next.guesses[next.guesses.length - 1]?.correct });
        return;
      }
      case 'free:judge': {
        await this.commit(engine.judgeGuess(state(), me(), p.correct === true, Date.now()));
        reply({ ok: true });
        return;
      }
      case 'question:match': {
        const pid = me();
        const text = clean(p.text, 120);
        // 🔍 secret question: any question, even one already asked out loud.
        const result = matchQuestion(text, enabledQuestions(engine.sectionOfGame(state())), p.secret === true ? [] : engine.askedAttrs(state()));
        // Not understood: keep it for the owner's review list (to add as a wording later).
        if (!result.understood) {
          this.lastUnmatched.set(pid, normalizeArabic(text));
          this.background(this.stats.logUnmatched(text, result.candidates[0]?.value.id, Date.now()));
        } else {
          this.lastUnmatched.delete(pid);
        }
        reply({
          ok: true,
          understood: result.understood,
          candidates: result.candidates.map((c) => ({ id: c.value.id, text: c.value.text, score: c.score })),
        });
        return;
      }
      case 'question:confirm': {
        const questionId = clean(p.questionId, 40);
        const pid = me();
        const next = engine.askQuestion(state(), pid, questionId, Date.now());
        if (d.stats) d.stats.questions++;
        await this.commit(next);
        reply({ ok: true });
        // Typed text + the question the player confirmed, to add new wordings later. Only wordings the
        // game does not know yet: «هل يؤكل؟» a thousand times teaches nothing and costs a write each.
        const typed = clean(p.typed, 120);
        const q = QUESTIONS_BY_ID.get(questionId);
        const known = !!q && [q.text, ...q.variants].some((v) => normalizeArabic(v) === normalizeArabic(typed));
        if (typed && !known) this.background(this.live.logQuestion(typed, questionId));
        // They picked a question after "not understood": note it on the review list.
        if (typed && this.lastUnmatched.get(pid) === normalizeArabic(typed)) {
          this.background(this.stats.unmatchedPicked(typed, questionId));
        }
        this.lastUnmatched.delete(pid);
        return;
      }
      case 'guess:submit': {
        const itemId = clean(p.itemId, 40);
        const next = engine.guess(state(), me(), clean(p.targetId, 64), itemId, Date.now());
        const correct = next.guesses[next.guesses.length - 1].correct;
        await this.commit(next);
        reply({ ok: true, correct });
        this.noteTypedItem(clean(p.typed, 80), 'guess', itemId);
        return;
      }
      case 'guess:skip': {
        await this.commit(engine.skipGuess(state(), me(), Date.now()));
        reply({ ok: true });
        return;
      }
      case 'room:reset': {
        const s = state();
        const next = engine.resetToLobby(s, me(), await this.harmonyOptions());
        for (const x of s.players) if (!next.players.some((y) => y.id === x.id)) this.dropPlayer(x.id);
        await this.commit(next);
        reply({ ok: true });
        return;
      }
      case 'reaction': {
        const id = me();
        const emoji = clean(p.emoji, 4);
        if (!REACTIONS.includes(emoji)) throw new engine.GameError('رد غير مدعوم');
        for (const s of this.ctx.getWebSockets()) {
          const a = s.deserializeAttachment() as Attachment;
          if (a.playerId || a.screen) this.send(s, { event: 'reaction', data: { from: id, emoji } });
        }
        reply({ ok: true });
        return;
      }
      case 'screen:watch': {
        state();
        if ((await this.perks()).presenterLocked) throw new AccountError('شاشة العرض متاحة للمشتركين', 'payment_required');
        if (!att.screen && this.screenSockets().length >= MAX_SCREENS_PER_ROOM) throw new engine.GameError('هذه الغرفة معروضة على شاشات كثيرة');
        this.attach(ws, att, { screen: true });
        reply({ ok: true, code: d.code });
        await this.broadcast();
        return;
      }
      case 'screen:link': {
        // The host sends the room to a TV showing a pairing number (albox.fun/tv).
        const s = state();
        if (s.hostId !== me()) throw new engine.GameError('منشئ الغرفة فقط يستطيع عرض الغرفة على التلفزيون');
        if ((await this.perks()).presenterLocked) throw new AccountError('شاشة العرض متاحة للمشتركين', 'payment_required');
        const pair = clean(p.pair, 8).replace(/\D/g, '');
        if (!/^\d{4}$/.test(pair)) throw new engine.GameError('اكتب الرقم الظاهر على التلفزيون (4 أرقام)');
        if (!(await new D1RateLimit(this.env.DB).take(`screen-link:${d.code}`, 10, 10 * 60_000))) {
          throw new engine.GameError('محاولات كثيرة، انتظر قليلاً');
        }
        try {
          await new D1Screens(this.env.DB).link(pair, d.code);
        } catch (err) {
          if (err instanceof PairError) throw new engine.GameError(err.message);
          throw err;
        }
        reply({ ok: true });
        return;
      }
      case 'screen:stop': {
        this.attach(ws, att, {});
        reply({ ok: true });
        await this.broadcast();
        return;
      }
      default:
        reply({ ok: false, error: 'طلب غير معروف' });
    }
  }

  /* ---------------- Room helpers ---------------- */

  /** Latest content and timers from the admin panel (both cached briefly). */
  private async prepare() {
    await ensureSchema(this.env.DB);
    await ensureContent(this.env.DB);
    refreshDatedAnswers();
    engine.setTimings(timingsFrom(await this.settings.get()));
  }

  private send(ws: WebSocket, msg: unknown) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already closing */
    }
  }

  /** Change what this socket is (a player's seat, a TV screen, or nothing). */
  private attach(ws: WebSocket, att: Attachment, role: { playerId?: string; screen?: boolean }) {
    const next: Attachment = { sid: att.sid, ...role };
    ws.serializeAttachment(next);
    Object.assign(att, { playerId: undefined, screen: undefined }, role);
  }

  /** Open sockets of one player (several tabs), optionally ignoring one that is closing. */
  private socketsOf(playerId: string, except?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((s) => {
      if (s === except || s.readyState !== WebSocket.OPEN) return false;
      return (s.deserializeAttachment() as Attachment).playerId === playerId;
    });
  }

  private screenSockets(except?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((s) => s !== except && s.readyState === WebSocket.OPEN && (s.deserializeAttachment() as Attachment).screen);
  }

  /** Forget a player's reconnect tokens and stop sending them updates. */
  private dropPlayer(playerId: string) {
    const d = this.data!;
    d.tokens = d.tokens.filter(([, id]) => id !== playerId);
    d.graces = d.graces.filter((g) => g.playerId !== playerId);
    for (const s of this.socketsOf(playerId)) {
      const a = s.deserializeAttachment() as Attachment;
      s.serializeAttachment({ sid: a.sid } satisfies Attachment);
    }
  }

  /** A player leaves for good (explicitly, or their lobby seat expired). */
  private async leaveRoom(playerId: string) {
    const next = engine.leave(this.data!.state!, playerId, Date.now());
    this.dropPlayer(playerId);
    await this.commit(next);
    if (!next.players.some((x) => x.connected && !x.left && !x.bot)) await this.destroy();
  }

  /** Cards that can be drawn this round: the ones the owner enabled, if this room may use them. */
  private async cardDeck(perks: Perks) {
    if (!perks.cardsAvailable || perks.cardsLocked) return [];
    const s = await this.settings.get();
    return DECK_CARD_IDS.filter((c) => !s.disabledCards.includes(c));
  }

  /** Where the harmony boxes draw their categories from (the owner's list, or the game's own). */
  private async harmonyOptions(): Promise<engine.HarmonyOptions> {
    return { pool: harmonyPool(await this.settings.get()) };
  }

  /** What the room's owner has unlocked. With accounts off, everything is free and unlimited. */
  private async perks(): Promise<Perks> {
    const s = await this.settings.get();
    const paid = !s.requireAccount || (await this.accounts.isPaid(this.data?.ownerEmail));
    // Sections the owner bought on their own open even without a subscription.
    const owned = paid ? [] : await new D1Packs(this.env.DB).owned(this.data?.ownerEmail).catch(() => [] as string[]);
    return {
      paid,
      maxPlayers: paid ? engine.MAX_PLAYERS : s.freeMaxPlayers,
      hardItemsLocked: !paid && s.hardItemsPaidOnly,
      presenterLocked: !paid && s.presenterPaidOnly,
      cardsLocked: !paid && s.cardsPaidOnly,
      footballAvailable: s.footballEnabled && sectionPlayable('football'),
      footballLocked: !paid && s.footballPaidOnly && !owned.includes('football'),
      sections: Object.fromEntries(OWN_SETTING_SECTIONS.map((id) => {
        const set = sectionSetting(s, id);
        return [id, { available: set.enabled && sectionPlayable(id as SectionId), locked: !paid && set.paidOnly && !owned.includes(id) }];
      })),
      freeAvailable: s.freeEnabled !== false,
      hideSuggestions: s.hideSuggestions,
      guessSuggestions: s.guessSuggestions,
      challengeSuggestions: s.challengeSuggestions !== false,
      cardsAvailable: s.cardsEnabled && DECK_CARD_IDS.some((c) => !s.disabledCards.includes(c)),
      screens: this.screenSockets().length,
      // What phones need for this room's section (its things and the questions): /api/content/<section>.
      contentVersion: sectionContentVersion(engine.sectionOfGame(this.data?.state ?? {})),
      botAvailable: s.botEnabled !== false,
      harmonyAvailable: s.harmonyEnabled !== false,
      harmonyLocked: !paid && s.harmonyPaidOnly === true && !owned.includes('harmony'),
      harmonySeconds: s.harmonySeconds ?? 30,
      look: { season: activeSeason(s), tvMode: s.tvMode ?? 'dark' },
    };
  }

  /** Each player gets their own redacted view; screens get the spectator view. */
  private async broadcast() {
    const s = this.data?.state;
    if (!s) return;
    const extra = { perks: await this.perks(), serverNow: Date.now() };
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const a = ws.deserializeAttachment() as Attachment;
      if (a.playerId && s.players.some((x) => x.id === a.playerId)) {
        this.send(ws, { event: 'state:update', data: { ...engine.viewFor(s, a.playerId), ...extra } });
      } else if (a.screen) {
        this.send(ws, { event: 'screen:update', data: { ...engine.spectatorView(s), ...extra } });
      }
    }
    this.writeLiveRow(s.phase, engine.humans(s).length, s.players.filter((x) => x.connected && !x.bot).length, extra.perks.screens);
    const st = this.data!.stats;
    if (st && extra.perks.screens > st.screens) {
      st.screens = extra.perks.screens;
      this.recordRoom();
    }
  }

  /** Replace the state, save it, reschedule the alarm, and broadcast (as commit() in the Node server). */
  private async commit(next: GameState) {
    const d = this.data!;
    const from = d.state?.phase;
    d.state = next;
    d.lastActivity = Date.now();
    // A round that ended (results, or back to the lobby) adds its time to the statistics.
    const roundEnded = !!d.stats && from !== next.phase && onPhaseChange(d.stats, from, next.phase, d.lastActivity);
    await this.save();
    await this.broadcast();
    if (roundEnded) this.recordRoom();
  }

  /**
   * The admin panel's «الغرف» row. Written when something the owner sees changes (stage of the
   * round, players in the room, TV screens), and at most every 30 s for players going on and off
   * line, instead of on every move: a round used to write about a hundred times.
   */
  private writeLiveRow(phase: string, players: number, online: number, screens: number) {
    const stage = phase === 'asking' || phase === 'guessing' || phase === 'writing' || phase === 'revealing' ? 'playing' : phase;
    const key = `${stage}|${players}|${screens}`;
    const now = Date.now();
    const last = this.liveRow;
    const due = !last || last.key !== key || (last.online !== online && now - last.at >= LIVE_ROW_MS) || now - last.at >= LIVE_ROW_REFRESH_MS;
    if (!due) return;
    this.liveRow = { key, online, at: now };
    this.background(this.live.upsertRoom(this.data!.code, phase, online, screens));
  }

  /** Write the room's statistics row (never blocks the game). */
  private recordRoom(ended = false) {
    const d = this.data;
    if (!d?.stats) return;
    this.background(this.stats.saveRoom(d.code, { ...d.stats }, Date.now(), ended));
  }

  private async save() {
    await this.ctx.storage.put('room', this.data);
    await this.scheduleAlarm();
  }

  /** One alarm covers: the phase deadline, offline-player checks, an unused reservation, and idle cleanup. */
  private async scheduleAlarm() {
    const d = this.data;
    if (!d) return;
    const times = [d.lastActivity + IDLE_MS, ...d.graces.map((g) => g.due)];
    if (d.state?.deadline) times.push(d.state.deadline);
    // A computer player's turn: it acts after a short pause, well before the timer.
    const bot = d.state && d.botStuck !== momentKey(d.state) ? botDue(d.state) : null;
    if (bot !== null) times.push(bot);
    if (!d.state) times.push(d.reservedAt + RESERVATION_MS);
    await this.ctx.storage.setAlarm(Math.min(...times));
  }

  async alarm() {
    const d = this.data;
    if (!d) return;
    await this.prepare().catch((err) => console.error('prepare failed', err));
    const now = Date.now();
    if (!d.state && now >= d.reservedAt + RESERVATION_MS) return this.destroy();
    if (now >= d.lastActivity + IDLE_MS) return this.destroy();

    // Offline checks that are due.
    const due = d.graces.filter((g) => g.due <= now);
    d.graces = d.graces.filter((g) => g.due > now);
    for (const g of due) {
      const s = d.state;
      const player = s?.players.find((x) => x.id === g.playerId);
      if (!s || !player || player.connected) continue;
      if (g.kind === 'lobby' && s.phase === 'lobby') {
        await this.leaveRoom(g.playerId);
        if (!this.data) return;
      }
      if (g.kind === 'host' && this.data!.state!.hostId === g.playerId) await this.commit(engine.ensureHost(this.data!.state!));
      // Nobody left online: let the room expire after one more hour instead of three.
      if (this.data && !this.data.state!.players.some((x) => x.connected && !x.bot)) {
        this.data.lastActivity = Math.min(this.data.lastActivity, now - 2 * 60 * 60 * 1000);
      }
    }

    const st = this.data?.state;
    const botAt = st && this.data!.botStuck !== momentKey(st) ? botDue(st) : null;
    if (st && botAt !== null && botAt <= now && !(st.deadline && st.deadline <= now)) {
      // «🤖 الروبوت» plays its turn. Should it fail, its timer runs out as for anyone.
      let next = st;
      try {
        next = botAct(st, now);
      } catch (err) {
        console.error('bot move failed', err instanceof Error ? err.message : err);
      }
      if (next !== st) await this.commit(next);
      else {
        this.data!.botStuck = momentKey(st);
        await this.save();
      }
    } else if (st?.deadline && st.deadline <= now) {
      await this.commit(engine.timeout(st, now));
    } else {
      await this.save();
    }
  }

  /** A socket closed: mark the player offline unless another tab of theirs is still open. */
  private async onSocketGone(ws: WebSocket) {
    const d = this.data;
    if (!d?.state) return;
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a?.screen) {
      await this.broadcast();
      return;
    }
    const id = a?.playerId;
    if (!id || !d.state.players.some((x) => x.id === id)) return;
    if (this.socketsOf(id, ws).length) return;
    const now = Date.now();
    d.graces = d.graces.filter((g) => g.playerId !== id);
    d.graces.push({ playerId: id, kind: 'host', due: now + HOST_GRACE_MS });
    if (d.state.phase === 'lobby') d.graces.push({ playerId: id, kind: 'lobby', due: now + LOBBY_GRACE_MS });
    await this.commit(engine.setConnected(d.state, id, false, now));
  }

  /** Delete the room: close every socket and wipe storage. */
  private async destroy() {
    const code = this.data?.code;
    const st = this.data?.stats;
    if (st) {
      // A round still being played counts until now.
      if (st.gameStart !== undefined) st.playMs += Math.max(0, Date.now() - st.gameStart);
      st.gameStart = undefined;
      this.recordRoom(true);
    }
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment;
      if (a.screen) this.send(ws, { event: 'screen:closed' });
      try {
        ws.close(1001, 'room closed');
      } catch {
        /* already closed */
      }
    }
    this.data = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (code) this.background(this.live.removeRoom(code));
  }

  /** D1 bookkeeping that must never slow down or break the game. */
  /**
   * A thing a player typed (while hiding or guessing, or in free play) that matches no thing of the
   * section well enough: kept, without the player's name, for the owner's AI review.
   */
  private noteTypedItem(typed: string, source: 'hide' | 'guess' | 'free', pickedId: string | null) {
    const norm = normalizeArabic(typed);
    if (Array.from(norm).length < 3) return;
    const section = source === 'free' ? 'general' : engine.sectionOfGame(this.data?.state ?? {});
    const items = enabledItems(section);
    // The start of a known name («ملع», then «ملعقة» picked from the list) is not a new thing.
    if (items.some((i) => [i.name, ...i.aliases].some((n) => normalizeArabic(n).startsWith(norm)))) return;
    const best = matchItems(typed, items, 1)[0];
    if (best && best.score >= ITEM_EXACT_SCORE) return;
    this.background(this.stats.logTerm('item', typed, source, pickedId, Date.now()));
  }

  private background(p: Promise<unknown>) {
    this.ctx.waitUntil(p.catch((err) => console.error('background task failed', err instanceof Error ? err.message : err)));
  }
}

function fail(msg: string): never {
  throw new engine.GameError(msg);
}
