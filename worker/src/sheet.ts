// Reads the Google Sheet export and turns it into clean item rows.
// Pure functions only, so they can be tested without Cloudflare.

export interface SheetItem {
  code: string;
  name: string;
  ref: string | null;
  location: string | null;
  stock: number;
}

export interface ParseReport {
  items: SheetItem[];
  skipped: number;
  duplicates: string[];
}

/** RFC 4180 CSV parser: handles quotes, doubled quotes and newlines in cells. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const SHEET_ERROR = /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|ERROR!|NULL!|NUM!)$/i;

/** Trims, collapses spaces, and turns spreadsheet errors into null. */
export function cleanText(value: string | undefined): string | null {
  if (value == null) return null;
  const v = value.replace(/\s+/g, ' ').trim();
  if (!v || SHEET_ERROR.test(v)) return null;
  return v;
}

export function cleanLocation(value: string | undefined): string | null {
  const v = cleanText(value);
  if (!v || /^(not defined|n\/?a|-+|—)$/i.test(v)) return null;
  return v;
}

/** "1,250" -> 1250, "0.85" -> 0.85, "" -> 0. Rounded to 2 decimals. */
export function parseStock(value: string | undefined): number {
  const n = Number.parseFloat((value ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

/**
 * Splits "(12036) Dead Man Handle Button" into a ref and a name.
 * "() Deadman Gasket" has an empty ref. A ref equal to the code is dropped.
 */
export function splitDescription(raw: string | null, code: string): { name: string; ref: string | null } {
  if (!raw) return { name: code, ref: null };
  const m = raw.match(/^\(([^)]*)\)\s*(.*)$/);
  let name = raw;
  let ref: string | null = null;
  if (m) {
    ref = m[1].trim() || null;
    name = m[2].trim();
  }
  if (ref && ref.replace(/\s/g, '').toUpperCase() === code.replace(/\s/g, '').toUpperCase()) ref = null;
  return { name: name || code, ref };
}

const isNumberish = (v: string | undefined) => v != null && /^-?[\d,]*\.?\d+$/.test(v.trim());

/**
 * Columns: A part code, B location, C stock, D description.
 * The header row and the "Welcome" notice row are skipped.
 */
export function parseSheet(csv: string): ParseReport {
  const rows = parseCsv(csv);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const items: SheetItem[] = [];
  let skipped = 0;

  rows.forEach((cols, index) => {
    const code = cleanText(cols[0]);
    if (!code) return void skipped++;
    if (index === 0 && !isNumberish(cols[2])) return void skipped++; // header
    if (/^welcome$/i.test(code)) return void skipped++;
    const key = code.toUpperCase();
    if (seen.has(key)) {
      duplicates.push(code);
      return;
    }
    seen.add(key);
    const { name, ref } = splitDescription(cleanText(cols[3]), code);
    items.push({ code, name, ref, location: cleanLocation(cols[1]), stock: parseStock(cols[2]) });
  });

  return { items, skipped, duplicates };
}

/** CSV export of one tab, chosen by its gid (from the tab's link) or by its name. */
export function sheetCsvUrl(sheetId: string, tab: { gid?: string; sheet?: string }): string {
  const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv`;
  return tab.gid ? `${base}&gid=${encodeURIComponent(tab.gid)}` : `${base}&sheet=${encodeURIComponent(tab.sheet ?? 'Sheet1')}`;
}
