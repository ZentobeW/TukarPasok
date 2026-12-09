# TukarPasok Frontend (Warm Industrial Ledger)

Operational console built with Next.js 15, React 19, TypeScript, and Tailwind CSS v4 following `DESIGN.md`.

## Structure

- `src/app/layout.tsx`: Self-hosted Google Fonts (`Fraunces`, `Plus Jakarta Sans`, `IBM Plex Mono`), `<meta name="color-scheme" content="light dark">`, and inline FOUC-prevention script.
- `src/app/globals.css`: WCAG AA verified light/dark tokens using CSS `light-dark()`, pointer-cursor base layer, native `<dialog>` scroll containment, and three-state responsive grid (`<768px` ARIA tabs, `768px-1179px` two-column tablet ledger, `>=1180px` three-column desktop workbench).
- `src/components/ProcurementConsole.tsx`: Interactive BOM queue, unstructured supplier notice trigger, Cost and Spec Diff decision ledger, HITL approval gate (Approve, Edit Split Qty, Reject with Natural-Language Constraint), and live tool-trace inspector.
- `src/components/SampleRfqDialog.tsx`: Native `<dialog>` costing sheet and physical sample-RFQ manifest with print/PDF and webhook JSON copy controls.
- `src/components/ThemeToggle.tsx`: Two-state light/dark scheme toggle synchronized via `<meta name="color-scheme">` and `localStorage`.
- `src/components/Icons.tsx`: Six purpose-built 1.75px square-cap operational SVGs.
- `src/lib/procurementEngine.ts`: Deterministic TypeScript mirror of `backend/app/engine/costing.py`.
