# TukarPasok Design Direction (Deep Teal and Gold)

Design Read: B2B procurement control and FX-shock response workspace for Indonesian factory procurement teams and Tech League judges, in a Deep Teal and Gold structured utility style, dial ENERGY 2 / RHYTHM 2 / MOTION 1.

## Identity and Dials

- **Identity:** Deep Teal and Gold Procurement Control. Crisp white operational sheets over a pale sage-chalk canvas (`#F5F6F2`), anchored by Deep Teal (`#0D7377`) for authorized system actions and calibrated Antique Gold (`#D4AF37` borders, `#7D610B` readable ink) for financial variance and risk callouts.
- **Wordmark (R-23):** Typographic control label `TUKARPASOK / PROCUREMENT CONTROL` paired with clean `Poppins` workspace headings (no assumed icon logo).
- **Dials:**
  - `ENERGY 2`: Confident, structured two-column operational hierarchy with generous padding and clear financial variance callouts.
  - `RHYTHM 2`: Asymmetric `3fr 2fr` desktop split (supplier input and cost comparison on the left, risk flags and domestic mill matches on the right) collapsing cleanly to single-column cards on tablet and phone.
  - `MOTION 1`: Subtle button hover/press transitions only. Zero floating loops, zero pulsing status dots, full `prefers-reduced-motion` compliance.

## Palette (R-01, R-21, R-25, R-29)

Active palette uses 1 primary action color (Deep Teal), 1 calibrated warning/variance accent (Antique Gold), and 1 error/security signal (Oxblood Crimson) over neutral chalk/white surfaces. Every text pairing was verified with `antislop-human/contrast-check.py` (all >= 4.5:1; note raw `#D4AF37` fails text contrast at 2.10:1 and is strictly restricted to decorative borders and dividers).

| Token | Light Mode | Dark Mode | Purpose | Verified Contrast |
| --- | --- | --- | --- | --- |
| `--bg-canvas` | `#F5F6F2` | `#111615` | Pale sage-chalk / deep slate canvas | Ground plane |
| `--bg-surface` | `#FFFFFF` | `#181F1E` | Operational card sheet | Primary plane |
| `--bg-well` | `#FBFCFA` | `#202927` | Inset input and specification well | Secondary plane |
| `--ink-primary` | `#2A2A2A` | `#EEF2F0` | Headings, values, body text | 14.35:1 (L) / 14.83:1 (D) |
| `--ink-secondary` | `#525E5B` | `#A4B2AE` | Labels, metadata, units | 6.75:1 (L) / 7.62:1 (D) |
| `--border-rule` | `#D9DED9` | `#2D3835` | Card and table hairline rules | Structural rule |
| `--border-control` | `#9CA8A3` | `#586964` | Input and secondary button borders | Visible boundary |
| `--teal` | `#0D7377` | `#45C4C9` | Primary brand action and selected mill state | 5.62:1 (L) / 7.97:1 (D) |
| `--teal-btn-bg` / `--teal-btn-ink` | `#0D7377` / `#FFFFFF` | `#3BBAC0` / `#0E1717` | Primary CTA button fill and text | 5.62:1 (L) / 7.78:1 (D) |
| `--gold-border` | `#D4AF37` | `#C7A33A` | Warning callout and reject-action border only | Non-text accent |
| `--gold-ink` | `#7D610B` | `#E6C456` | Readable antique gold for variance figures | 5.85:1 (L) / 9.89:1 (D) |
| `--gold-tint-bg` / `--gold-tint-ink` | `#FFFAF0` / `#735808` | `#292211` / `#EBD075` | Margin breach callout surface and text | 6.45:1 (L) / 10.38:1 (D) |
| `--crimson-bg` / `--crimson-ink` | `#FEF2F2` / `#9F1D22` | `#2B1416` / `#FCA5A5` | Security injection block and infeasible alerts | 7.18:1 (L) / 9.11:1 (D) |

## Typography (R-06)

- **UI, Headings, Controls, and Navigation:** `Poppins` in plain sentence case throughout so everyday factory staff never feel like they are using a developer terminal.
- **Financial Numerals and Technical JSON Inspector Only:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums`) reserved strictly for Rupiah/USD figures, percentages, quantities, and the expandable technical details inside the Activity tab.

## One-Line Decision Reasons (R-31)

- **Color:** Deep Teal anchors authorized actions and matched domestic mills while Antique Gold isolates FX variance and breach alerts against a calm neutral canvas.
- **Layout:** Asymmetric `3fr 2fr` workspace prioritizes the incoming supplier shock and cost comparison on the left while keeping risk flags and matched domestic mills scannable on the right; a floating bottom dock switches cleanly between Workspace, Agent Trace, and Suppliers without dead links.
- **Typography:** `Poppins` delivers clean, approachable product copy while `IBM Plex Mono` aligns currency and spec tables for instant visual scanning.
- **Left Border Accent (`border-l-4`):** Applied strictly as a live state signal on domestic mills currently selected in the active split allocation, never as static decoration.
- **Elevation:** Light hairline card shadows (`shadow-xs`) separate white sheets from the `#F5F6F2` canvas, with deeper elevation reserved for the floating navigation dock and native `<dialog>` manifest.
