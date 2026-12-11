import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Item } from '../shared/types';
import { applyFilter, buildIndex, counts, editDistance, highlight, matches, search, stockState } from '../web/src/search';

const item = (code: string, name: string, stock: number, location: string | null = 'B1-1H'): Item => ({
  warehouse: 'main', code, name, ref: null, location, stock, photoCount: 0, cover: null,
});
const items = [item('BMDP03BL', 'Dead Man Handle Button', 2253), item('BMDP03JP', 'Restriction Nipple', 3), item('3*6 CLEMCO', '3*6 CLEMCO', 0, 'N1-TOP')];
const index = buildIndex(items);

test('codes match with or without spaces and dashes', () => {
  for (const q of ['bmdp03bl', 'BMDP 03BL', 'bmdp-03-bl']) assert.equal(matches(index, q)[0].code, 'BMDP03BL');
});

test('every word must match, in any field', () => {
  assert.deepEqual(matches(index, 'handle dead').map((i) => i.code), ['BMDP03BL']);
  assert.deepEqual(matches(index, 'n1-top').map((i) => i.code), ['3*6 CLEMCO']);
  assert.equal(matches(index, 'zzz').length, 0);
});

test('in stock and out of stock add up to all; low is part of in stock', () => {
  const c = counts(items, 5);
  assert.equal(c.in + c.out, c.all);
  assert.equal(c.low, 1);
  assert.equal(stockState(5, 5), 'low');
  assert.equal(stockState(0.5, 5), 'low');
  assert.equal(applyFilter(items, 'in', 5).length, 2);
});

test('highlighting marks each matched word', () => {
  assert.deepEqual(highlight('Dead Man', ['dead']), [{ text: 'Dead', hit: true }, { text: ' Man', hit: false }]);
});

// Cases found with the real sheet on 10 Dec 2026.
const real = [
  item('BMD01XBL', 'Dead Man Handle', 84),
  item('BMDP01JP', 'Repair Kit For Dead Man Handle', 198),
  item('BMD03XCL', 'CLEMCO RLX-III Deadman Handle', 53),
  item('BMDP01BL', 'Deadman Gasket', 283),
  item('BM018ACL', 'Blast Pot 18 Ltr Dust Free blasting machine HSP-20 compl.', 1),
  item('BM020ABL', 'Blast Pot Standard 20 Ltr W/ RMS - Blastline', 1),
  item('BM200ABL', 'Blast Pot Standard 200 Ltr W/ Sand Valve & RMS- Blastline', 1),
  item('PG244893', 'Graco Hose Assembly', 54),
  item('PS254112', 'Graco Pump Seal Kit', 5),
];
const realIndex = buildIndex(real);

test('"deadman" and "dead man" find both spellings', () => {
  const a = search(realIndex, 'deadman').items.map((i) => i.code).sort();
  const b = search(realIndex, 'dead man').items.map((i) => i.code).sort();
  assert.deepEqual(a, ['BMD01XBL', 'BMD03XCL', 'BMDP01BL', 'BMDP01JP']);
  assert.deepEqual(b, a);
});

test('"20 ltr" puts the 20 L pot first, not the 18 L pot that mentions HSP-20', () => {
  assert.equal(search(realIndex, 'blast pot 20 ltr').items[0].code, 'BM020ABL');
  assert.equal(search(realIndex, 'blast pot 20').items[0].code, 'BM020ABL');
  assert.equal(search(realIndex, '200 ltr').items[0].code, 'BM200ABL');
});

test('small typos find the right part and say so', () => {
  const r = search(realIndex, 'grako');
  assert.deepEqual(r.items.map((i) => i.code).sort(), ['PG244893', 'PS254112']);
  assert.deepEqual(r.corrected, ['graco']);
  assert.equal(search(realIndex, 'gaskit').items[0].code, 'BMDP01BL');
  assert.equal(search(realIndex, 'graco seal').corrected, null, 'exact matches never show a correction');
  assert.equal(search(realIndex, 'zzzz').items.length, 0, 'nonsense still finds nothing');
});

test('typo distance', () => {
  assert.equal(editDistance('grako', 'graco', 2), 1);
  assert.equal(editDistance('gaskit', 'gasket', 2), 1);
  assert.equal(editDistance('hnadle', 'handle', 2), 1, 'swapped letters count once');
  assert.ok(editDistance('pump', 'hose', 1) > 1);
});

test('"pot 20" does not count as a phrase inside "pot 200"', () => {
  const idx = buildIndex([item('BM200ACL', 'CLEMCO Blast Pot 200 Ltr W/Screen', 1), item('BM020ABL', 'Blast Pot Standard 20 Ltr W/ RMS', 1)]);
  assert.equal(search(idx, 'blast pot 20').items[0].code, 'BM020ABL');
});
