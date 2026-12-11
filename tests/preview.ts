// Local preview for this sandbox: builds the React app with esbuild and serves
// it next to the real Worker code, with SQLite standing in for D1 and memory
// for R2. On your own computer, use `npm run dev:web` + `npm run dev:api`.
//   node --import tsx tests/preview.ts [--big]
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { handle } from '../worker/src/index';
import { syncSheet } from '../worker/src/sync';
import { createEnv, fakeSheets, FIXTURE_CSV } from './harness';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'tests/.preview');
const PORT = Number(process.env.PORT ?? 4173);

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'assets'), { recursive: true });
cpSync(join(root, 'web/public'), out, { recursive: true });
await build({
  entryPoints: [join(root, 'web/src/main.tsx')],
  bundle: true,
  minify: true,
  format: 'esm',
  jsx: 'automatic',
  target: 'es2022',
  outfile: join(out, 'assets/app.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});
const html = readFileSync(join(root, 'web/index.html'), 'utf8')
  .replace('<script type="module" src="/src/main.tsx"></script>', '<script type="module" src="/assets/app.js"></script>')
  .replace('</head>', '  <link rel="stylesheet" href="/assets/app.css" />\n  </head>');
writeFileSync(join(out, 'index.html'), html);

// Optional: a larger synthetic list (≈1,700 rows) to check scrolling speed.
let csv = FIXTURE_CSV;
if (process.argv.includes('--big')) {
  const lines = FIXTURE_CSV.trim().split('\n');
  const body = lines.slice(2);
  const extra: string[] = [];
  for (let n = 0; extra.length < 1700; n++) {
    for (const l of body) extra.push(l.replace(/^"([^"]+)"/, `"$1-${n}"`));
  }
  csv = [lines[0], lines[1], ...extra.slice(0, 1700)].join('\n');
}

const env = createEnv();
const sheets = fakeSheets({ main: csv });
await syncSheet(env, false, sheets);
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
  String(input).includes('docs.google.com') ? sheets(input) : realFetch(input, init)) as typeof fetch;

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.map': 'application/json' };

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/img/')) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(url, { method: req.method, headers: req.headers as HeadersInit, body: body && req.method !== 'GET' ? body : undefined });
    const r = await handle(request, env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  let file = join(out, url.pathname);
  if (!existsSync(file) || url.pathname === '/') file = join(out, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(PORT, () => console.log(`preview on http://localhost:${PORT} (staff password: counter-2026)`));
