# TukarPasok Design System: Signal

Single source of truth for the TukarPasok interface. If CSS or components drift from this file, this file wins.

## 1. Discovery

- **Artifact:** operations dashboard (decision tool), desktop first, works down to a 375px phone.
- **Users:** PPIC staff who paste or upload a supplier notice (Operator), the procurement manager who approves (Approver), and Tech League judges who smoke-test it in about three minutes.
- **Primary outcome:** turn a supplier price shock into a costed local-mill plan, then let a human approve the sample request.
- **Positioning:** a calm, modern finance-grade dashboard. Not industrial signage, not playful.
- **Adjectives:** clear, calm, confident, precise, quiet.
- **Essence:** one number, one action.
- **Language:** bilingual, Bahasa Indonesia default, English in the settings menu.

## 2. Aesthetic commitment

Quiet zinc surfaces, generous space and a single signal-green accent that means "the plan, go". The page answers one question first (what is my margin now, and what does the plan bring it back to) in one big number, then explains it with a small chart, a stat strip and the plan table. Everything else is one click away.

Replaced "Control room" (graphite and safety orange, Archivo and Plex Mono) on 2026-12-11. Why: it read as cluttered: boxes inside boxes, mono figures everywhere, four equal metric tiles with no hero, red/green/orange competing, the trace permanently taking a column, labels repeating titles.

### Signature move: the margin rail

A three-row bar read-out beside the hero number: margin before the hike (grey), after the hike (ink, red value and icon if under the minimum) and with the plan (green), all against a dashed minimum-margin line. Bars grow from the left on load. It is the product in one glance and the only chart on the page.

### Logo

Two rounded "supply lanes" on an ink tile: the top one shifted right in green, the bottom one in white. "Tukar" (swap) drawn as an offset, not as arrows. Wordmark `tukarpasok`, lowercase, Geist semibold, `pasok` in muted. Files: `LogoMark` and `Wordmark` in `src/components/icons.tsx`, favicon `src/app/icon.svg`.

## 3. Typography

- **Geist** (variable) for all UI text and figures; numbers use `font-variant-numeric: tabular-nums` (`.num`).
- **Geist Mono** only for machine codes: run and RFQ codes, tool names, raw JSON (`.code`).
- **Scale:** base 14px. 12 / 13.5 / 15 / 17 / 24–28 (page title) / 56–68 (hero figure).
- **Weights:** 400 body, 500 labels and buttons, 600 headings and figures.
- Sentence case. No all-caps labels.

## 4. Color (OKLCH, light / dark via `light-dark()`)

| Token | Role |
| --- | --- |
| `--bg`, `--surface`, `--surface-2` | Canvas, cards, wells and hover. Zinc at hue 260, chroma ≤ 0.006 |
| `--fg`, `--muted` | Text and secondary text |
| `--border`, `--control` | Dividers; input and outlined-button edges |
| `--invert` / `--on-invert` | Secondary buttons, tooltips, manager avatar |
| `--accent` / `--on-accent` | Signal green fill oklch(0.80 0.20 138) with dark green text. The one primary action and the plan bar |
| `--accent-ink`, `--accent-soft` | Green text on surfaces (hero figure), green tint (pills, released state) |
| `--danger`, `--warn` (+ `-soft`) | Only when something is wrong, always with an icon |
| `--focus` | 2px focus ring |

Distribution is roughly 90 neutral, 8 ink, 2 green. Green never decorates: it marks the plan, the recovered margin and the single primary button.

## 5. Tokens

- **Spacing:** 4px base; tight inside groups (4–12), generous between sections (32–48).
- **Radius:** two values. 12px for cards, dialogs and menus; 8px for controls. Inner = outer − padding (FX refresh button 6px inside its 36px chip). Pills and avatars are fully round.
- **Elevation:** flat cards with a 1px border. Only floating things (approval bar on desktop, menus, dialogs, drawer) get `--shadow-float`.
- **Motion:** `--ease-out` cubic-bezier(0.22, 1, 0.36, 1) for entering, `--ease-in-out` for moving; 120 to 280ms.
  - Buttons scale to 0.97 while pressed.
  - Sections fade up 4px, staggered 60ms.
  - Rail bars grow from the left (700ms, staggered 120ms).
  - Key figures (hero, margin-rail values, stat strip) roll like a slot machine when they appear or change (`Rolling`): each digit starts at a random value, spins about three cycles and settles left to right (900ms plus 110ms per digit, ease-out expo), staggered after the bars. Under reduced motion the digits flick through random values in place for about half a second instead of sliding.
  - Dialogs scale in from 0.96; the trace drawer slides in from the right.
  - Tooltips fade in after 350ms hover, instantly on keyboard focus, and hide on scroll, click or Escape.
  - Everything else is reduced under `prefers-reduced-motion`.

