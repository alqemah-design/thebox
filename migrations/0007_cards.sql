-- Power cards: how often each card is used per day (Riyadh time), for the admin statistics.
CREATE TABLE IF NOT EXISTS card_uses (
  day TEXT NOT NULL,
  card TEXT NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, card)
);
