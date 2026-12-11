// Minimal Cloudflare types for type-checking in this sandbox only.
// The real project uses @cloudflare/workers-types (see worker/tsconfig.json).
interface D1Result<T = unknown> { results: T[]; success: boolean; meta: { changes?: number; last_row_id?: number } }
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database { prepare(sql: string): D1PreparedStatement; batch(s: D1PreparedStatement[]): Promise<D1Result[]> }
interface R2ObjectBody { body: ReadableStream; httpEtag: string; writeHttpMetadata(h: Headers): void }
interface R2Bucket {
  put(key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string; cacheControl?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(keys: string | string[]): Promise<void>;
}
interface Fetcher { fetch(req: Request): Promise<Response> }
interface ScheduledController { cron: string }
interface ExecutionContext { waitUntil(p: Promise<unknown>): void }
interface ExportedHandler<E> { fetch?(req: Request, env: E, ctx: ExecutionContext): Promise<Response>; scheduled?(c: ScheduledController, env: E, ctx: ExecutionContext): Promise<void> }
interface KVNamespace {
  put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: { metadata?: unknown }): Promise<void>;
  getWithMetadata<M = unknown>(key: string, opts: { type: 'arrayBuffer'; cacheTtl?: number }): Promise<{ value: ArrayBuffer | null; metadata: M | null }>;
  delete(key: string): Promise<void>;
}
