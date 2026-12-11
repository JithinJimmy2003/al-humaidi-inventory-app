import type { Item } from '../../shared/types';

export type Filter = 'all' | 'in' | 'low' | 'out' | 'nophoto';
export type Sort = 'relevance' | 'code' | 'name' | 'bin' | 'stockHigh' | 'stockLow';

export type StockState = 'in' | 'low' | 'out';

/** In stock includes low stock, so In stock + Out of stock = All. */
export function stockState(stock: number, lowAt: number): StockState {
  if (stock <= 0) return 'out';
  if (stock <= lowAt) return 'low';
  return 'in';
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const splitWords = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/**
 * Words as written, keeping joined parts together: "HSP-20" stays one word, so
 * a search for "20" ranks "20 Ltr" above it. Edge punctuation is trimmed.
 */
const wholeWords = (s: string) =>
  s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);

interface Indexed {
  item: Item;
  codeSquashed: string;
  /** Code, name, maker's ref and bin, lower case. */
  text: string;
  /** The same without spaces or punctuation: "Dead Man" becomes "deadman". */
  textSquashed: string;
  /** Whole words, so "20" can rank "20 Ltr" above "HSP-200". */
  words: Set<string>;
}

export interface Index {
  entries: Indexed[];
  /** Every distinct word in the list, for spotting typos. */
  vocabulary: string[];
}

export function buildIndex(items: Item[]): Index {
  const vocab = new Set<string>();
  const entries = items.map((item) => {
    const text = [item.code, item.name, item.ref ?? '', item.location ?? ''].join(' ').toLowerCase();
    const words = new Set(wholeWords(text));
    for (const w of splitWords(text)) if (w.length >= 3 && !/^\d+$/.test(w)) vocab.add(w);
    return { item, codeSquashed: squash(item.code), text, textSquashed: squash(text), words };
  });
  return { entries, vocabulary: [...vocab] };
}

export function tokens(query: string): string[] {
  return query.toLowerCase().trim().split(/\s+/).filter(Boolean);
}

