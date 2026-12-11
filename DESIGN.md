# TukarPasok Design System: Control Room

Single source of truth for the TukarPasok interface. If CSS or components drift from this file, this file wins.

## 1. Discovery

- **Artifact:** SaaS operations console (decision tool), desktop first, works down to tablet and phone.
- **Users:** PPIC staff who paste or upload a supplier notice (Operator), the procurement manager who approves (Approver), and Tech League judges who smoke-test it in about three minutes.
- **Primary outcome:** turn a supplier price shock into a costed local-mill plan, then let a human approve the sample request. The approval gate is the moment that matters.
- **Positioning:** technical and industrial, not playful, not corporate-bland.
- **Adjectives:** precise, decisive, calm under pressure, industrial, trustworthy.
- **Essence:** signage over noise.
- **Language:** bilingual, Bahasa Indonesia default, English via a flag-only toggle (each flag has a text label for screen readers). Backend-generated summaries stay in their source language.

## 2. Aesthetic commitment

Industrial control room. Graphite surfaces and ink, structural edges instead of soft shadows, and safety orange used the way a factory uses it: only where a person must act. Everything else is neutral, so the orange is never decoration.

Rejected candidates: "Fresh ledger" (evergreen and lime, fintech) and "Nusantara works" (sogan brown and turmeric). Control room won because it fits a shop-floor procurement tool and gives the approval gate the strongest visual signal.

### Signature move: one orange action

Safety orange appears on exactly one control per view: the manager's "approve and request samples" button, inside a plain approval card (lock icon, "waiting for manager approval", submitter initial). An earlier lockout-tag drawing of the gate was dropped because users read it as an unexplained ticket.

## 3. Typography

- **Archivo** (variable, width axis): all UI text. Headings and key figures use width 112 to 118 (semi-expanded) for a signage feel; body uses width 100.
- **IBM Plex Mono**: money, quantities, percentages, codes and the agent trace. Always `font-variant-numeric: tabular-nums`.
- **Scale:** minor third (1.2), base 15px: 12.5 / 15 / 18 / 21.6 / 26 / 31 px.
- **Weights:** 400 body, 600 labels and buttons, 700 headings and key figures.
- Sentence case everywhere. No all-caps except 11px tag labels with 0.06em tracking.

## 4. Color (OKLCH, light / dark)

Hue 240 neutrals at very low chroma (graphite), one accent at hue 45 (safety orange). Distribution about 60 neutral, 30 graphite ink and edges, 10 orange.

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `--bg` | oklch(0.972 0.004 240) #F3F6F8 | oklch(0.165 0.008 240) | Page canvas |
| `--surface` | oklch(0.995 0.002 240) #FCFEFF | oklch(0.205 0.009 240) | Panels |
| `--surface-2` | oklch(0.955 0.005 240) | oklch(0.245 0.010 240) | Wells, table headers, hover |
| `--fg` | oklch(0.22 0.014 240) #151C21 | oklch(0.94 0.005 240) | Text |
| `--muted` | oklch(0.50 0.014 240) #5C646B | oklch(0.72 0.012 240) | Secondary text |
| `--border` | oklch(0.885 0.006 240) | oklch(0.31 0.010 240) | Dividers only |
| `--control` | oklch(0.62 0.012 240) | oklch(0.52 0.012 240) | Input and control edges (3:1) |
| `--brand` / `--on-brand` | graphite / near-white | near-white / graphite | Secondary-important buttons |
| `--accent` / `--on-accent` | oklch(0.71 0.19 45) #FE7222 / graphite | oklch(0.72 0.175 48) / graphite | The one primary action |
| `--accent-ink` | oklch(0.53 0.16 42) | oklch(0.78 0.15 52) | Orange text, orange fill edge in light |
| `--success`, `--warning-ink`, `--error` (+ `-bg`) | see `globals.css` | see `globals.css` | States, always with icon and text |
| `--focus` | oklch(0.60 0.19 45) | oklch(0.75 0.16 50) | 2px focus ring, 2px offset |

Verified with WCAG 2.x math: every text pair is at least 4.5:1 in both modes, control edges at least 3:1. Raw orange on white is 2.7:1, so in light mode every orange fill carries a 1px `--accent-ink` edge.

## 5. Tokens

- **Spacing:** 4px base; 4, 8, 12, 16, 24, 32, 48. Tight inside groups (8 to 12), generous between sections (24 to 32).
- **Radius:** one radius, 6px, everywhere. Nested elements follow inner = outer − padding (the FX refresh button inside its 2px-padded box is 4px).
- **Elevation:** defined edges only (1px `--border` or `--control`). No drop shadows on panels. The dialog is the only layer above the page.
- **Motion:** under 300ms for UI. Ease-out `cubic-bezier(0.22, 1, 0.36, 1)` for things entering or leaving, ease-in-out `cubic-bezier(0.645, 0.045, 0.355, 1)` for things moving. Only opacity, transform, scale and rotate.
  - Buttons scale to 0.97 while pressed.
  - Entrances start at scale 0.95 and opacity 0, never scale 0; groups (impact figures, plan rows, trace steps) stagger 70ms per item.
  - The sample request dialog opens from scale 0.95 (`@starting-style`).
  - Key figures roll like an odometer when they change (`Rolling`), with `will-change: transform`; the real value stays selectable and readable by screen readers.
  - Hover styles only under `(hover: hover) and (pointer: fine)`; controls used all day (segmented switches, nav) change instantly.
  - Touch screens get 44px hit areas around small controls.
  - Everything is reduced under `prefers-reduced-motion`.

