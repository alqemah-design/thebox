-- TV pairing: a TV at /tv shows a short number; the room's host types it (or scans the TV's QR)
-- and the TV starts showing that room. Rows live 10 minutes (cleaned hourly).
CREATE TABLE IF NOT EXISTS screen_pairs (
  code TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  room TEXT,
  created_at INTEGER NOT NULL,
  linked_at INTEGER
);
CREATE INDEX IF NOT EXISTS screen_pairs_created ON screen_pairs (created_at);
