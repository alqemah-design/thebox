import express from 'express';
import { lookOf } from '../shared/look';
import { appendFile, mkdir } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { useBuiltInContent } from '../shared/builtinContent';
import { ATTRIBUTES, ITEMS, ITEMS_BY_ID, QUESTIONS, currentContent, refreshDatedAnswers, sectionOf } from '../shared/content';
import { isSectionName, sectionBundle } from '../shared/contentParts';
import { AVATARS } from '../shared/sanitize';

// This server plays with the built-in content (the admin panel's content editor is the Cloudflare version's).
useBuiltInContent();
import * as engine from '../shared/gameEngine';
import { botAct, botDue } from '../shared/bot';
import { matchQuestion } from '../shared/matcher';
import { REACTIONS, truncate } from '../shared/sanitize';
import type { GameMode, GameState, Perks } from '../shared/types';
import { AccountError, AccountStore } from './accounts';
import { mountAdmin } from './admin';
import { config } from './config';
import { EVENT_LIMITS, MAX_MESSAGE_BYTES, MAX_ROOMS, RateLimiter, ROOMS_PER_IP, ROOMS_PER_IP_WINDOW_MS } from './limits';
import { createMailer } from './mailer';
import { PaymentError } from './payments/providers';
import { OrderStore } from './payments/fileStore';
import { Payments } from './payments/service';
import { SettingsStore, harmonyPool } from './settings';
import { publicTiers } from './settingsCore';
import { getRoom, newCode, newId, newToken, rooms, sweepRooms, type Room } from './rooms';
import { GUIDE_PATHS } from '../shared/guidePages';
import { countLabel } from '../shared/countLabel';

const PORT = Number(process.env.PORT ?? 3001);
const PROD = process.env.NODE_ENV === 'production';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOG_FILE = path.join(ROOT, 'data', 'question-log.jsonl');
/** Extra origins allowed to connect (comma separated), e.g. when the page is served from another domain. */
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
/** Set when running behind a reverse proxy so the real client IP is used for limits. */
const TRUST_PROXY = ['1', 'true'].includes(String(process.env.TRUST_PROXY ?? '').toLowerCase());
/** How long a disconnected host keeps the role, and how long an offline player stays in the lobby. */
const HOST_GRACE_MS = 20_000;
const LOBBY_GRACE_MS = 60_000;

const settings = new SettingsStore(path.resolve(ROOT, config.settingsFile));
const accounts = new AccountStore(path.resolve(ROOT, config.accountsFile), () => settings.get().freeGames);
const orders = new OrderStore(path.resolve(ROOT, config.ordersFile));
const payments = new Payments({
  orders,
  settings: () => settings.get(),
  grant: (email, days) => accounts.grantPaid(email, days),
  // Tests only: send provider API calls to a local stand-in.
  apiBase: process.env.PAYMENT_API_BASE || undefined,
});
/** Screens per room, and counters since the server started (for the admin panel). */
const MAX_SCREENS_PER_ROOM = 3;
const counters = { roomsCreated: 0, gamesStarted: 0, startedAt: Date.now() };

/** What the browser is allowed to know about the business settings. */
const publicConfig = () => {
  const s = settings.get();
  return {
    requireAccount: s.requireAccount,
    freeGames: s.freeGames,
    paymentUrl: s.paymentUrl,
    priceLabel: s.priceLabel,
    announcement: s.announcement,
    maintenance: s.maintenance,
    /** Online checkout is ready (provider, key and price set). */
    checkout: payments.enabled(),
    look: lookOf(s),
    /** Free against subscriber for /pricing: this server has the general section, free play and no power cards. */
    tiers: { ...publicTiers(s, () => false, engine.MAX_PLAYERS), cards: null },
  };
};
const mailer = createMailer(config.mailer);

