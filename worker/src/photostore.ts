import { HttpError, type Env } from './http';

/**
 * Where photo files live. Workers KV is the default because it needs no card
 * on Cloudflare's free plan (1 GB, 1,000 writes and 100,000 reads a day).
 * If an R2 bucket is bound as PHOTOS (after turning on R2), it is used instead.
 */
export interface PhotoStore {
  put(key: string, bytes: Uint8Array, contentType: string, meta: Record<string, string>): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream | ArrayBuffer; contentType: string; etag: string } | null>;
  delete(keys: string[]): Promise<void>;
}

function kvStore(kv: KVNamespace): PhotoStore {
  return {
    async put(key, bytes, contentType, meta) {
      await kv.put(key, bytes, { metadata: { contentType, ...meta } });
    },
    async get(key) {
      const { value, metadata } = await kv.getWithMetadata<{ contentType?: string }>(key, { type: 'arrayBuffer', cacheTtl: 86_400 });
      if (!value) return null;
      return { body: value, contentType: metadata?.contentType ?? 'application/octet-stream', etag: `"${key.split('/')[1]}"` };
    },
    async delete(keys) {
      await Promise.all(keys.map((k) => kv.delete(k)));
    },
  };
}

function r2Store(bucket: R2Bucket): PhotoStore {
  return {
    async put(key, bytes, contentType, meta) {
      await bucket.put(key, bytes, { httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: meta });
    },
    async get(key) {
      const obj = await bucket.get(key);
      if (!obj) return null;
      const h = new Headers();
      obj.writeHttpMetadata(h);
      return { body: obj.body, contentType: h.get('content-type') ?? 'application/octet-stream', etag: obj.httpEtag };
    },
    async delete(keys) {
      await bucket.delete(keys);
    },
  };
}

export function photoStore(env: Env): PhotoStore {
  if (env.PHOTOS) return r2Store(env.PHOTOS);
  if (env.PHOTOS_KV) return kvStore(env.PHOTOS_KV);
  throw new HttpError(503, 'storage_not_configured', 'Photo storage is not set up. Bind a KV namespace as PHOTOS_KV in wrangler.toml.');
}
