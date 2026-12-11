import type { SyncResult } from '../../shared/types';
import { HttpError, log, nowIso, type Env } from './http';
import { parseSheet, sheetCsvUrl, type SheetItem } from './sheet';
import { warehouses, type WarehouseConfig } from './warehouses';

// D1's free plan allows 50 queries per request and 100 bound values per
// query, so rows go in as one JSON value per chunk instead of one query each.
const CHUNK = 400;

const UPSERT = `
INSERT INTO items (warehouse, code, name, ref, location, stock, active, updated_at)
SELECT ?3, json_extract(j.value, '$.c'), json_extract(j.value, '$.n'), json_extract(j.value, '$.r'),
       json_extract(j.value, '$.l'), json_extract(j.value, '$.s'), 1, ?2
FROM json_each(?1) AS j WHERE true
ON CONFLICT (warehouse, code) DO UPDATE SET
  name = excluded.name, ref = excluded.ref, location = excluded.location,
  stock = excluded.stock, active = 1, updated_at = excluded.updated_at
WHERE items.name IS NOT excluded.name OR items.ref IS NOT excluded.ref
   OR items.location IS NOT excluded.location OR items.stock IS NOT excluded.stock
   OR items.active = 0`;

const DEACTIVATE = `
UPDATE items SET active = 0, updated_at = ?2
WHERE warehouse = ?3 AND active = 1 AND code NOT IN (SELECT value FROM json_each(?1))`;

const setMeta = (env: Env, key: string, value: string) =>
  env.DB.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(key, value);

async function digest(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function fetchSheetCsv(env: Env, wh: WarehouseConfig, fetcher: typeof fetch = fetch): Promise<string> {
  const res = await fetcher(sheetCsvUrl(env.SHEET_ID, wh), { headers: { accept: 'text/csv' } });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || type.includes('text/html')) {
    throw new HttpError(502, 'sheet_unreachable', `Google Sheets did not return the ${wh.label} tab. Check the sheet is shared as "Anyone with the link — Viewer" and the tab still exists.`);
  }
  return res.text();
}

export function bumpVersion(env: Env): D1PreparedStatement {
  return env.DB.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'data_version'");
}

/** Copies one warehouse tab into D1. Writes only rows that changed. */
export async function syncWarehouse(env: Env, wh: WarehouseConfig, csv: string, force = false): Promise<Omit<SyncResult, 'failed'>> {
  const hash = await digest(csv);
  const hashKey = `sheet_hash:${wh.id}`;
  const prev = await env.DB.prepare('SELECT value FROM meta WHERE key = ?1').bind(hashKey).first<{ value: string }>();
  const { items, duplicates } = parseSheet(csv);

  if (!force && prev?.value === hash) return { changed: false, items: items.length, written: 0, deactivated: 0 };
  if (items.length === 0) {
    // An empty export almost always means a Google error, not an empty warehouse.
    throw new HttpError(502, 'sheet_empty', `The ${wh.label} tab came back empty, so nothing was changed.`);
  }

  const now = nowIso();
  const compact = (i: SheetItem) => ({ c: i.code, n: i.name, r: i.ref, l: i.location, s: i.stock });
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    statements.push(env.DB.prepare(UPSERT).bind(JSON.stringify(items.slice(i, i + CHUNK).map(compact)), now, wh.id));
  }
  statements.push(env.DB.prepare(DEACTIVATE).bind(JSON.stringify(items.map((i) => i.code)), now, wh.id));
  const results = await env.DB.batch(statements);

  const written = results.slice(0, -1).reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
  const deactivated = results[results.length - 1].meta?.changes ?? 0;
  const after = [setMeta(env, hashKey, hash)];
  if (written + deactivated > 0) after.push(bumpVersion(env));
  await env.DB.batch(after);

  log('info', 'sync', { warehouse: wh.id, items: items.length, written, deactivated, duplicates: duplicates.length });
  return { changed: written + deactivated > 0, items: items.length, written, deactivated };
}

/**
 * Syncs every warehouse. One unreadable tab doesn't stop the others; it is
 * reported in `failed` and its items are left as they were.
 */
export async function syncSheet(env: Env, force = false, fetcher?: typeof fetch): Promise<SyncResult> {
  const list = warehouses(env);
  const csvs = await Promise.allSettled(list.map((wh) => fetchSheetCsv(env, wh, fetcher)));
  const total: SyncResult = { changed: false, items: 0, written: 0, deactivated: 0, failed: [] };
  for (let i = 0; i < list.length; i++) {
    const wh = list[i];
    const got = csvs[i];
    try {
      if (got.status === 'rejected') throw got.reason;
      const r = await syncWarehouse(env, wh, got.value, force);
      total.changed ||= r.changed;
      total.items += r.items;
      total.written += r.written;
      total.deactivated += r.deactivated;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      total.failed.push({ warehouse: wh.id, error });
      log('error', 'sync_failed', { warehouse: wh.id, error });
    }
  }
  await setMeta(env, 'last_sync', nowIso()).run();
  if (total.failed.length === list.length) throw new HttpError(502, 'sheet_unreachable', total.failed[0].error);
  return total;
}
