-- Messages sent from the «راسلنا» page (/contact). New table only, so every statement can run twice.
-- The owner reads them in the admin panel; each is also emailed to the contact address when mail works.
CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  topic TEXT NOT NULL,            -- idea | problem | payment | delete | other
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', -- empty = the sender wants no reply
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', -- new | done
  mailed INTEGER NOT NULL DEFAULT 0   -- 1 = forwarded to the contact address
);

CREATE INDEX IF NOT EXISTS contact_messages_status ON contact_messages (status, created_at);
