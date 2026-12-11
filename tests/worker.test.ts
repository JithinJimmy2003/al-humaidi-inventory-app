import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { handle } from '../worker/src/index';
import { cleanLocation, parseCsv, parseSheet, parseStock, splitDescription } from '../worker/src/sheet';
import { syncSheet, syncWarehouse } from '../worker/src/sync';
import { createEnv, fakeSheets, FIXTURE_CSV, WAREHOUSES } from './harness';

const MAIN = WAREHOUSES[0];
const syncFromCsv = (env: ReturnType<typeof createEnv>, csv: string) => syncWarehouse(env, MAIN, csv);

const BASE = 'https://inventory.test';

async function call(env: ReturnType<typeof createEnv>, method: string, path: string, init: RequestInit = {}) {
  const res = await handle(new Request(BASE + path, { method, ...init }), env);
  const text = res.status === 304 ? '' : await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { res, body };
}

// A real 1×1 WebP, so the byte check passes.
const WEBP = Uint8Array.from(
  atob('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA='),
  (c) => c.charCodeAt(0),
);

function photoForm(bytes: Uint8Array = WEBP) {
  const f = new FormData();
  f.set('full', new Blob([bytes], { type: 'image/webp' }), 'full.webp');
  f.set('thumb', new Blob([bytes], { type: 'image/webp' }), 'thumb.webp');
  f.set('width', '1');
  f.set('height', '1');
  return f;
}

describe('sheet parsing', () => {
  test('handles quotes, doubled quotes and commas', () => {
    assert.deepEqual(parseCsv('"a","b ""x"", c"\n"d",""'), [['a', 'b "x", c'], ['d', '']]);
  });

  test('cleans the messy cells found in the real sheet', () => {
    assert.equal(cleanLocation('  '), null);
    assert.equal(cleanLocation('Not defined'), null);
    assert.equal(cleanLocation('#N/A'), null);
    assert.equal(cleanLocation(' B1-1H '), 'B1-1H');
    assert.equal(parseStock('1,052'), 1052);
    assert.equal(parseStock('0.85'), 0.85);
    assert.equal(parseStock(''), 0);
    assert.deepEqual(splitDescription('(12036) Dead Man Handle Button', 'BMDP03BL'), { name: 'Dead Man Handle Button', ref: '12036' });
    assert.deepEqual(splitDescription('() Deadman Gasket', 'BMDP01BL'), { name: 'Deadman Gasket', ref: null });
    assert.deepEqual(splitDescription('(BMD01XBL) Dead Man Handle', 'BMD01XBL'), { name: 'Dead Man Handle', ref: null });
    assert.deepEqual(splitDescription(null, 'D180-006'), { name: 'D180-006', ref: null });
  });

  test('skips the header, the Welcome row and duplicates', () => {
    const { items, duplicates } = parseSheet(FIXTURE_CSV);
    assert.equal(items.length, 44);
    assert.ok(!items.some((i) => /welcome/i.test(i.code)));
    assert.deepEqual(duplicates, ['BMDP03BL']);
    assert.equal(items.find((i) => i.code === 'BMDP03BL')?.stock, 2253);
    assert.equal(items.find((i) => i.code === 'BMDP02JP')?.name, 'Nipple 1/4"X1/8" BSP (DMH)');
  });
});

describe('sync', () => {
  test('writes everything once, then nothing when the sheet is unchanged', async () => {
    const env = createEnv();
    const first = await syncFromCsv(env, FIXTURE_CSV);
    assert.equal(first.written, 44);
    const again = await syncFromCsv(env, FIXTURE_CSV);
    assert.equal(again.changed, false);
    assert.equal(again.written, 0);
  });

  test('writes only changed rows and hides removed ones', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    const edited = FIXTURE_CSV.replace('"BMDP03BL","B1-1H","2253"', '"BMDP03BL","B1-1H","2250"').replace(/^"BMP200BL".*\n/m, '');
    const r = await syncFromCsv(env, edited);
    assert.equal(r.written, 1);
    assert.equal(r.deactivated, 1);
    const { body } = await call(env, 'GET', '/api/items');
    assert.equal(body.items.length, 43);
    assert.equal(body.items.find((i: any) => i.code === 'BMDP03BL').stock, 2250);
  });

  test('refuses an empty sheet instead of hiding every item', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    await assert.rejects(syncFromCsv(env, '"Part code","Location ","","Item Description"\n'), /empty/);
  });
});

describe('items API', () => {
  test('returns items and answers 304 when nothing changed', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    const { res, body } = await call(env, 'GET', '/api/items');
    assert.equal(res.status, 200);
    assert.equal(body.lowStockAt, 5);
    const etag = res.headers.get('etag')!;
    const again = await call(env, 'GET', '/api/items', { headers: { 'if-none-match': etag } });
    assert.equal(again.res.status, 304);
  });

  test('looks up codes with spaces and symbols', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    const { res, body } = await call(env, 'GET', `/api/items/${encodeURIComponent('3*6 CLEMCO')}`);
    assert.equal(res.status, 200);
    assert.equal(body.code, '3*6 CLEMCO');
    assert.deepEqual(body.photos, []);
    assert.equal((await call(env, 'GET', '/api/items/NOPE')).res.status, 404);
  });
});

