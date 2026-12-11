-- Items copied from the Google Sheet. The sheet stays the source of truth.
CREATE TABLE items (
  code         TEXT PRIMARY KEY,
  name         TEXT NOT NULL,          -- description with the "(ref)" prefix removed
  ref          TEXT,                   -- maker's part number from "(12036) ..."
  location     TEXT,                   -- NULL when blank, #N/A or "Not defined"
  stock        REAL NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1, -- 0 when the row left the sheet; photos are kept
  updated_at   TEXT NOT NULL
);

CREATE TABLE photos (
  id           TEXT PRIMARY KEY,
  item_code    TEXT NOT NULL,
  key_full     TEXT NOT NULL,
  key_thumb    TEXT NOT NULL,
  width        INTEGER NOT NULL,
  height       INTEGER NOT NULL,
  bytes        INTEGER NOT NULL,
  is_cover     INTEGER NOT NULL DEFAULT 0,
  uploaded_by  TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX photos_item ON photos (item_code, created_at);
CREATE INDEX photos_cover ON photos (is_cover, item_code);

CREATE TABLE feedback (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT,
  email        TEXT,
  kind         TEXT NOT NULL,
  message      TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

CREATE TABLE login_attempts (
  ip           TEXT NOT NULL,
  at           INTEGER NOT NULL
);
CREATE INDEX login_attempts_ip ON login_attempts (ip, at);

CREATE TABLE meta (
  key          TEXT PRIMARY KEY,
  value        TEXT NOT NULL
);
INSERT INTO meta (key, value) VALUES ('data_version', '1');