const app = express();
app.disable('x-powered-by');
if (TRUST_PROXY) app.set('trust proxy', true);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (TRUST_PROXY || PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://static.cloudflareinsights.com",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'",
      "img-src 'self' data: blob:",
      "connect-src 'self' ws: wss: https://cloudflareinsights.com",
      "manifest-src 'self'",
      "worker-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ].join('; '),
  );
  next();
});
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

// Game content for phones: one section at a time (version 0: the built-in content), or all of it.
app.get('/api/content/:section', (req, res) => {
  const section = req.params.section;
  if (!isSectionName(section) || (section !== 'meta' && !ITEMS.some((i) => sectionOf(i) === section))) return res.status(404).json({ ok: false });
  refreshDatedAnswers();
  res.set('Cache-Control', req.query.v === '0' ? 'public, max-age=31536000, immutable' : 'no-store');
  res.json(sectionBundle({ attributes: ATTRIBUTES, items: ITEMS, questions: QUESTIONS, avatars: AVATARS }, req.params.section, 0));
});
app.get('/api/content', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json(currentContent());
});
// The look (season, base theme) for the guide pages, which run no game script (public/look.js).
app.get('/api/look', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ ok: true, look: lookOf(settings.get()) });
});
// ----- Online payments: return page and provider notifications -----

/** The player comes back from the payment page: confirm with the provider, then show the result. */
app.get('/pay/return', async (req, res) => {
  const orderId = String(req.query.order ?? '').slice(0, 64);
  // Stripe adds session_id, Tap adds tap_id, Moyasar adds id: only used if we have not stored it yet.
  const hint = String(req.query.session_id ?? req.query.tap_id ?? req.query.id ?? '').slice(0, 128) || undefined;
  let status = 'failed';
  try {
    status = await payments.confirm(orderId, hint);
  } catch (err) {
    if (!(err instanceof PaymentError)) console.error('payment return failed', err);
  }
  res.redirect(303, `/?pay=${status === 'paid' ? 'success' : status === 'pending' ? 'pending' : 'failed'}`);
});

/** Provider notification. Its content is not trusted: it only says which order to re-check. */
app.post('/api/pay/webhook/:provider', express.json({ limit: '64kb' }), express.urlencoded({ extended: false, limit: '64kb' }), (req, res) => {
  res.json({ received: true });
  payments.onWebhook(req.params.provider, req.body).catch((err) => console.error('webhook check failed', err instanceof Error ? err.message : err));
});

mountAdmin(app, {
  password: config.adminPassword,
  settings,
  accounts,
  payments,
  orders,
  ip: (req) => req.ip ?? req.socket.remoteAddress ?? '',
  live: () => {
    let roomsPlaying = 0;
    let playersOnline = 0;
    let screens = 0;
    for (const r of rooms.values()) {
      if (r.state.phase !== 'lobby' && r.state.phase !== 'finished') roomsPlaying++;
      playersOnline += r.state.players.filter((p) => p.connected).length;
      screens += screenCount(r.state.code);
    }
    return { rooms: rooms.size, roomsPlaying, playersOnline, screens, ...counters };
  },
});
if (PROD) {
  const dist = path.join(ROOT, 'dist');
  // The service worker and manifest must always be fresh so updates reach installed apps.
  for (const file of ['sw.js', 'manifest.webmanifest']) {
    app.get(`/${file}`, (_req, res) => res.sendFile(path.join(dist, file), { headers: { 'Cache-Control': 'no-cache' } }));
  }
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  // The pages (as Cloudflare serves them: /admin → admin.html), and a real 404 for anything else.
  const pages: Record<string, string> = {
    '/': 'index.html', '/admin': 'admin.html', '/setup': 'setup.html', '/tv': 'tv.html', '/privacy': 'privacy.html', '/contact': 'contact.html', '/pricing': 'pricing.html',
    ...Object.fromEntries(GUIDE_PATHS.map((p) => [p, `${p.slice(1)}.html`])),
  };
  app.get('*', (req, res) => {
    const file = pages[req.path.replace(/(.)\/+$/, '$1')];
    res.status(file ? 200 : 404).sendFile(path.join(dist, file ?? '404.html'), { headers: { 'Cache-Control': 'no-cache' } });
  });
}