describe('photos', () => {
  test('anyone can add, re-cover and delete photos, without signing in', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    const path = `/api/items/${encodeURIComponent('BMDP03BL')}/photos`;

    const one = await call(env, 'POST', path, { body: photoForm() });
    assert.equal(one.res.status, 201);
    assert.equal(one.body.photos[0].isCover, true);
    const two = await call(env, 'POST', path, { body: photoForm() });
    assert.equal(two.body.photos.length, 2);
    assert.equal(env.PHOTOS_KV.store.size, 4);

    const second = two.body.photos.find((p: any) => !p.isCover);
    const cov = await call(env, 'POST', `/api/photos/${second.id}/cover`, {});
    assert.equal(cov.body.photos[0].id, second.id);

    const img = await call(env, 'GET', second.thumb);
    assert.equal(img.res.status, 200);
    assert.match(img.res.headers.get('cache-control')!, /immutable/);

    const list = await call(env, 'GET', '/api/items');
    const item = list.body.items.find((i: any) => i.code === 'BMDP03BL');
    assert.equal(item.photoCount, 2);
    assert.equal(item.cover, second.thumb);

    const del = await call(env, 'DELETE', `/api/photos/${second.id}`, {});
    assert.equal(del.body.photos.length, 1);
    assert.equal(del.body.photos[0].isCover, true, 'the remaining photo becomes the main one');
    assert.equal(env.PHOTOS_KV.store.size, 2);
  });

  test('rejects files that are not images', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    const fake = new TextEncoder().encode('<script>alert(1)</script>');
    const r = await call(env, 'POST', '/api/items/BMDP03BL/photos', { body: photoForm(fake) });
    assert.equal(r.res.status, 415);
  });

  test('caps photos per item', async () => {
    const env = createEnv();
    await syncFromCsv(env, FIXTURE_CSV);
    for (let i = 0; i < 12; i++) await call(env, 'POST', '/api/items/BMDP03BL/photos', { body: photoForm() });
    const r = await call(env, 'POST', '/api/items/BMDP03BL/photos', { body: photoForm() });
    assert.equal(r.res.status, 409);
  });
});

describe('feedback', () => {
  test('anyone can send and read; spam is limited', async () => {
    const env = createEnv();
    const send = () =>
      call(env, 'POST', '/api/feedback', {
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' },
        body: JSON.stringify({ kind: 'bug', message: 'Search misses codes with spaces', email: '' }),
      });
    assert.equal((await send()).res.status, 201);
    const bad = await call(env, 'POST', '/api/feedback', { body: JSON.stringify({ kind: 'bug', message: 'x' }) });
    assert.equal(bad.res.status, 400);
    for (let i = 0; i < 4; i++) await send();
    assert.equal((await send()).res.status, 429);

    const list = await call(env, 'GET', '/api/feedback');
    assert.equal(list.body.entries.length, 5);
  });
});

