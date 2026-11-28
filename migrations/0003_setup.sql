-- Set-up wizard: the admin password chosen in /setup (when no ADMIN_PASSWORD secret is set).
-- One row; PBKDF2-SHA256 hash, never the password itself.
CREATE TABLE IF NOT EXISTS admin_auth (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
