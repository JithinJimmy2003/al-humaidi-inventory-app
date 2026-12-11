import type { ZodType, ZodTypeDef } from 'zod';

export interface Env {
  DB: D1Database;
  /** Optional R2 bucket for photos; used instead of KV when bound. */
  PHOTOS?: R2Bucket;
  /** Workers KV namespace for photos (free plan, no card needed). */
  PHOTOS_KV?: KVNamespace;
  ASSETS?: Fetcher;
  SHEET_ID: string;
  /** JSON list of warehouses; see wrangler.toml. */
  WAREHOUSES?: string;
  LOW_STOCK_AT: string;
  PUBLIC_IMAGE_BASE?: string;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const BASE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
};

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(BASE_HEADERS);
  new Headers(init.headers).forEach((v, k) => headers.set(k, v));
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return json({ error: err.message, code: err.code }, { status: err.status });
  }
  log('error', 'unhandled', { message: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined });
  return json({ error: 'Something went wrong on the server. Try again in a minute.', code: 'internal' }, { status: 500 });
}

export async function readJson<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, 'bad_json', 'The request body must be JSON.');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new HttpError(400, 'invalid', `${first.path.join('.') || 'body'}: ${first.message}`);
  }
  return parsed.data;
}

export function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
}

/** One JSON line per event, so Workers Logs can filter on fields. */
export function log(level: 'info' | 'warn' | 'error', event: string, data: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, event, ...data });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function imageUrl(env: Env, key: string): string {
  const base = (env.PUBLIC_IMAGE_BASE ?? '').replace(/\/+$/, '');
  return base ? `${base}/${key}` : `/img/${key}`;
}

export const nowIso = () => new Date().toISOString();
