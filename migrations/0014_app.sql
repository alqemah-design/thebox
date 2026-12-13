-- The phone app (App Store / Google Play through RevenueCat).
-- Each account's id at RevenueCat: a random id, so the stores and RevenueCat never see the player's email.
CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
