# Al Humaidi parts store

Staff search about 2,300 parts by code, name or bin, and see stock and photos.
Anyone with the link can add or delete photos from a phone, with no sign-in,
and everyone sees them on every device.

- **Stock** stays in the Google Sheet. Edit it there, as before. Each
  warehouse is a tab of the same sheet: the main store (`Sheet1`), New
  warehouse 211 and Abuman warehouse 212.
- **The app** copies the sheet every 15 minutes (anyone can press *Sync now* in the menu).
- **Photos** are shrunk on the phone, then stored in Cloudflare Workers KV
  (free, no card needed). R2 can be switched on later; see below.

```
web/        React app (Vite + TypeScript)
worker/     Cloudflare Worker: API, sheet sync, photos, per-device limits
shared/     Types used by both
tests/      Automated tests and a local preview
legacy/     The old single-file site, kept for reference
docs/       Design notes
```

## What it costs

Everything fits Cloudflare's free plan, with no card needed. Photos are shrunk
to about 100–250 KB, so the free 1 GB of KV storage holds about 6,000 of them.
KV allows 1,000 writes a day on the free plan, and each photo uses two (the
full photo and its thumbnail), so up to 500 photos can be added a day. The
Worker allows 100,000 requests a day, against a few thousand for a store this
size. If a free limit is ever reached, the app stops answering
until the next day. You get no bill. The Workers Paid plan ($5 a month)
removes that limit.

**Moving photos to R2 later:** R2 gives 10 GB free but needs a card on file.
To switch, turn on R2, create a bucket, and uncomment the `[[r2_buckets]]`
block in `wrangler.toml`. New photos then go to R2.

## Set up (about 20 minutes, once)

You need Node.js 20 or newer and a free Cloudflare account.

```bash
npm install
npx wrangler login

# 1. Create the database, then copy the printed database_id into wrangler.toml
npx wrangler d1 create inventory

# 2. Create the photo storage, then copy the printed id into wrangler.toml
npx wrangler kv namespace create inventory-photos

# 3. Create the tables
npm run db:migrate:remote     # also run this after updating, for new migrations

# 4. Build and publish
npm run deploy
```

Wrangler prints the address, such as
`https://al-humaidi-inventory.<you>.workers.dev`. Open it and press
**Sync now** in the menu once to load the sheet straight away.

The Google Sheet must stay shared as **Anyone with the link — Viewer**.
In every tab, columns are read as: A part code, B location, C stock,
D description. Rows without a part code are skipped.

### Warehouses
Warehouses are listed in `WAREHOUSES` in `wrangler.toml`. To add one, add a tab
to the sheet, copy the number after `gid=` in that tab's link, add a line such
as `{ "id": "213", "label": "Warehouse 213", "short": "213", "gid": "123456" }`,
and deploy again. The same part code can be in several warehouses. The item
view lists every warehouse that has it, with its bin and stock there. Photos
belong to the part code, so a photo added once shows in every warehouse.

Links can open a warehouse directly: `?wh=212` opens the Abuman list, and
`?item=BM020ABL&at=212` opens that part with warehouse 212 shown first. If one
tab can't be read, the other warehouses still update, and a warning shows
after *Sync now*.

### Moving off Netlify
Point your domain at the Worker (Cloudflare dashboard → Workers → your worker →
Settings → Domains & Routes). The old QR codes keep working: they use
`?item=CODE`, which the new app opens directly.

### Automatic deploys (optional)
`.github/workflows/test.yml` type-checks, tests and builds every push. Cloudflare deploys the app itself from GitHub.
In GitHub → Settings → Secrets, add `CLOUDFLARE_API_TOKEN` (a token with the
"Edit Cloudflare Workers" template, plus D1 edit) and `CLOUDFLARE_ACCOUNT_ID`.

## Work on it locally

```bash
npm run db:migrate:local
npm run dev:api      # Worker with local D1 and R2 on :8787
npm run dev:web      # React app on :5173, talking to the Worker
npm run demo         # one-file preview with sample data (demo.html), no Cloudflare needed
npm test             # tests: sheet parsing, warehouses, sync, photos, limits, search
```

## No sign-in
There is no sign-in. Anyone with the link can add photos, delete photos, choose
the main photo, press *Sync now* and read or delete messages. Sign-in was
removed on request in December 2026.

To stop one phone (or a script) from filling or emptying the photo store, each
device is limited per hour:

| Action | Limit per device |
|---|---|
| Add photos | 120 an hour |
| Delete photos | 60 an hour |
| Sync now | 10 every 15 minutes |
| Send a message | 5 an hour |

Every upload and delete is logged with the device's IP address (Cloudflare
dashboard → Workers → al-humaidi-inventory → Logs). The `staff` table from the
old sign-in is left in the database, unused. The `SESSION_SECRET` and
`STAFF_PASSWORD` secrets are no longer needed and can be deleted.

## Fixed from the old site
- Photos were saved only in the browser that took them, and were lost when
  that storage filled up. Now they are stored in Cloudflare and shown on every device.
- Nobody could delete a photo. Now anyone can, and each upload and delete is
  logged.
- Items with 1 to 5 in stock were left out of "In stock", so the totals didn't
  add up. Now In stock + Out of stock = All, and Low stock is part of In stock.
- Clicking a code that contains `"` or `'` did nothing. Those items now open.
- `#N/A` descriptions, blank or "Not defined" bins and the "Welcome" row are
  cleaned up. The `(12036)` prefix becomes a separate maker's ref.
- Broken CSS made the desktop headline tiny and stacked the stats. The CSS is
  rewritten.
- The 2.6-second splash screen is gone.
- The feedback form used to open an email app. Messages now go to the
  *Messages* list in the menu.

## Limits
- Photos are capped at 12 per item, 3 MB each after shrinking.
- Per-device hourly limits are listed under *No sign-in*.
