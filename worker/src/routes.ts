import { z } from 'zod';
import type { FeedbackEntry, Item, ItemDetail, ItemsResponse, Photo } from '../../shared/types';
import { LIMITS } from '../../shared/types';
import { limits } from './limits';
import { clientIp, HttpError, imageUrl, json, log, nowIso, readJson, type Env } from './http';
import { photoStore } from './photostore';
import { bumpVersion } from './sync';
import { publicWarehouses } from './warehouses';

// ── Items ────────────────────────────────────────────────

interface ItemRow {
  warehouse: string;
  code: string;
  name: string;
  ref: string | null;
  location: string | null;
  stock: number;
  photo_count: number;
  cover_key: string | null;
}

const ITEM_SELECT = `
SELECT i.warehouse, i.code, i.name, i.ref, i.location, i.stock,
  (SELECT COUNT(*) FROM photos p WHERE p.item_code = i.code) AS photo_count,
  (SELECT p.key_thumb FROM photos p WHERE p.item_code = i.code AND p.is_cover = 1 LIMIT 1) AS cover_key
FROM items i`;

function toItem(env: Env, r: ItemRow): Item {
  return {
    warehouse: r.warehouse,
    code: r.code,
    name: r.name,
    ref: r.ref,
    location: r.location,
    stock: r.stock,
    photoCount: r.photo_count,
    cover: r.cover_key ? imageUrl(env, r.cover_key) : null,
  };
}

async function dataVersion(env: Env): Promise<{ version: string; lastSync: string | null }> {
  const { results } = await env.DB.prepare("SELECT key, value FROM meta WHERE key IN ('data_version', 'last_sync')").all<{ key: string; value: string }>();
  const map = Object.fromEntries(results.map((r) => [r.key, r.value]));
  return { version: map.data_version ?? '0', lastSync: map.last_sync ?? null };
}

export async function listItems(req: Request, env: Env): Promise<Response> {
  const { version, lastSync } = await dataVersion(env);
  const etag = `"v${version}"`;
  // Browsers re-check with If-None-Match; an unchanged list costs one small query.
  if (req.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { etag, 'cache-control': 'no-cache' } });
  }
  const { results } = await env.DB.prepare(`${ITEM_SELECT} WHERE i.active = 1 ORDER BY i.code, i.warehouse`).all<ItemRow>();
  const body: ItemsResponse = {
    items: results.map((r) => toItem(env, r)),
    warehouses: publicWarehouses(env),
    lowStockAt: Number(env.LOW_STOCK_AT) || 5,
    lastSync,
    version,
  };
  return json(body, { headers: { etag, 'cache-control': 'no-cache' } });
}

interface PhotoRow {
  id: string;
  key_full: string;
  key_thumb: string;
  width: number;
  height: number;
  is_cover: number;
  uploaded_by: string;
  created_at: string;
}

function toPhoto(env: Env, r: PhotoRow): Photo {
  return {
    id: r.id,
    thumb: imageUrl(env, r.key_thumb),
    full: imageUrl(env, r.key_full),
    width: r.width,
    height: r.height,
    isCover: r.is_cover === 1,
    uploadedBy: r.uploaded_by,
    createdAt: r.created_at,
  };
}

async function photosFor(env: Env, code: string): Promise<Photo[]> {
  const { results } = await env.DB.prepare('SELECT * FROM photos WHERE item_code = ?1 ORDER BY is_cover DESC, created_at ASC').bind(code).all<PhotoRow>();
  return results.map((r) => toPhoto(env, r));
}

/** One part across every warehouse that stocks it, with its photos. */
export async function getItem(_req: Request, env: Env, code: string): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT warehouse, name, ref, location, stock FROM items WHERE code = ?1 AND active = 1').bind(code).all<{
    warehouse: string;
    name: string;
    ref: string | null;
    location: string | null;
    stock: number;
  }>();
  if (!results.length) throw new HttpError(404, 'item_not_found', `No item with code ${code}.`);
  const order = publicWarehouses(env).map((w) => w.id);
  results.sort((a, b) => order.indexOf(a.warehouse) - order.indexOf(b.warehouse));
  const named = results.find((r) => r.ref) ?? results[0];
  const detail: ItemDetail = {
    code,
    name: named.name,
    ref: named.ref,
    places: results.map((r) => ({ warehouse: r.warehouse, location: r.location, stock: r.stock })),
    photos: await photosFor(env, code),
  };
  return json(detail);
}

// ── Photos ───────────────────────────────────────────────

