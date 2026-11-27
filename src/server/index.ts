import express from 'express';
import { appendFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { QUESTIONS } from '../shared/content';
import * as engine from '../shared/gameEngine';
import { matchQuestion } from '../shared/matcher';
import type { GameState } from '../shared/types';
import { AccountError, AccountStore } from './accounts';
import { config, publicConfig } from './config';
import { createMailer } from './mailer';
import { getRoom, newCode, newId, newToken, rooms, sweepRooms, type Room } from './rooms';

const PORT = Number(process.env.PORT ?? 3001);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOG_FILE = path.join(ROOT, 'data', 'question-log.jsonl');
const accounts = new AccountStore(path.resolve(ROOT, config.accountsFile), config.freeGames);
const mailer = createMailer(config.mailer);
const MAX_CODE_REQUESTS_PER_CONNECTION = 5;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: process.env.NODE_ENV === 'production' ? false : '*' } });

app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));
if (process.env.NODE_ENV === 'production') {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

interface SocketData {
  code?: string;
  playerId?: string;
  codeRequests?: number;
}
type Ack = (res: { ok: true; [k: string]: unknown } | { ok: false; error: string; code?: string }) => void;

const clean = (s: unknown, max: number) => String(s ?? '').trim().slice(0, max);

/** Send each player their own redacted view of the room. */
function broadcast(room: Room) {
  for (const [, playerId] of room.tokens) {
    io.to(`p:${playerId}`).emit('state:update', { ...engine.viewFor(room.state, playerId), serverNow: Date.now() });
  }
}

/** Replace room state, reset the phase timer, and broadcast. */
function commit(room: Room, next: GameState) {
  room.state = next;
  room.lastActivity = Date.now();
  clearTimeout(room.timer);
  if (next.deadline) {
    room.timer = setTimeout(() => commit(room, engine.timeout(room.state, Date.now())), Math.max(0, next.deadline - Date.now()));
  }
  broadcast(room);
}

function joinSocket(socket: Socket, room: Room, playerId: string) {
  const data = socket.data as SocketData;
  data.code = room.state.code;
  data.playerId = playerId;
  socket.join(`p:${playerId}`);
}

/** Wrap a handler so game errors go back to the caller instead of crashing. */
function handle<T>(fn: (payload: T, ack: Ack) => void) {
  return (payload: T, ack?: Ack) => {
    const reply: Ack = typeof ack === 'function' ? ack : () => {};
    try {
      fn(payload ?? ({} as T), reply);
    } catch (err) {
      if (err instanceof engine.GameError) reply({ ok: false, error: err.message });
      else if (err instanceof AccountError) reply({ ok: false, error: err.message, code: err.code });
      else {
        console.error(err);
        reply({ ok: false, error: 'حدث خطأ غير متوقع' });
      }
    }
  };
}

io.on('connection', (socket) => {
  const data = socket.data as SocketData;
  const myRoom = () => {
    if (!data.code || !data.playerId) throw new engine.GameError('لست داخل روم');
    return { room: getRoom(data.code), me: data.playerId };
  };

  // ----- Accounts (only used when REQUIRE_ACCOUNT is on) -----

  socket.on('app:config', handle<{ accountToken?: string }>((p, ack) => {
    ack({ ok: true, config: publicConfig(), account: accounts.fromToken(p.accountToken) });
  }));

  socket.on('auth:request-code', handle<{ email: string }>((p, ack) => {
    data.codeRequests = (data.codeRequests ?? 0) + 1;
    if (data.codeRequests > MAX_CODE_REQUESTS_PER_CONNECTION) throw new AccountError('طلبات كثيرة، حاول لاحقاً');
    const { email, code } = accounts.requestCode(clean(p.email, 254));
    mailer.sendLoginCode(email, code).catch((err) => console.error('mail failed', err));
    ack({ ok: true, email });
  }));

  socket.on('auth:verify', handle<{ email: string; code: string }>((p, ack) => {
    const { token, account } = accounts.verifyCode(clean(p.email, 254), clean(p.code, 10));
    ack({ ok: true, token, account });
  }));

  socket.on('auth:logout', handle<{ accountToken: string }>((p, ack) => {
    accounts.logout(clean(p.accountToken, 100));
    ack({ ok: true });
  }));

  // ----- Rooms -----

  socket.on('room:create', handle<{ name: string; avatar: string; accountToken?: string }>((p, ack) => {
    let ownerEmail: string | undefined;
    if (config.requireAccount) {
      const account = accounts.fromToken(clean(p.accountToken, 100));
      if (!account) throw new AccountError('سجّل دخولك بالبريد لإنشاء روم', 'unauthorized');
      accounts.assertCanPlay(account.email);
      ownerEmail = account.email;
    }
    const id = newId();
    const token = newToken();
    const code = newCode();
    const room: Room = {
      state: engine.createGame(code, { id, name: clean(p.name, 20) || 'لاعب', avatar: clean(p.avatar, 8) }),
      tokens: new Map([[token, id]]),
      lastActivity: Date.now(),
      ownerEmail,
    };
    rooms.set(code, room);
    joinSocket(socket, room, id);
    ack({ ok: true, code, token });
    broadcast(room);
  }));

  socket.on('room:join', handle<{ code: string; name: string; avatar: string }>((p, ack) => {
    const room = getRoom(clean(p.code, 8));
    const id = newId();
    const token = newToken();
    const next = engine.addPlayer(room.state, { id, name: clean(p.name, 20) || 'لاعب', avatar: clean(p.avatar, 8) });
    room.tokens.set(token, id);
    joinSocket(socket, room, id);
    ack({ ok: true, code: room.state.code, token });
    commit(room, next);
  }));

  socket.on('room:rejoin', handle<{ code: string; token: string }>((p, ack) => {
    const room = getRoom(clean(p.code, 8));
    const id = room.tokens.get(clean(p.token, 64));
    if (!id || !room.state.players.some((x) => x.id === id)) throw new engine.GameError('انتهت جلستك في هذا الروم');
    joinSocket(socket, room, id);
    ack({ ok: true, code: room.state.code });
    commit(room, engine.setConnected(room.state, id, true));
  }));

  socket.on('room:leave', handle((_p, ack) => {
    const { room, me } = myRoom();
    for (const [t, id] of room.tokens) if (id === me) room.tokens.delete(t);
    socket.leave(`p:${me}`);
    data.code = data.playerId = undefined;
    ack({ ok: true });
    commit(room, engine.removePlayer(room.state, me));
    if (!room.state.players.length) {
      clearTimeout(room.timer);
      rooms.delete(room.state.code);
    }
  }));

  socket.on('player:ready', handle<{ ready: boolean }>((p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.setReady(room.state, me, !!p.ready));
    ack({ ok: true });
  }));

  socket.on('game:start', handle((_p, ack) => {
    const { room, me } = myRoom();
    const next = engine.startGame(room.state, me, Date.now());
    // Each started game counts against the room creator's free games.
    if (config.requireAccount && room.ownerEmail) accounts.recordGame(room.ownerEmail);
    commit(room, next);
    ack({ ok: true, account: room.ownerEmail ? accounts.view(room.ownerEmail) : null });
  }));

  socket.on('item:hide', handle<{ itemId: string }>((p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.hideItem(room.state, me, clean(p.itemId, 40), Date.now()));
    ack({ ok: true });
  }));

  socket.on('question:match', handle<{ text: string }>((p, ack) => {
    const { room } = myRoom();
    const text = clean(p.text, 120);
    const result = matchQuestion(text, QUESTIONS, engine.askedAttrs(room.state));
    ack({
      ok: true,
      understood: result.understood,
      candidates: result.candidates.map((c) => ({ id: c.value.id, text: c.value.text, score: c.score })),
    });
  }));

  socket.on('question:confirm', handle<{ questionId: string; typed?: string }>((p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.askQuestion(room.state, me, clean(p.questionId, 40), Date.now()));
    ack({ ok: true });
    // Typed text + the question the player confirmed: used later to add new variants.
    const line = JSON.stringify({ at: new Date().toISOString(), typed: clean(p.typed, 120), questionId: p.questionId });
    mkdir(path.dirname(LOG_FILE), { recursive: true }).then(() => appendFile(LOG_FILE, line + '\n')).catch(() => {});
  }));

  socket.on('guess:submit', handle<{ targetId: string; itemId: string }>((p, ack) => {
    const { room, me } = myRoom();
    const next = engine.guess(room.state, me, clean(p.targetId, 64), clean(p.itemId, 40), Date.now());
    const correct = next.guesses[next.guesses.length - 1].correct;
    commit(room, next);
    ack({ ok: true, correct });
  }));

  socket.on('guess:skip', handle((_p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.skipGuess(room.state, me, Date.now()));
    ack({ ok: true });
  }));

  socket.on('room:reset', handle((_p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.resetToLobby(room.state, me));
    ack({ ok: true });
  }));

  socket.on('reaction', handle<{ emoji: string }>((p, ack) => {
    const { room, me } = myRoom();
    const emoji = clean(p.emoji, 4);
    if (!['😂', '😮', '👏', '🔥', '🤔', '😅'].includes(emoji)) throw new engine.GameError('رد غير مدعوم');
    for (const [, id] of room.tokens) io.to(`p:${id}`).emit('reaction', { from: me, emoji });
    ack({ ok: true });
  }));

  socket.on('disconnect', () => {
    if (!data.code || !data.playerId) return;
    const room = rooms.get(data.code);
    if (!room) return;
    const id = data.playerId;
    // Only mark offline if no other tab of the same player is still connected.
    if (io.sockets.adapter.rooms.get(`p:${id}`)?.size) return;
    commit(room, engine.setConnected(room.state, id, false));
  });
});

setInterval(() => sweepRooms(), 10 * 60 * 1000).unref();

httpServer.listen(PORT, () => {
  console.log(`الصندوق server on http://localhost:${PORT}`);
  console.log(config.requireAccount ? `accounts required: ${config.freeGames} free games, mailer=${config.mailer}` : 'accounts off: anyone can create rooms');
});
