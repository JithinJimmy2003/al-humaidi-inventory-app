-- Individual staff accounts. Until the first account exists, staff sign in
-- with the shared STAFF_PASSWORD; after that, only accounts work.
CREATE TABLE staff (
  id             TEXT PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name           TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('admin', 'staff')),
  password_hash  TEXT NOT NULL,          -- pbkdf2$<iterations>$<salt>$<hash>
  active         INTEGER NOT NULL DEFAULT 1,
  token_version  INTEGER NOT NULL DEFAULT 1, -- raised to sign a person out everywhere
  must_change    INTEGER NOT NULL DEFAULT 0, -- set when an admin chose the password
  created_at     TEXT NOT NULL,
  last_login_at  TEXT
);

ALTER TABLE photos ADD COLUMN staff_id TEXT;
