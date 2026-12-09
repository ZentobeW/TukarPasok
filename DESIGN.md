# TukarPasok Design Direction (Warm Industrial Ledger)

Design Read: B2B procurement and FX-shock operations console for Indonesian factory procurement leads and Tech League judges, in a Warm Industrial Ledger style, dial ENERGY 2 / RHYTHM 2 / MOTION 1.

## Identity and Dials

- **Identity:** Warm Industrial Ledger. Inspired by physical textile costing books, printed factory bill-of-materials manifests, and Indonesian mill specification cards translated into a fast digital workbench.
- **Wordmark (R-23):** Typographic wordmark `TukarPasok` set in `Fraunces` (no assumed graphic icon logo).
- **Dials:**
  - `ENERGY 2`: Confident, structured, unmistakable focal point on the active margin-shock decision without theatrical effects.
  - `RHYTHM 2`: Consistent ledger structure with deliberate asymmetric column weights (`320px` queue rail, dominant center decision sheet, `360px` live execution trace) and distinct tablet/mobile reflow states.
  - `MOTION 1`: Purposeful state transitions and hover/active feedback only. Zero endless pulses, zero floating loops, full `prefers-reduced-motion` compliance.

## Palette (R-01, R-21, R-25, R-29)

Active palette stays within 2 functional core colors (Pine, Oxblood) + 1 deliberate accent (Burnt Ochre) over warm stone neutrals. Every pairing below was verified with `antislop-human/contrast-check.py` (all >= 4.5:1 for normal text and >= 3:1 for non-text borders).

| Token | Light Mode (Archival Ledger) | Dark Mode (Matte Slate) | Purpose | Verified Contrast |
| --- | --- | --- | --- | --- |
| `--bg-canvas` | `#F4F1EA` | `#161412` | Unbleached stock paper / obsidian canvas | Ground plane |
| `--bg-surface` | `#FCFBF8` | `#1F1C19` | Primary ledger sheet | Ground plane |
| `--bg-well` | `#EBE6DC` | `#292520` | Inset specification & code well | Secondary plane |
| `--ink-primary` | `#1C1917` | `#F5F2EB` | Primary text and tabular figures | 16.90:1 (L) / 15.17:1 (D) |
| `--ink-secondary` | `#524B42` | `#C4BCB1` | Metadata, units, table labels | 8.30:1 (L) / 9.02:1 (D) |
| `--border-rule` | `#D5CEC1` | `#3A342E` | Structural ledger hairline rules | Ledger grid lines |
| `--border-control` | `#6E655A` | `#968C80` | Interactive input & button boundaries | 5.53:1 (L) / 5.14:1 (D) |
| `--accent-ochre` | `#9E3F14` | `#EA8C55` | Deliberate accent: HITL lock & primary action | 6.39:1 (L btn) / 7.33:1 (D btn) |
| `--accent-ochre-tint` | `#FBF0E6` (`#8C350F` text) | `#311E14` (`#F2A374` text) | Active HITL approval gate callout | 7.11:1 (L) / 7.74:1 (D) |
| `--status-pine` | `#155E3E` on `#E6F3EC` | `#78EBC0` on `#12291F` | Margin recovered / approved dispatch | 6.81:1 (L) / 10.60:1 (D) |
| `--status-crimson` | `#9F1D22` on `#FBEAEA` | `#FBA7AA` on `#2E1416` | Margin floor breach / rejected or infeasible | 6.76:1 (L) / 9.13:1 (D) |

## Typography (R-06)

- **Display and Ledger Headings:** `Fraunces` (warm optical-size serif). Gives the console printed-manifest editorial weight and distinguishes it immediately from default Inter/Geist SaaS dashboards.
- **UI Body and Controls:** `Plus Jakarta Sans`. High legibility for Indonesian and English procurement copy, dense tables, and button controls.
- **Financial and Spec Numerals:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums`). Used strictly for Rupiah/USD currency columns, GSM/Shore-C/IV tolerances, SKU codes, and tool latency metrics, never for large decorative headings.

## One-Line Decision Reasons (R-31)

- **Color:** Warm archival paper and charcoal ink evoke factory costing books while burnt ochre isolates the mandatory HITL checkpoint as the single focal action.
- **Layout:** Asymmetric three-column workbench on desktop (two-column intermediate state on tablet, ARIA tab-switched single column on phone) centers the screen on the one real user decision: approve, edit, or reject-and-replan a domestic mill split.
- **Typography:** Editorial serif headings paired with humanist sans controls and tabular monospace figures let procurement leads scan Rupiah deltas in under three seconds.
- **Spacing and Radii:** Tight `2px` architectural corners on ledger sheets and `4px` on interactive controls preserve a physical spec-sheet feel and prevent pill-everywhere monotony (R-11).
- **Elevation:** Flat ruled surfaces keep all operational data grounded; a subtle elevation shadow appears only on the top-layer `<dialog>` sheet preview so depth signals modal focus (R-12).
- **Icons:** Six small 1.75px square-cap inline SVG glyphs (theme toggle, HITL lock, approved check, breach alert, reset, document preview) replace stock icon libraries so every mark has a specific functional role (R-04).
- **Identity Motif:** Double-rule ledger header lines (`border-top: 2px solid` + hairline rule) and stamped monospace manifest codes (`BOM-GARMENT-01`, `RFQ-TP-...`) repeat across every sheet to anchor the product's visual signature.
