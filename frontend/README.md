# TukarPasok Frontend (Deep Teal and Gold)

Shock response procurement console built with Next.js 15, React 19, TypeScript, and Tailwind CSS v4 following `DESIGN.md`.

## Structure

- `src/app/layout.tsx`: Self-hosted Google Fonts (`Poppins`, `IBM Plex Mono`), `<meta name="color-scheme" content="light dark">`, and inline FOUC-prevention script.
- `src/app/globals.css`: WCAG AA verified Deep Teal (`#0D7377`) and Antique Gold (`#D4AF37` borders, `#7D610B` light ink / `#E6C456` dark ink) tokens via CSS `light-dark()`, pointer-cursor base layer, and native `<dialog>` scroll containment.
- `src/components/ProcurementConsole.tsx`: Asymmetric `3fr 2fr` desktop workspace (Supplier message, Cost comparison, Risk flags, Domestic alternatives) plus floating bottom dock switching cleanly between `Workspace`, `Trace`, and `Suppliers`.
- `src/components/SampleRfqDialog.tsx`: Native `<dialog>` Sample-RFQ costing sheet with print/PDF and JSON copy controls.
- `src/components/ThemeToggle.tsx`: Two-state light/dark toggle backed by `<meta name="color-scheme">` and `localStorage`.
- `src/lib/procurementEngine.ts`: Deterministic TypeScript mirror of `backend/app/engine/costing.py`.