const httpServer = createServer(app);

/** Only accept connections from our own page (or listed origins), so other websites cannot drive the game. */
function originAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients
  if (!PROD) return true;
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || ALLOWED_ORIGINS.includes(origin);
  } catch {
    return false;
  }
}

const io = new Server(httpServer, {
  maxHttpBufferSize: MAX_MESSAGE_BYTES,
  cors: PROD ? (ALLOWED_ORIGINS.length ? { origin: ALLOWED_ORIGINS } : undefined) : { origin: '*' },
  allowRequest: (req, cb) => cb(null, originAllowed(req)),
  connectionStateRecovery: undefined,
});

interface SocketData {
  code?: string;
  playerId?: string;
  /** Room code this socket shows as a TV/presenter screen. */
  watching?: string;
}
type Ack = (res: { ok: true; [k: string]: unknown } | { ok: false; error: string; code?: string }) => void;

/** Trim, cap length (without splitting emoji) and stringify anything a client sends. */
const clean = (s: unknown, max: number) => truncate(String(s ?? '').trim(), max);

const limiters = new Map(Object.entries(EVENT_LIMITS).map(([k, [max, ms]]) => [k, new RateLimiter(max, ms)]));
const roomsPerIp = new RateLimiter(ROOMS_PER_IP, ROOMS_PER_IP_WINDOW_MS);
setInterval(() => {
  limiters.forEach((l) => l.sweep());
  roomsPerIp.sweep();
}, 60_000).unref();

/** This site's address as the player reached it (used when no site URL is set in the panel). */
function siteOrigin(socket: Socket): string | undefined {
  const h = socket.handshake.headers;
  // Same-site requests often carry no Origin header, so fall back to Host (+ the proxy's protocol).
  if (typeof h.origin === 'string' && /^https?:\/\/[^/]+$/.test(h.origin)) return h.origin;
  const host = String(h.host ?? '');
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return undefined;
  const fwd = TRUST_PROXY ? String(h['x-forwarded-proto'] ?? '').split(',')[0].trim() : '';
  const proto = fwd === 'https' || fwd === 'http' ? fwd : socket.handshake.secure ? 'https' : 'http';
  return `${proto}://${host}`;
}

