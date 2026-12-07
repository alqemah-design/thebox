-- What the everyday section held (property ids and thing ids, JSON arrays) when instructions were
-- copied for an outside AI, an export was made, or Claude wrote answers. A suggestion keeps the id
-- (data.ref), so at approval the panel knows which questions / things were added after it was
-- written and asks the owner for those answers instead of taking them as «لا». Only the newest are kept.
CREATE TABLE IF NOT EXISTS content_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attrs TEXT NOT NULL,
  items TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
