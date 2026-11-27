-- D1 schema for the Cloudflare version of الصندوق. Replaces the JSON files in data/.

-- Admin-panel settings (one row, JSON).
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Email accounts of room owners.
CREATE TABLE IF NOT EXISTS accounts (
  email TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  games_started INTEGER NOT NULL DEFAULT 0,
  paid_until INTEGER
);

-- Signed-in browsers: sha256(token) → email.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- One pending login code per email (hashed).
CREATE TABLE IF NOT EXISTS login_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

-- Online payment orders.
CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT,
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  days INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  note TEXT
);
CREATE INDEX IF NOT EXISTS orders_provider_ref ON orders (provider_ref);
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at);

-- Admin panel sessions: sha256(token) → expiry.
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);

-- Fixed-window rate limits shared by every Worker instance.
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset INTEGER NOT NULL
);

-- What players typed and which question they confirmed (was data/question-log.jsonl).
CREATE TABLE IF NOT EXISTS question_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  typed TEXT NOT NULL,
  question_id TEXT NOT NULL
);

-- Open rooms, for the admin panel's live numbers (each room keeps its own row up to date).
CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  phase TEXT NOT NULL,
  players_online INTEGER NOT NULL,
  screens INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Running totals (rooms created, games started).
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
INSERT OR IGNORE INTO counters (name, value) VALUES ('roomsCreated', 0), ('gamesStarted', 0), ('startedAt', CAST(strftime('%s','now') AS INTEGER) * 1000);
