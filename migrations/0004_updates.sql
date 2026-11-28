-- App updates started from the admin panel: what was asked, when, and how it ended.
CREATE TABLE IF NOT EXISTS update_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- update: newest code · rollback: an earlier version · redeploy: rebuild the current code
  kind TEXT NOT NULL,
  -- scheduled → building → done | failed | timeout | cancelled
  status TEXT NOT NULL,
  method TEXT NOT NULL,
  from_version TEXT NOT NULL,
  from_commit TEXT NOT NULL,
  target_commit TEXT NOT NULL DEFAULT '',
  to_version TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  force_devices INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS update_log_status ON update_log (status);
