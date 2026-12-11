import { errorResponse, HttpError, json, log, type Env } from './http';
import { addPhoto, deleteFeedback, deletePhoto, getItem, listFeedback, listItems, sendFeedback, serveImage, setCover } from './routes';
import { limits } from './limits';
import { syncSheet } from './sync';

type Handler = (req: Request, env: Env, param: string) => Promise<Response>;

// A small router: method + path pattern. ":p" captures one path segment,
// "*p" captures the rest of the path.
const routes: [string, RegExp, Handler][] = [];
function route(method: string, pattern: string, handler: Handler) {
  const re = pattern
    .replace(/\*\w+/, '(.+)')
    .replace(/:\w+/, '([^/]+)');
  routes.push([method, new RegExp(`^${re}$`), handler]);
}

route('GET', '/api/health', async () => json({ ok: true }));
route('GET', '/api/items', (req, env) => listItems(req, env));
route('GET', '/api/items/:code', (req, env, code) => getItem(req, env, code));
route('POST', '/api/items/:code/photos', (req, env, code) => addPhoto(req, env, code));
route('DELETE', '/api/photos/:id', (req, env, id) => deletePhoto(req, env, id));
route('POST', '/api/photos/:id/cover', (req, env, id) => setCover(req, env, id));
route('POST', '/api/sync', async (req, env) => {
  await limits.sync(env, req);
  return json(await syncSheet(env, true));
});
route('POST', '/api/feedback', (req, env) => sendFeedback(req, env));
route('GET', '/api/feedback', (req, env) => listFeedback(req, env));
route('DELETE', '/api/feedback/:id', (req, env, id) => deleteFeedback(req, env, id));
route('GET', '/img/*key', (req, env, key) => serveImage(req, env, key));

export async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  try {
    let pathMatched = false;
    for (const [method, re, handler] of routes) {
      const m = url.pathname.match(re);
      if (!m) continue;
      pathMatched = true;
      if (method !== req.method && !(method === 'GET' && req.method === 'HEAD')) continue;
      return await handler(req, env, m[1] ? decodeURIComponent(m[1]) : '');
    }
    if (pathMatched) throw new HttpError(405, 'method_not_allowed', 'This action is not allowed here.');
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/img/')) throw new HttpError(404, 'not_found', 'Not found.');
    if (env.ASSETS) return env.ASSETS.fetch(req);
    throw new HttpError(404, 'not_found', 'Not found.');
  } catch (err) {
    return errorResponse(err);
  }
}

export default {
  fetch: (req: Request, env: Env) => handle(req, env),
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      syncSheet(env).catch((err) => log('error', 'sync_failed', { message: err instanceof Error ? err.message : String(err) })),
    );
  },
} satisfies ExportedHandler<Env>;
