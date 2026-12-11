-- Items now belong to a warehouse: the main store (Sheet1), New warehouse 211
-- and Abuman warehouse 212. The same part code can be in several warehouses.
-- Photos stay keyed by part code, so one photo shows in every warehouse.
CREATE TABLE items_v2 (
  warehouse    TEXT NOT NULL,
  code         TEXT NOT NULL,
  name         TEXT NOT NULL,
  ref          TEXT,
  location     TEXT,
  stock        REAL NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (warehouse, code)
);
INSERT INTO items_v2 (warehouse, code, name, ref, location, stock, active, updated_at)
  SELECT 'main', code, name, ref, location, stock, active, updated_at FROM items;
DROP TABLE items;
ALTER TABLE items_v2 RENAME TO items;
CREATE INDEX items_code ON items (code);

-- Each warehouse keeps its own change check from now on.
DELETE FROM meta WHERE key = 'sheet_hash';