function clientIp(socket: Socket): string {
  if (TRUST_PROXY) {
    const fwd = String(socket.handshake.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return socket.handshake.address;
}

const screenCount = (code: string) => io.sockets.adapter.rooms.get(`w:${code}`)?.size ?? 0;

/** Where the harmony boxes draw their categories from (the owner's list, or the game's own). */
const harmonyOptions = (): engine.HarmonyOptions => ({ pool: harmonyPool(settings.get()) });

/** What the room's owner has unlocked. With accounts off, everything is free and unlimited. */
function perks(room: Room): Perks {
  const s = settings.get();
  const paid = !s.requireAccount || accounts.isPaid(room.ownerEmail);
  return {
    paid,
    maxPlayers: paid ? engine.MAX_PLAYERS : s.freeMaxPlayers,
    hardItemsLocked: !paid && s.hardItemsPaidOnly,
    presenterLocked: !paid && s.presenterPaidOnly,
    freeAvailable: s.freeEnabled !== false,
    hideSuggestions: s.hideSuggestions,
    guessSuggestions: s.guessSuggestions,
    challengeSuggestions: s.challengeSuggestions !== false,
    screens: screenCount(room.state.code),
    contentVersion: 0,
    botAvailable: s.botEnabled !== false,
    harmonyAvailable: s.harmonyEnabled !== false,
    harmonyLocked: !paid && s.harmonyPaidOnly === true,
    harmonySeconds: s.harmonySeconds ?? 30,
    look: lookOf(s),
  };
}

/** Send each player their own redacted view of the room, and screens the spectator view. */
function broadcast(room: Room) {
  const extra = { perks: perks(room), serverNow: Date.now() };
  for (const [, playerId] of room.tokens) {
    io.to(`p:${playerId}`).emit('state:update', { ...engine.viewFor(room.state, playerId), ...extra });
  }
  io.to(`w:${room.state.code}`).emit('screen:update', { ...engine.spectatorView(room.state), ...extra });
}

/** Replace room state, reset the phase timer, and broadcast. */
function commit(room: Room, next: GameState) {
  room.state = next;
  room.lastActivity = Date.now();
  clearTimeout(room.timer);
  if (next.deadline) {
    room.timer = setTimeout(() => {
      try {
        commit(room, engine.timeout(room.state, Date.now()));
      } catch (err) {
        console.error('timer failed', err);
      }
    }, Math.max(0, next.deadline - Date.now()));
  }
  // A computer player's turn: it plays after a short pause (the phase timer stays as a fallback).
  clearTimeout(room.botTimer);
  const due = botDue(next);
  if (due !== null) {
    room.botTimer = setTimeout(() => {
      try {
        const moved = botAct(room.state, Date.now());
        if (moved !== room.state) commit(room, moved);
      } catch (err) {
        console.error('bot move failed', err);
      }
    }, Math.max(0, due - Date.now()));
  }
  broadcast(room);
}

function deleteRoom(room: Room) {
  clearTimeout(room.timer);
  clearTimeout(room.botTimer);
  rooms.delete(room.state.code);
  io.to(`w:${room.state.code}`).emit('screen:closed');
  io.in(`w:${room.state.code}`).socketsLeave(`w:${room.state.code}`);
}

/** Forget a player's reconnect tokens and detach their sockets from the room's channel. */
function dropPlayer(room: Room, playerId: string) {
  for (const [t, id] of room.tokens) if (id === playerId) room.tokens.delete(t);
  io.in(`p:${playerId}`).socketsLeave(`p:${playerId}`);
}

/** A player leaves a room for good (explicitly, or by switching to another room). */
function leaveRoom(room: Room, playerId: string) {
  const next = engine.leave(room.state, playerId, Date.now());
  dropPlayer(room, playerId);
  commit(room, next);
  if (!room.state.players.some((p) => p.connected && !p.left && !p.bot)) deleteRoom(room);
}

function joinSocket(socket: Socket, room: Room, playerId: string) {
  const data = socket.data as SocketData;
  // Moving to a different room or seat: leave the previous one properly.
  if (data.playerId && data.playerId !== playerId) {
    const old = data.code ? rooms.get(data.code) : undefined;
    socket.leave(`p:${data.playerId}`);
    if (old && old.state.players.some((p) => p.id === data.playerId)) {
      try {
        leaveRoom(old, data.playerId);
      } catch (err) {
        console.error('leave on switch failed', err);
      }
    }
  }
  data.code = room.state.code;
  data.playerId = playerId;
  socket.join(`p:${playerId}`);
}

/** Wrap a handler: rate limit, then run, and turn errors into a reply instead of a crash. */
function handle<T>(socket: Socket, event: string, fn: (payload: T, ack: Ack) => void) {
  const limiter = limiters.get(event) ?? limiters.get('default')!;
  return (payload: T, ack?: Ack) => {
    const reply: Ack = typeof ack === 'function' ? ack : () => {};
    if (!limiter.take(`${socket.id}:${event}`)) {
      reply({ ok: false, error: 'طلبات كثيرة، انتظر قليلاً', code: 'rate_limited' });
      return;
    }
    try {
      fn(payload && typeof payload === 'object' ? payload : ({} as T), reply);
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
  const on = <T>(event: string, fn: (payload: T, ack: Ack) => void) =>
    socket.on(event, handle<T>(socket, event, (p: T, ack: Ack) => (refreshDatedAnswers(), fn(p, ack))));
  const myRoom = () => {
    if (!data.code || !data.playerId) throw new engine.GameError('لست داخل غرفة');
    const room = getRoom(data.code);
    if (!room.state.players.some((p) => p.id === data.playerId)) throw new engine.GameError('لست داخل هذه الغرفة');
    return { room, me: data.playerId };
  };

  // ----- Accounts (only used when REQUIRE_ACCOUNT is on) -----

  on<{ accountToken?: string }>('app:config', (p, ack) => {
    ack({ ok: true, config: publicConfig(), account: accounts.fromToken(clean(p.accountToken, 100)) });
  });

  on<{ email: string }>('auth:request-code', (p, ack) => {
    const { email, code } = accounts.requestCode(clean(p.email, 254));
    mailer.sendLoginCode(email, code).catch((err) => console.error('mail failed', err));
    ack({ ok: true, email });
  });

  on<{ email: string; code: string }>('auth:verify', (p, ack) => {
    const { token, account } = accounts.verifyCode(clean(p.email, 254), clean(p.code, 10));
    ack({ ok: true, token, account });
  });

  on<{ accountToken?: string }>('pay:checkout', (p, ack) => {
    // Checked before any await so the error reaches the player through the normal handler.
    const account = accounts.fromToken(clean(p.accountToken, 100));
    if (!account) throw new AccountError('سجّل دخولك بالبريد أولاً', 'unauthorized');
    payments
      .checkout(account.email, siteOrigin(socket))
      .then(({ url }) => ack({ ok: true, url }))
      .catch((err) => {
        ack({ ok: false, error: err instanceof PaymentError ? err.message : 'تعذّر بدء الدفع، حاول لاحقاً' });
        if (!(err instanceof PaymentError)) console.error('checkout failed', err);
      });
  });

  on<{ accountToken: string }>('auth:logout', (p, ack) => {
    accounts.logout(clean(p.accountToken, 100));
    ack({ ok: true });
  });

  // ----- Rooms -----

  on<{ name: string; avatar: string; accountToken?: string }>('room:create', (p, ack) => {
    if (settings.get().maintenance) throw new engine.GameError('اللعبة في صيانة قصيرة، جرّب بعد قليل');
    if (rooms.size >= MAX_ROOMS) throw new engine.GameError('الخادم مشغول الآن، حاول بعد قليل');
    if (!roomsPerIp.take(clientIp(socket))) throw new engine.GameError('أنشأت غرف كثيرة، انتظر قليلاً');
    let ownerEmail: string | undefined;
    if (settings.get().requireAccount) {
      const account = accounts.fromToken(clean(p.accountToken, 100));
      if (!account) throw new AccountError('سجّل دخولك بالبريد لإنشاء غرفة', 'unauthorized');
      accounts.assertCanPlay(account.email);
      ownerEmail = account.email;
    }
    const id = newId();
    const token = newToken();
    const code = newCode();
    const room: Room = {
      state: engine.createGame(code, { id, name: clean(p.name, 40), avatar: clean(p.avatar, 8) }),
      tokens: new Map([[token, id]]),
      lastActivity: Date.now(),
      ownerEmail,
    };
    rooms.set(code, room);
    counters.roomsCreated++;
    joinSocket(socket, room, id);
    ack({ ok: true, code, token });
    broadcast(room);
  });

  on<{ code: string; name: string; avatar: string }>('room:join', (p, ack) => {
    const room = getRoom(clean(p.code, 8));
    const limit = perks(room).maxPlayers;
    if (room.state.phase === 'lobby' && engine.humans(room.state).length >= limit) {
      throw new engine.GameError(`الغرفة المجانية تتسع لـ ${countLabel(limit, 'لاعب', { oblique: true })}. صاحب الغرفة يستطيع الاشتراك لزيادة العدد`);
    }
    const id = newId();
    const token = newToken();
    const next = engine.addPlayer(room.state, { id, name: clean(p.name, 40), avatar: clean(p.avatar, 8) });
    room.tokens.set(token, id);
    joinSocket(socket, room, id);
    ack({ ok: true, code: room.state.code, token });
    commit(room, next);
  });

  on<{ code: string; token: string }>('room:rejoin', (p, ack) => {
    const room = getRoom(clean(p.code, 8));
    const id = room.tokens.get(clean(p.token, 64));
    const player = id ? room.state.players.find((x) => x.id === id) : undefined;
    if (!id || !player || player.left) throw new engine.GameError('انتهت جلستك في هذه الغرفة');
    joinSocket(socket, room, id);
    ack({ ok: true, code: room.state.code });
    commit(room, engine.ensureHost(engine.setConnected(room.state, id, true)));
  });

  // ----- TV / presenter screen: shows the room, is not a player -----

  on<{ code: string }>('screen:watch', (p, ack) => {
    const room = getRoom(clean(p.code, 8));
    if (perks(room).presenterLocked) throw new AccountError('شاشة العرض متاحة للمشتركين', 'payment_required');
    if (data.watching) socket.leave(`w:${data.watching}`);
    if (data.watching !== room.state.code && screenCount(room.state.code) >= MAX_SCREENS_PER_ROOM) {
      throw new engine.GameError('هذه الغرفة معروضة على شاشات كثيرة');
    }
    data.watching = room.state.code;
    socket.join(`w:${room.state.code}`);
    ack({ ok: true, code: room.state.code });
    broadcast(room);
  });

  on('screen:stop', (_p, ack) => {
    const code = data.watching;
    if (code) socket.leave(`w:${code}`);
    data.watching = undefined;
    ack({ ok: true });
    const room = code ? rooms.get(code) : undefined;
    if (room) broadcast(room);
  });

  on('room:leave', (_p, ack) => {
    const { room, me } = myRoom();
    data.code = data.playerId = undefined;
    leaveRoom(room, me);
    ack({ ok: true });
  });

  on<{ playerId: string }>('player:kick', (p, ack) => {
    const { room, me } = myRoom();
    const target = clean(p.playerId, 64);
    const next = engine.kick(room.state, me, target);
    io.to(`p:${target}`).emit('kicked');
    dropPlayer(room, target);
    commit(room, next);
    ack({ ok: true });
  });

  on<{ mode: string }>('room:mode', (p, ack) => {
    const { room, me } = myRoom();
    const mode = clean(p.mode, 20) as GameMode;
    if (mode === 'harmony') {
      if (!perks(room).harmonyAvailable) throw new engine.GameError('صناديق التناغم غير متاحة الآن');
      if (perks(room).harmonyLocked) throw new AccountError('صناديق التناغم 🤝 متاحة للمشتركين', 'payment_required');
    }
    commit(room, engine.setMode(room.state, me, mode, harmonyOptions()));
    ack({ ok: true });
  });

  // ----- «صناديق التناغم» -----

  on<{ count: number }>('harmony:count', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.setHarmonyCount(room.state, me, p.count, harmonyOptions()));
    ack({ ok: true });
  });

  on('harmony:shuffle', (_p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.shuffleHarmony(room.state, me, harmonyOptions()));
    ack({ ok: true });
  });

  on<{ index: number; text: string }>('harmony:category', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.setHarmonyCategory(room.state, me, p.index, clean(p.text, 40)));
    ack({ ok: true });
  });

  on<{ text: string }>('harmony:write', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.writeHarmony(room.state, me, clean(p.text, 80), Date.now()));
    ack({ ok: true });
  });

  on('harmony:next', (_p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.nextHarmonyBox(room.state, me, Date.now()));
    ack({ ok: true });
  });

  on<{ box: number; a: string; b: string }>('harmony:merge', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.mergeHarmony(room.state, me, p.box, clean(p.a, 120), clean(p.b, 120), Date.now()));
    ack({ ok: true });
  });

  on<{ section: string }>('room:section', (p, ack) => {
    const { room, me } = myRoom();
    const asked = clean(p.section, 20);
    if (asked === 'free' && !perks(room).freeAvailable) throw new engine.GameError('اللعب الحر غير متاح الآن');
    // The football section is the Cloudflare server's (this server has no football settings).
    commit(room, engine.setSection(room.state, me, asked === 'free' ? 'free' : 'general'));
    ack({ ok: true });
  });

  // ----- Free play -----

  on<{ text: string }>('free:hide', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.hideFree(room.state, me, clean(p.text, 80), Date.now()));
    ack({ ok: true });
  });

  on<{ text: string }>('free:ask', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.askFree(room.state, me, clean(p.text, 200), Date.now()));
    ack({ ok: true });
  });

  on<{ answer: string }>('free:answer', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.answerFree(room.state, me, clean(p.answer, 12), Date.now()));
    ack({ ok: true });
  });

  on<{ targetId: string; text: string }>('free:guess', (p, ack) => {
    const { room, me } = myRoom();
    const next = engine.guessFree(room.state, me, clean(p.targetId, 64), clean(p.text, 80), Date.now());
    commit(room, next);
    ack({ ok: true, pending: next.phase === 'judging', correct: next.phase === 'judging' ? undefined : next.guesses[next.guesses.length - 1]?.correct });
  });

  on<{ correct: boolean }>('free:judge', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.judgeGuess(room.state, me, p.correct === true, Date.now()));
    ack({ ok: true });
  });

  on('bot:add', (_p, ack) => {
    const { room, me } = myRoom();
    if (!perks(room).botAvailable) throw new engine.GameError('الروبوت غير متاح الآن');
    commit(room, engine.addBot(room.state, me, newId()));
    ack({ ok: true });
  });

  on<{ ready: boolean }>('player:ready', (p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.setReady(room.state, me, p.ready === true));
    ack({ ok: true });
  });

  on('game:start', (_p, ack) => {
    const { room, me } = myRoom();
    const p0 = perks(room);
    if (room.state.mode === 'harmony' && (!p0.harmonyAvailable || p0.harmonyLocked)) {
      commit(room, engine.setMode(room.state, me, 'classic'));
      throw new engine.GameError('صناديق التناغم لم تعد متاحة لهذه الغرفة، فرجعنا للعبة العادية');
    }
    const next = engine.startGame(room.state, me, Date.now(), {
      allowHard: !perks(room).hardItemsLocked,
      // Automated tests only (needs both variables): a known item in the challenge box.
      forceItemId: process.env.ALLOW_TEST_HOOKS === '1' ? process.env.TEST_MYSTERY_ITEM : undefined,
    });
    // Each started game counts against the room creator's free games.
    if (settings.get().requireAccount && room.ownerEmail) accounts.recordGame(room.ownerEmail);
    counters.gamesStarted++;
    // Players dropped for being offline lose their seat.
    for (const p of room.state.players) if (!next.players.some((x) => x.id === p.id)) dropPlayer(room, p.id);
    commit(room, next);
    ack({ ok: true, account: room.ownerEmail ? accounts.view(room.ownerEmail) : null });
  });

  on<{ itemId: string }>('item:hide', (p, ack) => {
    const { room, me } = myRoom();
    const itemId = clean(p.itemId, 40);
    if (ITEMS_BY_ID.get(itemId)?.hard && perks(room).hardItemsLocked) {
      throw new AccountError('الأشياء الصعبة 🔥 متاحة للمشتركين', 'payment_required');
    }
    commit(room, engine.hideItem(room.state, me, itemId, Date.now()));
    ack({ ok: true });
  });

  on<{ text: string }>('question:match', (p, ack) => {
    const { room } = myRoom();
    const text = clean(p.text, 120);
    const result = matchQuestion(text, QUESTIONS, engine.askedAttrs(room.state));
    ack({
      ok: true,
      understood: result.understood,
      candidates: result.candidates.map((c) => ({ id: c.value.id, text: c.value.text, score: c.score })),
    });
  });

  on<{ questionId: string; typed?: string }>('question:confirm', (p, ack) => {
    const { room, me } = myRoom();
    const questionId = clean(p.questionId, 40);
    commit(room, engine.askQuestion(room.state, me, questionId, Date.now()));
    ack({ ok: true });
    // Typed text + the question the player confirmed: used later to add new variants.
    const typed = clean(p.typed, 120);
    if (typed) {
      const line = JSON.stringify({ at: new Date().toISOString(), typed, questionId });
      mkdir(path.dirname(LOG_FILE), { recursive: true }).then(() => appendFile(LOG_FILE, line + '\n')).catch(() => {});
    }
  });

  on<{ targetId: string; itemId: string }>('guess:submit', (p, ack) => {
    const { room, me } = myRoom();
    const next = engine.guess(room.state, me, clean(p.targetId, 64), clean(p.itemId, 40), Date.now());
    const correct = next.guesses[next.guesses.length - 1].correct;
    commit(room, next);
    ack({ ok: true, correct });
  });

  on('guess:skip', (_p, ack) => {
    const { room, me } = myRoom();
    commit(room, engine.skipGuess(room.state, me, Date.now()));
    ack({ ok: true });
  });

  on('room:reset', (_p, ack) => {
    const { room, me } = myRoom();
    const next = engine.resetToLobby(room.state, me, harmonyOptions());
    for (const p of room.state.players) if (!next.players.some((x) => x.id === p.id)) dropPlayer(room, p.id);
    commit(room, next);
    ack({ ok: true });
  });

  on<{ emoji: string }>('reaction', (p, ack) => {
    const { room, me } = myRoom();
    const emoji = clean(p.emoji, 4);
    if (!REACTIONS.includes(emoji)) throw new engine.GameError('رد غير مدعوم');
    for (const [, id] of room.tokens) io.to(`p:${id}`).emit('reaction', { from: me, emoji });
    io.to(`w:${room.state.code}`).emit('reaction', { from: me, emoji });
    ack({ ok: true });
  });

  socket.on('disconnect', () => {
    if (data.watching) {
      const watched = rooms.get(data.watching);
      if (watched) broadcast(watched);
    }
    if (!data.code || !data.playerId) return;
    const room = rooms.get(data.code);
    if (!room) return;
    const id = data.playerId;
    // Only mark offline if no other tab of the same player is still connected.
    if (io.sockets.adapter.rooms.get(`p:${id}`)?.size) return;
    commit(room, engine.setConnected(room.state, id, false, Date.now()));

    // Still gone after a short grace period: pass on the host role, and free the lobby seat.
    setTimeout(() => {
      if (rooms.get(room.state.code) !== room) return;
      const player = room.state.players.find((p) => p.id === id);
      if (!player || player.connected) return;
      try {
        if (room.state.phase === 'lobby') {
          setTimeout(() => {
            const still = room.state.players.find((p) => p.id === id);
            if (rooms.get(room.state.code) === room && still && !still.connected && room.state.phase === 'lobby') {
              leaveRoom(room, id);
            }
          }, LOBBY_GRACE_MS - HOST_GRACE_MS).unref();
        }
        if (room.state.hostId === id) commit(room, engine.ensureHost(room.state));
        if (!room.state.players.some((p) => p.connected && !p.bot)) room.lastActivity = Math.min(room.lastActivity, Date.now() - 2 * 60 * 60 * 1000);
      } catch (err) {
        console.error('grace check failed', err);
      }
    }, HOST_GRACE_MS).unref();
  });
});

// Rooms with no activity for 3 hours are removed (sooner once everyone has gone).
setInterval(() => sweepRooms(), 10 * 60 * 1000).unref();

process.on('uncaughtException', (err) => console.error('uncaught', err));
process.on('unhandledRejection', (err) => console.error('unhandled', err));

httpServer.listen(PORT, () => {
  console.log(`الصندوق server on http://localhost:${PORT}`);
  const s = settings.get();
  console.log(s.requireAccount ? `accounts required: ${s.freeGames} free games, mailer=${config.mailer}` : 'accounts off: anyone can create rooms');
  console.log(config.adminPassword ? 'admin panel: /admin' : 'admin panel off (set ADMIN_PASSWORD)');
});
