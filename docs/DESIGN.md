# Design plan — Al Humaidi parts store

## Brief
- **Subject:** the parts store of Al Humaidi Co., Dammam: abrasive blasting and
  painting equipment (Clemco, Blastline, Graco), about 1,700 lines held in racks
  and bins with codes like `B1-1H`, `C1-BOTTOM`, `PGB4-TOP`.
- **Audience:** counter-sales and warehouse staff, mostly on phones, often
  arriving from a QR code stuck on a bin. Some customers at the counter.
- **Primary job:** type or scan a code, see *where it is* and *how many are
  left*, and see a photo to confirm it is the right part. Staff add photos.

## Tokens

| Name        | Hex       | Use |
|-------------|-----------|-----|
| Ink         | `#13233F` | Text, header band (the old navy, kept for continuity) |
| Blastline   | `#1E4E9C` | Actions, links, focus ring — the logo blue |
| Galvanized  | `#E7EAEE` | Page background, a cool zinc grey |
| Plate       | `#F4C21B` | Rack-label yellow. Used **only** for bin locations |
| Garnet      | `#9B2335` | Out of stock (garnet is the abrasive they sell) |
| Leaf        | `#1F7A4D` | In stock |
| Amber text  | `#8A5200` | Low stock |

Type: **Barlow** for text and **Barlow Condensed** for part codes and bin
locations: one family, two widths. Barlow comes from highway and rail
signage, which is the right voice for rack labels. Scripts Barlow lacks fall
back to Noto Sans Arabic, Noto Sans Devanagari and Noto Sans Malayalam.
Scale (1.25): 13 · 16 · 20 · 25 · 31 · 39, plate 56.

## Layout

```
┌──────────────────────────────────────────────┐
│ ⬡ Al Humaidi  Parts store        EN عربي हि മ │ ink band
│                                              │
│ Find a part                                  │
│ ┌──────────────────────────────────────────┐ │
│ │ ⌕  Code, name or bin                   ✕ │ │ the hero is the search
│ └──────────────────────────────────────────┘ │
├──────────────────────────────────────────────┤
│ All 1,736 · In stock 1,402 · Low 151 · Out 334 · No photo │ counts live
│ ─────────────────────────────────────────────│ in the filters,
│ ▢  BMDP03BL   Dead Man Handle Button  [B1-1H]  2,253 │ not stat tiles
│ ▢  BMDP04BL   Deadman Handle Lever…   [B1-1H]    142 │
└──────────────────────────────────────────────┘

Item sheet (bottom sheet on phone, side panel on desktop)
┌──────────────────────────┐
│ BMDP03BL            ✕    │
│ Dead Man Handle Button   │
│ ┌──────────────────────┐ │
│ │ ●      B1-1H       ● │ │ ← the one bold element: a yellow rack plate
│ └──────────────────────┘ │
│ 2,253 in stock           │
│ [ photo strip ………… + ]   │
└──────────────────────────┘
```

Left aligned throughout (right aligned in Arabic). Stock numbers right
aligned with tabular figures so they line up.

## Principles
1. Spend the boldness on the location plate. Everything else is quiet.
2. One sheet of rows, not a pile of cards. Rules between rows, no shadows.
3. Every number on screen is one somebody acts on.
4. No splash screen: the counter is busy.

## Review against defaults
- First draft kept the old three stat tiles under the hero. That is the
  "big number + small label" default, so the counts moved into the filter
  buttons, where tapping them does something.
- First draft used a monospace face for codes. That is template chrome, so
  codes use Barlow Condensed, which also fits more characters on a phone.
- Kept the navy band: it is the brand's own colour, not a generic dark theme,
  and staff already recognise it.
