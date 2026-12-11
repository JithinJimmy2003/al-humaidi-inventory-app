// Builds a single-page, clickable preview of the real app with sample data.
//   node --import tsx tests/demo/build.ts out.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { handle } from '../../worker/src/index';
import { syncSheet } from '../../worker/src/sync';
import { createEnv, fakeSheets } from '../harness';

const root = new URL('../..', import.meta.url).pathname;
const out = process.argv[2] ?? '/tmp/preview.html';
const dataUri = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString('base64')}`;

// The same sample rows the tests use, run through the real sync and API.
const env = createEnv();
await syncSheet(env, false, fakeSheets());
const items = await (await handle(new Request('https://x/api/items'), env)).json();

const photos = {
  BM020ABL: dataUri(process.env.POT_PHOTO ?? join(root, 'web/public/hero/blast-pot.webp'), 'image/webp'),
  BM050ABL: dataUri(process.env.POT_PHOTO ?? join(root, 'web/public/hero/blast-pot.webp'), 'image/webp'),
  SBHN3702: dataUri(process.env.HELMET_PHOTO ?? join(root, 'web/public/hero/blast-helmet.webp'), 'image/webp'),
};

const result = await build({
  stdin: { contents: "import './tests/demo/shim';\nimport './web/src/main';", resolveDir: root, loader: 'ts' },
  bundle: true,
  minify: true,
  format: 'iife',
  jsx: 'automatic',
  target: 'es2020',
  write: false,
  outdir: '/tmp/demo-out',
  define: {
    'process.env.NODE_ENV': '"production"',
    DEMO_DATA: JSON.stringify(items),
    DEMO_PHOTOS: JSON.stringify(photos),
  },
  logLevel: 'warning',
});
let js = result.outputFiles.find((f) => f.path.endsWith('.js'))!.text;
const css = result.outputFiles.find((f) => f.path.endsWith('.css'))!.text;

const pub = join(root, 'web/public');
for (const [path, type] of [
  ['/mark-white.png', 'image/png'],
  ['/hero/blast-helmet.webp', 'image/webp'],
  ['/hero/blast-pot.webp', 'image/webp'],
  ['/hero/airless-pump.webp', 'image/webp'],
] as const) {
  js = js.split(`"${path}"`).join(JSON.stringify(dataUri(join(pub, path), type)));
}

const html = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Al Humaidi parts store preview</title>
<meta name="claude:search" content="A clickable preview of a warehouse parts-lookup app for an abrasive blasting equipment store. Search parts by code, name or bin, switch between warehouses, open a part to see its yellow bin label, stock and photos, and sign in as staff to add photos. Navy banner with blasting equipment, four languages including Arabic.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@500;600;700&family=Noto+Sans+Arabic:wght@400;600&family=Noto+Sans+Devanagari:wght@400;600&family=Noto+Sans+Malayalam:wght@400;600&display=swap">
<style>
${css}
.demo-note{margin:0;padding:8px max(16px,4vw);background:#0c1830;color:rgb(255 255 255/.8);font:14px/1.4 var(--sans)}
.demo-note b{color:#fff;font-weight:600}
</style>
</head>
<body>
<p class="demo-note">Preview with sample rows from your three sheet tabs. First staff sign-in: any name and the password <b>demo</b>, then create your admin account. Photos and accounts stay on this page only.</p>
<div id="root"></div>
<script>${js}</script>
</body>
</html>`;
writeFileSync(out, html);
console.log(out, `${Math.round(html.length / 1024)} KB`);
