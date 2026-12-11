-- Plans, section packs, coupons and gifts. New tables only, so every statement can run twice.

-- What each order bought, beside the order itself (orders from before this file have none: a
-- subscription of `orders.days`).
CREATE TABLE IF NOT EXISTS order_details (
  order_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,            -- plan | pack | gift
  item TEXT NOT NULL,            -- plan id (night, week, month, year) or section id
  coupon TEXT,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  vat_minor INTEGER NOT NULL DEFAULT 0,
  gift_code TEXT,
  refunded_at INTEGER
);

-- Sections an account bought on their own, for good.
CREATE TABLE IF NOT EXISTS account_packs (
  email TEXT NOT NULL,
  section TEXT NOT NULL,
  order_id TEXT,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (email, section)
);

-- Discount codes made in the admin panel.
CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  percent INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 0, -- 0 = no limit
  used INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  plans TEXT NOT NULL DEFAULT '',      -- comma list of plan ids and pack:<section>; empty = everything
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- Gift codes: bought by a player (order_id) or made by the owner, redeemed once.
CREATE TABLE IF NOT EXISTS gift_codes (
  code TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  days INTEGER NOT NULL,
  order_id TEXT,
  buyer_email TEXT,
  created_at INTEGER NOT NULL,
  redeemed_by TEXT,
  redeemed_at INTEGER,
  void INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gift_codes_order ON gift_codes (order_id);

-- The end date each subscriber was last reminded about (one email per end date).
CREATE TABLE IF NOT EXISTS account_reminders (
  email TEXT PRIMARY KEY,
  paid_until INTEGER NOT NULL
);