## 6. Layout

- **Header:** one row. Wordmark, three icon tabs (labels from 768px), a connection icon, the USD/IDR chip, a persona button (avatar plus role, click to switch) and a settings menu (native popover) holding language, theme and reset.
- **Navigation:** three destinations only (Workspace, Local mills, History). The agent trace is not a destination; it lives beside the decision it explains.
- **Workspace (progressive disclosure):** left column is the input (notice text or upload, order, then FX and margin settings folded under "Settings"); center is the decision (impact figures, mill plan, approval card and actions); right is the agent trace, collapsible. Below 1280px the trace moves under the decision; below 900px everything stacks.
- Change requests and quantity edits open inline inside the decision panel, never as separate screens.

## 7. Components

- **Buttons ranked by importance:** primary (orange, one per view), secondary (graphite fill), tertiary (outlined), ghost. Every button has hover, active, focus-visible, disabled and busy states.
- **Tables:** text left-aligned, numbers right-aligned in Plex Mono tabular figures, 1px row dividers.
- **Status:** icon plus text plus color, never color alone.
- **Forms:** visible labels, inline errors under the field that keep the input.
- **Icons:** one set, 1.75 stroke, 20px grid, rounded joins.

## 7b. Copy

- No arrow characters and no middle dots as separators. Show change with a trend icon chip; separate facts with space and an icon.
- Prefer an icon with a tooltip (and screen-reader text) over a visible label when the icon is unambiguous.
- Say it once. No helper sentence where a label, counter or tooltip does the job; no eyebrow labels over obvious content; no step-number badges.
- Headlines state the result ("Margin 10,8% → 16,4% dengan 2 pabrik lokal"), not the section name.
- Technical detail (tool names, latency, raw payloads, webhook targets) lives one click away: in trace step details, tooltips or the sample request sheet.

## 8. Dark mode

Designed, not inverted: near-black graphite canvas, elevation by lightness (bg, surface, surface-2), off-white text, slightly desaturated orange. Follows the device setting with a manual toggle.

## 9. Accessibility

WCAG 2.2 AA: contrast as above, visible focus everywhere, keyboard reachable controls, 24px minimum targets (buttons 40px), `aria-live` for run progress, flag buttons labelled "Bahasa Indonesia" and "English".

## 10. Slop audit (2026-12-11, checked in the running app at 1440px, ~1060px and 375px, light and dark)

- **Type and color:** Archivo and IBM Plex Mono, no Inter or system face; graphite plus one orange, no indigo or violet, no gradients, no glass, no cream canvas. Pass.
- **Signature:** orange appears only on the single approve action. Pass.
- **Structure:** asymmetric three-column workbench with the trace beside the decision, not hero/cards/CTA. Pass.
- **Components:** buttons ranked primary, secondary, tertiary, ghost, with hover, active, focus-visible, disabled and busy states; forms use visible labels and inline errors; tables right-align tabular figures. Pass.
- **Status:** every state carries an icon and text, not color alone (status badge, FX scenarios say "below floor"). Pass.
- **Motion:** 120 to 200ms ease-out on opacity and transform only, spinners only during real work, everything reduced under `prefers-reduced-motion`. Pass.
- **Accessibility:** contrast verified numerically (section 4), 2px focus ring, 32px minimum targets, native `<dialog>` with Escape and backdrop close, `aria-live` for progress and trace, language flags labelled. Pass.
- **Fixed during the audit:** impact figures overlapping at 1440px (now a self-sizing grid), dot decimals in Indonesian (now locale-aware), the plan table scrolling sideways (spec gap moved into the mill cell), inputs losing focus inside the gate (nested components replaced with render functions).
- **Known gaps:** text generated by the backend and by the offline fallback (trace summaries, conflict notes, approval timestamps) stays in its source language, mostly English.

## Changelog

- 2026-12-11 (c): Second de-slop pass: removed the lockout tag, arrows and dot separators; icon chips and trend chips; header to one row with a persona button and a settings popover; trace shows titles only; exchange-arrows favicon.
- 2026-12-11 (b): Cut copy across the app, result headlines, one 6px radius, motion system (press scale, staggered entrances, rolling figures, tag release, dialog entrance), touch hit areas, favicon (lockout tag) and a custom 404.
- 2026-12-11: Replaced the Deep Teal and Gold system with Control room (graphite and safety orange, Archivo and IBM Plex Mono, lockout-tag signature).
