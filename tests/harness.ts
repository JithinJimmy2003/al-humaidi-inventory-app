// Test stand-ins for Cloudflare D1 and R2, so the real Worker code runs in
// Node. D1 is SQLite underneath, so node:sqlite gives the same SQL behaviour.
// Used by the automated tests and the local preview server only.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Env } from '../worker/src/http';

class Statement {
  constructor(
    private db: DatabaseSync,
    public sql: string,
    public params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new Statement(this.db, this.sql, params);
  }
  private args() {
    // D1 uses ?1, ?2 … ; node:sqlite accepts the same numbered style.
    return this.params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p)) as never[];
  }
  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.args()) as T) ?? null;
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.args()) as T[], success: true, meta: {} };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args());
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function createD1(migrationsDir: string) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  }
  const d1 = {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    raw: db,
  };
  return d1;
}

export function createR2() {
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  return {
    store,
    async put(key: string, bytes: Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) {
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
    },
    async get(key: string) {
      const o = store.get(key);
      if (!o) return null;
      return {
        body: o.bytes,
        httpEtag: `"${o.bytes.length}"`,
        writeHttpMetadata: (h: Headers) => o.contentType && h.set('content-type', o.contentType),
      };
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
  };
}

export function createKV() {
  const store = new Map<string, { bytes: Uint8Array; metadata: unknown }>();
  return {
    store,
    async put(key: string, bytes: Uint8Array, opts?: { metadata?: unknown }) {
      store.set(key, { bytes, metadata: opts?.metadata });
    },
    async getWithMetadata(key: string) {
      const o = store.get(key);
      if (!o) return { value: null, metadata: null };
      return { value: o.bytes.buffer.slice(o.bytes.byteOffset, o.bytes.byteOffset + o.bytes.byteLength), metadata: o.metadata };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

export function createEnv(overrides: Partial<Env> = {}, opts: { storage?: 'kv' | 'r2' } = {}) {
  const DB = createD1(new URL('../worker/migrations', import.meta.url).pathname);
  const PHOTOS = createR2();
  const PHOTOS_KV = createKV();
  const env = {
    DB,
    ...(opts.storage === 'r2' ? { PHOTOS } : { PHOTOS_KV }),
    SHEET_ID: 'test-sheet',
    WAREHOUSES: JSON.stringify(WAREHOUSES),
    LOW_STOCK_AT: '5',
    PUBLIC_IMAGE_BASE: '',
    ...overrides,
  };
  return env as unknown as Env & { DB: typeof DB; PHOTOS: typeof PHOTOS; PHOTOS_KV: typeof PHOTOS_KV; photoCount: () => number };
}

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
export const FIXTURE_CSV = fixture('sheet.csv');
export const WH211_CSV = fixture('wh211.csv');
export const WH212_CSV = fixture('wh212.csv');

export const WAREHOUSES = [
  { id: 'main', label: 'Main store', short: 'Main', sheet: 'Sheet1' },
  { id: '211', label: 'New warehouse 211', short: '211', gid: '499875085' },
  { id: '212', label: 'Abuman warehouse 212', short: '212', gid: '2121238331' },
];

/** Stands in for Google Sheets: answers each tab's CSV export by gid or name. */
export function fakeSheets(tabs: { main?: string; '211'?: string | null; '212'?: string } = {}) {
  const csv = { main: tabs.main ?? FIXTURE_CSV, '211': tabs['211'] === undefined ? WH211_CSV : tabs['211'], '212': tabs['212'] ?? WH212_CSV };
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = url.includes('gid=499875085') ? csv['211'] : url.includes('gid=2121238331') ? csv['212'] : csv.main;
    if (body === null) return new Response('<html>sign in</html>', { headers: { 'content-type': 'text/html' } });
    return new Response(body, { headers: { 'content-type': 'text/csv' } });
  }) as typeof fetch;
}