/** Edit distance with swaps counted as one edit, stopping early past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev = cur;
  }
  return prev[b.length];
}

/** Words from the list within one typo (two for long words) of `word`. */
function closeWords(word: string, vocabulary: string[]): string[] {
  if (word.length < 4 || /\d/.test(word)) return [];
  const max = word.length >= 8 ? 2 : 1;
  return vocabulary.filter((v) => v !== word && editDistance(word, v, max) <= max);
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** True when `phrase` appears in `text` with no letter or digit right before or after it. */
function hasPhrase(text: string, phrase: string): boolean {
  let at = text.indexOf(phrase);
  while (at !== -1) {
    if (!isWordChar(text[at - 1]) && !isWordChar(text[at + phrase.length])) return true;
    at = text.indexOf(phrase, at + 1);
  }
  return false;
}

/** How well one query word matches: whole word beats start of word beats anywhere. */
function wordScore(e: Indexed, w: string): number {
  if (e.words.has(w)) return 30;
  if (e.text.includes(w)) {
    for (const x of e.words) if (x.startsWith(w)) return 20;
    return 10;
  }
  // "deadman" matches "Dead Man", and "dead man" matches "Deadman".
  const ws = squash(w);
  if (ws && e.textSquashed.includes(ws)) return 8;
  return 0;
}

/**
 * Every word must appear somewhere. "bmdp 03", "BMDP-03" and "bmdp03" all
 * find BMDP03BL, because codes are also compared without spaces or dashes.
 * Higher scores sort first.
 */
function score(e: Indexed, query: string, words: string[], alternatives: Map<string, string[]>): number {
  const qs = squash(query);
  if (qs && e.codeSquashed === qs) return 10_000;
  let s = 0;
  let codeHit = false;
  if (qs && e.codeSquashed.startsWith(qs)) (s = 5000), (codeHit = true);
  else if (qs && qs.length >= 3 && e.codeSquashed.includes(qs)) (s = 3000), (codeHit = true);

  for (const w of words) {
    let ws = wordScore(e, w);
    if (!ws) {
      const alts = alternatives.get(w);
      if (alts?.some((a) => e.text.includes(a))) ws = 15;
    }
    if (!ws && !codeHit) return -1;
    s += ws;
  }
  // The whole query as typed, or words next to each other ("20 ltr"), rank higher.
  // Only as whole words: "pot 20" must not count inside "pot 200".
  const q = query.toLowerCase().trim().replace(/\s+/g, ' ');
  if (words.length > 1 && hasPhrase(e.text, q)) s += 60;
  for (let i = 0; i < words.length - 1; i++) {
    if (hasPhrase(e.text, `${words[i]} ${words[i + 1]}`)) s += 25;
  }
  // A single word typed joined up ("deadman") that appears split ("Dead Man Handle").
  if (words.length === 1 && qs.length >= 4 && e.textSquashed.includes(qs)) s += 15;
  return s;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export interface SearchResult {
  items: Item[];
  /** Words to highlight, including corrected spellings. */
  highlight: string[];
  /** Set when nothing matched exactly and close spellings were used instead. */
  corrected: string[] | null;
}

function run(index: Index, query: string, words: string[], alternatives: Map<string, string[]>): Item[] {
  const scored: [Item, number][] = [];
  for (const e of index.entries) {
    const s = score(e, query, words, alternatives);
    if (s >= 0) scored.push([e.item, s]);
  }
  scored.sort((a, b) => b[1] - a[1] || collator.compare(a[0].code, b[0].code));
  return scored.map(([i]) => i);
}

export function search(index: Index, query: string): SearchResult {
  const words = tokens(query);
  if (!words.length) return { items: index.entries.map((e) => e.item), highlight: [], corrected: null };
  const exact = run(index, query, words, new Map());
  if (exact.length) return { items: exact, highlight: words, corrected: null };

  // Nothing found: try close spellings for words that appear nowhere ("grako" → "graco").
  const alternatives = new Map<string, string[]>();
  for (const w of words) {
    const known = index.entries.some((e) => e.text.includes(w) || e.textSquashed.includes(squash(w)));
    if (!known) {
      const close = closeWords(w, index.vocabulary);
      if (close.length) alternatives.set(w, close);
    }
  }
  if (!alternatives.size) return { items: [], highlight: words, corrected: null };
  const items = run(index, query, words, alternatives);
  const corrected = [...alternatives.values()].flat();
  return { items, highlight: [...words, ...corrected], corrected: items.length ? corrected : null };
}

/** Kept for callers that only need the items. */
export function matches(index: Index, query: string): Item[] {
  return search(index, query).items;
}

export function counts(items: Item[], lowAt: number) {
  const c = { all: items.length, in: 0, low: 0, out: 0, nophoto: 0 };
  for (const i of items) {
    const st = stockState(i.stock, lowAt);
    if (st === 'out') c.out++;
    else {
      c.in++;
      if (st === 'low') c.low++;
    }
    if (!i.photoCount) c.nophoto++;
  }
  return c;
}

export function applyFilter(items: Item[], filter: Filter, lowAt: number): Item[] {
  if (filter === 'all') return items;
  return items.filter((i) => {
    const st = stockState(i.stock, lowAt);
    if (filter === 'in') return st !== 'out';
    if (filter === 'low') return st === 'low';
    if (filter === 'out') return st === 'out';
    return !i.photoCount;
  });
}

export function applySort(items: Item[], sort: Sort): Item[] {
  if (sort === 'relevance') return items;
  const out = [...items];
  const nullLast = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : collator.compare(a, b));
  out.sort((a, b) => {
    switch (sort) {
      case 'code':
        return collator.compare(a.code, b.code);
      case 'name':
        return collator.compare(a.name, b.name);
      case 'bin':
        return nullLast(a.location, b.location) || collator.compare(a.code, b.code);
      case 'stockHigh':
        return b.stock - a.stock || collator.compare(a.code, b.code);
      case 'stockLow':
        return a.stock - b.stock || collator.compare(a.code, b.code);
    }
  });
  return out;
}

/** Splits text into plain and matched parts for highlighting. */
export function highlight(text: string, words: string[]): { text: string; hit: boolean }[] {
  if (!words.length) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const marks = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    let from = 0;
    while (w && (from = lower.indexOf(w, from)) !== -1) {
      marks.fill(true, from, from + w.length);
      from += w.length;
    }
  }
  const parts: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === marks[i]) last.text += text[i];
    else parts.push({ text: text[i], hit: marks[i] });
  }
  return parts;
}