## 6. Layout

- **Shell:** a 72px icon rail (logo, three destinations, connection, settings) on tablet and up; a single top strip on phones.
- **Page header:** title left, then the USD/IDR chip with refresh and the persona switch on the right.
- **Workspace:** the page title is the production order switcher (a heading with an invisible native select over it), factory and batch size under it. Left column (380px, sticky): one composer card with the supplier message, attach and rates/limits icon buttons, and the check button. Right column: status and trace count, hero figure and margin rail, stat strip, FX scenarios and protected items, plan table, approval bar.
- **Approval bar:** floats at the bottom of the result on desktop, sits in flow on phones. Quantity edits and change requests open inside it.
- **Agent trace:** a right-hand drawer, opened from the step-count button. Steps show icon, title, time and summary; details and raw JSON expand inline.
- **Mills and History:** a page header, filter tabs where needed, then one card holding the table. Adding a mill opens a dialog.

## 7. Components

- **Buttons ranked by importance:** primary (green, exactly one per view: "Check price impact" until a plan waits for approval, then "Approve and request samples"), secondary (ink), tertiary (outlined), ghost. Icon-only buttons always carry `aria-label` and a `data-tip` tooltip. Tooltips render through one `TooltipLayer` in the top layer, placed by script and kept inside the viewport, so no card, rail or dialog can clip or cover them.
- **Tables:** no fills, hairline rows, text left, numbers right in tabular figures, units in muted text.
- **Pills:** status (icon + text), counts, rules and file chips.
- **Forms:** visible labels, inline errors under the field that keep the input.
- **Icons:** Phosphor, regular weight, fill for the active nav item and a few status marks. One set only.
- **Empty states:** icon, one line, one action (History); current margin plus a dashed prompt (Workspace).
- **Loading:** inline spinner with the agent's current step, skeleton blocks for the first check.

## 8. Copy

- Say it once. No helper sentences where a label, count or tooltip does the job.
- Labels over sentences: the hero reads "Margin with local plan 16.4%", not a sentence plus the number.
- The full result headline ("Margin back to 16.4% with 2 local mills") stays as a screen-reader heading.
- No "demo" or "synthetic" labels in the interface; the data set itself is documented in the README.

## 9. Dark mode

Designed, not inverted: near-black zinc canvas, elevation by lightness (bg, surface, surface-2), off-white text, the green slightly lighter. Follows the device setting with a manual toggle in settings.

## 10. Accessibility

WCAG 2.2 AA: text contrast ≥ 4.5:1 in both modes (green text uses `--accent-ink`), visible focus everywhere (composer shows a ring on the card), keyboard-reachable controls, native `<dialog>` and popover for Escape and light dismiss, 44px touch targets around small controls, `aria-live` for run progress and trace, status never by color alone.

## 11. Slop audit (2026-12-11, running app at 1440px and 375px, light and dark, EN and ID)

- **Type and color:** Geist with mono limited to codes; zinc plus one green; no gradients, glass or glows. Pass.
- **Hierarchy:** one hero figure per view, the rail as the only chart, cards reduced to the composer, tables and the approval bar. Pass.
- **Accent discipline:** green on the plan bar, hero figure, recovered pill and one primary button. Red only on below-minimum values with an icon. Pass.
- **Components:** full button states, tooltips on icon buttons, inline errors, tabular numbers. Pass.
- **States:** empty (current margin + prompt), loading (skeleton + live step), offline banner, infeasible and no-local-mill panels, released state. Pass.
- **Fixed during the audit:** tooltips clipped by the approval card and covered by the rail (moved to a top-layer tooltip), order title collapsing on phones, FX row overflowing at 375px, approval bar covering the hero on phones, order switcher truncating early, dev badge covering settings.
- **Known gaps:** text from the backend and the offline fallback (trace summaries, conflict notes, approval timestamps) stays in its source language.

## Changelog

- 2026-12-11 (f): Random slot-machine roll on hero, rail and stat figures, with an in-place scramble for reduced motion.
- 2026-12-11 (e): Top-layer tooltip replaces CSS tooltips; removed the demo pill and synthetic-data notes from the interface.
- 2026-12-11 (d): Full redesign to "Signal": Geist, zinc and signal green, new logo, icon rail, order switcher as page title, composer card, hero figure with margin rail, stat strip, floating approval bar, trace drawer, add-mill dialog, Phosphor icons.
- 2026-12-11 (c): Control room second de-slop pass.
- 2026-12-11 (b): Control room copy and motion pass.
- 2026-12-11: Replaced Deep Teal and Gold with Control room.