describe('abuse limits', () => {
  test('one device can only upload so many photos an hour', async () => {
    const env = createEnv();
    await syncSheet(env, false, fakeSheets());
    const codes = ['BMDP03BL', 'BM020ABL', 'BM030ABL'];
    const ip = { 'cf-connecting-ip': '5.5.5.5' };
    let status = 0;
    for (let i = 0; i < 121 && status !== 429; i++) {
      // Spread across parts so the 12-per-part cap isn't what stops it.
      const code = codes[i % codes.length];
      const before = (await call(env, 'GET', `/api/items/${code}`)).body.photos;
      if (before.length >= 12) await call(env, 'DELETE', `/api/photos/${before[0].id}`, { headers: { 'cf-connecting-ip': `del-${i}` } });
      status = (await call(env, 'POST', `/api/items/${code}/photos`, { headers: ip, body: photoForm() })).res.status;
    }
    assert.equal(status, 429);
    const other = await call(env, 'POST', '/api/items/BMDP03BL/photos', { headers: { 'cf-connecting-ip': '6.6.6.6' }, body: photoForm() });
    assert.notEqual(other.res.status, 429, 'another device is not affected');
  });

  test('Sync now works for anyone but cannot be hammered', async () => {
    const env = createEnv();
    const ip = { 'cf-connecting-ip': '7.7.7.7' };
    const statuses: number[] = [];
    const realFetch = globalThis.fetch;
    const sheets = fakeSheets();
    globalThis.fetch = sheets as typeof fetch;
    try {
      for (let i = 0; i < 11; i++) statuses.push((await call(env, 'POST', '/api/sync', { headers: ip })).res.status);
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(statuses[0], 200);
    assert.ok(!statuses.slice(0, 10).includes(429));
    assert.equal(statuses[10], 429);
  });

  test('old sign-in addresses are gone', async () => {
    const env = createEnv();
    assert.equal((await call(env, 'POST', '/api/session', { body: '{}' })).res.status, 404);
    assert.equal((await call(env, 'GET', '/api/staff')).res.status, 404);
  });
});

describe('routing', () => {
  test('unknown API paths and wrong methods get JSON errors', async () => {
    const env = createEnv();
    assert.equal((await call(env, 'GET', '/api/nope')).res.status, 404);
    assert.equal((await call(env, 'PUT', '/api/items')).res.status, 405);
    assert.equal((await call(env, 'GET', '/img/../../etc/passwd')).res.status, 404);
  });
});

describe('warehouses', () => {
  test('syncs every tab and keeps the same code apart per warehouse', async () => {
    const env = createEnv();
    const r = await syncSheet(env, false, fakeSheets());
    assert.deepEqual(r.failed, []);
    assert.equal(r.items, 44 + 7 + 7, 'the 212 row without a part code is skipped');
    const { body } = await call(env, 'GET', '/api/items');
    assert.deepEqual(body.warehouses.map((w: any) => w.id), ['main', '211', '212']);
    const pots = body.items.filter((i: any) => i.code === 'BM020ABL');
    assert.deepEqual(pots.map((i: any) => [i.warehouse, i.stock]), [['212', 14], ['main', 1]]);
    assert.equal(body.items.find((i: any) => i.code === 'SWLC58BL').location, null, '"Not defined" means no bin');
  });

  test('an item shows every warehouse that stocks it', async () => {
    const env = createEnv();
    await syncSheet(env, false, fakeSheets());
    const { body } = await call(env, 'GET', '/api/items/BM020ABL');
    assert.deepEqual(body.places, [
      { warehouse: 'main', location: 'Display area', stock: 1 },
      { warehouse: '212', location: null, stock: 14 },
    ]);
    assert.equal(body.ref, 'BL-1080');
  });

  test('a photo added once shows in every warehouse', async () => {
    const env = createEnv();
    await syncSheet(env, false, fakeSheets());
    await call(env, 'POST', '/api/items/BM020ABL/photos', { body: photoForm() });
    const { body } = await call(env, 'GET', '/api/items');
    for (const i of body.items.filter((i: any) => i.code === 'BM020ABL')) assert.equal(i.photoCount, 1);
  });

  test('one unreadable tab does not stop the others or empty itself', async () => {
    const env = createEnv();
    await syncSheet(env, false, fakeSheets());
    const r = await syncSheet(env, true, fakeSheets({ '211': null, main: FIXTURE_CSV.replace('"2253"', '"2200"') }));
    assert.equal(r.failed.length, 1);
    assert.equal(r.failed[0].warehouse, '211');
    const { body } = await call(env, 'GET', '/api/items');
    assert.equal(body.items.filter((i: any) => i.warehouse === '211').length, 7, '211 items are kept as they were');
    assert.equal(body.items.find((i: any) => i.code === 'BMDP03BL').stock, 2200);
  });

  test('removing a row from one tab leaves the other warehouses alone', async () => {
    const env = createEnv();
    await syncSheet(env, false, fakeSheets());
    await syncSheet(env, false, fakeSheets({ '212': WH212_WITHOUT_POT }));
    const { body } = await call(env, 'GET', '/api/items');
    assert.deepEqual(body.items.filter((i: any) => i.code === 'BM020ABL').map((i: any) => i.warehouse), ['main']);
  });
});

const WH212_WITHOUT_POT = '"Part code","Location ","Stock","Item Description"\n"BM030ABL","Not defined","11","Blast Pot Standard 30 Ltr"\n';

describe('photo storage', () => {
  test('R2 is used instead of KV when an R2 bucket is bound', async () => {
    const env = createEnv({}, { storage: 'r2' });
    await syncSheet(env, false, fakeSheets());
    const add = await call(env, 'POST', '/api/items/BMDP03BL/photos', { body: photoForm() });
    assert.equal(add.res.status, 201);
    assert.equal(env.PHOTOS.store.size, 2);
    const img = await call(env, 'GET', add.body.photos[0].thumb);
    assert.equal(img.res.status, 200);
    assert.equal(img.res.headers.get('content-type'), 'image/webp');
  });

  test('KV photos are served with their type and cached for good', async () => {
    const env = createEnv();
    await syncSheet(env, false, fakeSheets());
    const add = await call(env, 'POST', '/api/items/BMDP03BL/photos', { body: photoForm() });
    const img = await handle(new Request(BASE + add.body.photos[0].full), env);
    assert.equal(img.headers.get('content-type'), 'image/webp');
    assert.match(img.headers.get('cache-control')!, /immutable/);
    assert.equal((await img.arrayBuffer()).byteLength, WEBP.length);
  });
});
