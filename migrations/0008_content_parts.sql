-- Game content in parts: one row per part (meta, questions, items:<section>), or several rows
-- ("chunks") for a big part. Replaces the single-row `content` table, which is kept as it was:
-- the Worker copies it here on first use (and again if an older app version saved into it).
-- The row part = 'legacy' records which save of the old table was copied last.
CREATE TABLE IF NOT EXISTS content_parts (
  part TEXT NOT NULL,
  chunk INTEGER NOT NULL DEFAULT 0,
  json TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (part, chunk)
);
