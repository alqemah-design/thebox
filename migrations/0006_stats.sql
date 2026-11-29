-- Statistics for the admin panel and the list of questions the game did not understand.

-- One row per room (a room code can be reused later, so rows have their own id). Kept after the
-- room closes: when it was created and closed, how many joined, rounds played and time in rounds.
CREATE TABLE IF NOT EXISTS room_history (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  ended_at INTEGER,
  players INTEGER NOT NULL DEFAULT 1,
  max_players INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  games_finished INTEGER NOT NULL DEFAULT 0,
  play_ms INTEGER NOT NULL DEFAULT 0,
  questions INTEGER NOT NULL DEFAULT 0,
  screens INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS room_history_created ON room_history (created_at);

-- Visitors per day (Riyadh time): each browser counts once a day. No cookie, nothing personal.
CREATE TABLE IF NOT EXISTS daily_visits (
  day TEXT PRIMARY KEY,
  visitors INTEGER NOT NULL DEFAULT 0,
  new_visitors INTEGER NOT NULL DEFAULT 0
);

-- Questions players typed that the game did not understand, grouped by their normalized text,
-- for the owner to add as wordings of existing questions (or collect as ideas for new ones).
CREATE TABLE IF NOT EXISTS unmatched_questions (
  norm TEXT PRIMARY KEY,
  typed TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  guess_id TEXT,
  picked_id TEXT,
  status TEXT NOT NULL DEFAULT 'new'
);
CREATE INDEX IF NOT EXISTS unmatched_status ON unmatched_questions (status, last_at);
