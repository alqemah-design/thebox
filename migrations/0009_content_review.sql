-- What players typed that the content does not have yet, for the AI review in the admin panel
-- («🤖 الاقتراحات»). Grouped by normalized text; no player name, no room code.
--   kind    item | question
--   source  hide (typed while hiding, then picked another thing) | guess (typed while guessing)
--           | free (free play: the thing hidden or the question asked)
CREATE TABLE IF NOT EXISTS player_terms (
  kind TEXT NOT NULL,
  norm TEXT NOT NULL,
  typed TEXT NOT NULL,
  source TEXT NOT NULL,
  picked_id TEXT,
  count INTEGER NOT NULL DEFAULT 1,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  PRIMARY KEY (kind, norm)
);
CREATE INDEX IF NOT EXISTS player_terms_status ON player_terms (status, count);

-- Suggestions the AI made (from what players typed, or generated), each waiting for the owner's
-- approval. data is JSON: a new thing with its answers, a new question with its answers, or another
-- name / wording for an existing thing / question.
CREATE TABLE IF NOT EXISTS content_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  origin TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS content_suggestions_key ON content_suggestions (kind, action, key);
CREATE INDEX IF NOT EXISTS content_suggestions_status ON content_suggestions (status, created_at);
