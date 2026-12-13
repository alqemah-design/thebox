-- Sharing and invitations, per day (Riyadh time): how often players share the result picture, and
-- how many guests open a room of their own. Counts only: nothing personal. New table only, so the
-- statement can run twice.
CREATE TABLE IF NOT EXISTS daily_events (
  day TEXT NOT NULL,
  name TEXT NOT NULL, -- share_opened | share_done | guest_seen | guest_cta | room_created:share|guest|direct
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name)
);
