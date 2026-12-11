import { clientIp, HttpError, type Env } from './http';

/**
 * Per-device rate limit. The site has no sign-in, so this is what stops one
 * phone (or a script) from filling the photo store or wiping photos in a loop.
 * Counts live in the login_attempts table (kept under its original name).
 */
export async function limitDevice(
  env: Env,
  req: Request,
  bucket: string,
  max: number,
  windowMs: number,
  message: string,
): Promise<void> {
  const key = `${bucket}:${clientIp(req)}`;
  const now = Date.now();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ?1 AND at > ?2')
    .bind(key, now - windowMs)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= max) throw new HttpError(429, 'rate_limited', message);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO login_attempts (ip, at) VALUES (?1, ?2)').bind(key, now),
    // Keep the table small: drop entries older than a day.
    env.DB.prepare('DELETE FROM login_attempts WHERE at < ?1').bind(now - 24 * 60 * 60 * 1000),
  ]);
}

const HOUR = 60 * 60 * 1000;

export const limits = {
  upload: (env: Env, req: Request) =>
    limitDevice(env, req, 'up', 120, HOUR, 'Too many photos from this device in the last hour. Try again later.'),
  remove: (env: Env, req: Request) =>
    limitDevice(env, req, 'del', 60, HOUR, 'Too many photos deleted from this device in the last hour. Try again later.'),
  sync: (env: Env, req: Request) =>
    limitDevice(env, req, 'sync', 10, HOUR / 4, 'The stock list was just updated. Try again in a few minutes.'),
  feedback: (env: Env, req: Request) =>
    limitDevice(env, req, 'fb', 5, HOUR, 'Too many messages from this device. Try again later.'),
};