const ALLOWED = new Map([
  ['image/webp', 'webp'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
]);

/** Checks the file really is the image type it claims, from its first bytes. */
export function sniffImage(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function readImage(form: FormData, field: string, maxBytes: number): Promise<{ bytes: Uint8Array; type: string }> {
  const file = form.get(field);
  if (!file || typeof file === 'string') throw new HttpError(400, 'missing_file', `The upload is missing the ${field} image.`);
  if (file.size > maxBytes) throw new HttpError(413, 'too_large', `The ${field} image is over ${Math.round(maxBytes / 1024)} KB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type || !ALLOWED.has(type)) throw new HttpError(415, 'not_an_image', 'Photos must be JPEG, PNG or WebP images.');
  return { bytes, type };
}

const Dimensions = z.object({
  width: z.coerce.number().int().min(1).max(10_000),
  height: z.coerce.number().int().min(1).max(10_000),
});

export async function addPhoto(req: Request, env: Env, code: string): Promise<Response> {
  const staff = '';
  const item = await env.DB.prepare('SELECT code FROM items WHERE code = ?1 LIMIT 1').bind(code).first();
  if (!item) throw new HttpError(404, 'item_not_found', `No item with code ${code}.`);

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos WHERE item_code = ?1').bind(code).first<{ n: number }>();
  if ((count?.n ?? 0) >= LIMITS.photosPerItem) {
    throw new HttpError(409, 'photo_limit', `An item can have up to ${LIMITS.photosPerItem} photos. Delete one first.`);
  }
  await limits.upload(env, req);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, 'bad_form', 'The upload could not be read. Try again.');
  }
  const dims = Dimensions.safeParse({ width: form.get('width'), height: form.get('height') });
  if (!dims.success) throw new HttpError(400, 'invalid', 'The photo size is missing.');
  const full = await readImage(form, 'full', LIMITS.fullMaxBytes);
  const thumb = await readImage(form, 'thumb', LIMITS.thumbMaxBytes);

  const id = crypto.randomUUID();
  const keyFull = `p/${id}/full.${ALLOWED.get(full.type)}`;
  const keyThumb = `p/${id}/thumb.${ALLOWED.get(thumb.type)}`;
  const store = photoStore(env);
  await Promise.all([
    store.put(keyFull, full.bytes, full.type, { item: code }),
    store.put(keyThumb, thumb.bytes, thumb.type, { item: code }),
  ]);

  const isCover = (count?.n ?? 0) === 0 ? 1 : 0;
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO photos (id, item_code, key_full, key_thumb, width, height, bytes, is_cover, uploaded_by, staff_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)',
    ).bind(id, code, keyFull, keyThumb, dims.data.width, dims.data.height, full.bytes.length + thumb.bytes.length, isCover, staff, null, nowIso()),
    bumpVersion(env),
  ]);
  log('info', 'photo_added', { code, id, ip: clientIp(req), bytes: full.bytes.length });
  return json({ photos: await photosFor(env, code) }, { status: 201 });
}

async function photoOrThrow(env: Env, id: string): Promise<PhotoRow & { item_code: string }> {
  const row = await env.DB.prepare('SELECT * FROM photos WHERE id = ?1').bind(id).first<PhotoRow & { item_code: string }>();
  if (!row) throw new HttpError(404, 'photo_not_found', 'That photo was already deleted.');
  return row;
}

export async function deletePhoto(req: Request, env: Env, id: string): Promise<Response> {
  const row = await photoOrThrow(env, id);
  await limits.remove(env, req);
  await photoStore(env).delete([row.key_full, row.key_thumb]);
  const statements = [env.DB.prepare('DELETE FROM photos WHERE id = ?1').bind(id), bumpVersion(env)];
  if (row.is_cover === 1) {
    statements.splice(
      1,
      0,
      env.DB.prepare(
        'UPDATE photos SET is_cover = 1 WHERE id = (SELECT id FROM photos WHERE item_code = ?1 ORDER BY created_at ASC LIMIT 1)',
      ).bind(row.item_code),
    );
  }
  await env.DB.batch(statements);
  log('info', 'photo_deleted', { code: row.item_code, id, ip: clientIp(req) });
  return json({ photos: await photosFor(env, row.item_code) });
}

export async function setCover(_req: Request, env: Env, id: string): Promise<Response> {
  const row = await photoOrThrow(env, id);
  await env.DB.batch([
    env.DB.prepare('UPDATE photos SET is_cover = CASE WHEN id = ?1 THEN 1 ELSE 0 END WHERE item_code = ?2').bind(id, row.item_code),
    bumpVersion(env),
  ]);
  return json({ photos: await photosFor(env, row.item_code) });
}

/** Serves photos from R2. Keys are random and never reused, so they cache forever. */
export async function serveImage(req: Request, env: Env, key: string): Promise<Response> {
  if (!/^p\/[0-9a-f-]{36}\/(full|thumb)\.(webp|jpg|png)$/.test(key)) throw new HttpError(404, 'not_found', 'No such photo.');
  const cache = (globalThis as { caches?: CacheStorage & { default?: Cache } }).caches?.default;
  const cached = cache ? await cache.match(req) : undefined;
  if (cached) return cached;

  const obj = await photoStore(env).get(key);
  if (!obj) throw new HttpError(404, 'not_found', 'No such photo.');
  const headers = new Headers({ 'content-type': obj.contentType });
  headers.set('etag', obj.etag);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('x-content-type-options', 'nosniff');
  const res = new Response(obj.body, { headers });
  if (cache) await cache.put(req, res.clone()).catch(() => undefined);
  return res;
}

// ── Feedback ─────────────────────────────────────────────

const FeedbackBody = z.object({
  name: z.string().trim().max(80).optional().transform((v) => v || null),
  email: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email or leave it empty'),
  kind: z.enum(['suggestion', 'bug', 'other']),
  message: z.string().trim().min(3, 'Write a few words').max(2000),
});

export async function sendFeedback(req: Request, env: Env): Promise<Response> {
  const body = await readJson(req, FeedbackBody);
  await limits.feedback(env, req);
  await env.DB.prepare('INSERT INTO feedback (name, email, kind, message, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(body.name, body.email, body.kind, body.message, nowIso())
    .run();
  return json({ ok: true }, { status: 201 });
}

export async function listFeedback(_req: Request, env: Env): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT 200').all<{
    id: number;
    name: string | null;
    email: string | null;
    kind: FeedbackEntry['kind'];
    message: string;
    created_at: string;
  }>();
  const entries: FeedbackEntry[] = results.map((r) => ({ id: r.id, name: r.name, email: r.email, kind: r.kind, message: r.message, createdAt: r.created_at }));
  return json({ entries });
}

export async function deleteFeedback(_req: Request, env: Env, id: string): Promise<Response> {
  await env.DB.prepare('DELETE FROM feedback WHERE id = ?1').bind(Number(id)).run();
  return json({ ok: true });
}
