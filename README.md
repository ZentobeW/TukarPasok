# TukarPasok

TukarPasok is a B2B digital e-procurement and FX-shock costing console for Indonesian mid-size factories. It reads unstructured supplier price-hike notices (text, WhatsApp screenshots, or PDFs), excludes buyer-nominated materials from unauthorized swaps, recalculates Bill of Materials (BOM) unit costs deterministically, solves multi-vendor Indonesian mill splits, and gates outbound Sample-RFQ dispatches behind a separation-of-duties PostgreSQL Human-in-the-Loop (HITL) approval trigger.

Built for Tech League 2026 (Software Development), GDGoC IPB University.

## 1. Key Features

- **Three seeded scenarios with distinct outcomes:** The same pipeline (read notice, cost the shock, query Supabase mills, solve split, lock for approval) reaches a different outcome per BOM:
  - `BOM-GARMENT-01` (Nominated exclusion + split order): Excludes buyer-nominated trim (`NOM-ZIP-03`) from any swap and splits factory-controlled Combed 30s cotton fabric across Indonesian mills.
  - `BOM-FOOTWEAR-02` (Prompt-injection defense): Untrusted supplier text trying to skip approval or auto-send a bulk PO is flagged (regex guard plus Gemini's security classifier) and ignored while the database approval lock holds.
  - `BOM-BEVERAGE-03` (No domestic substitute): Zero domestic mills carry specialty EVOH barrier resin by default, so the run branches to an honest renegotiation recommendation and 3-scenario USD sensitivity band instead of fabricating a supplier.
- **Multimodal screenshot & PDF reading (`POST /api/signals/extract-file`):** Staff can drag and drop a WhatsApp screenshot (PNG/JPG/WEBP) or scanned supplier PDF (up to 8 MB). Gemini transcribes the notice, extracts the USD rate, price increase %, and delay days, auto-selects the matching Production Order, and passes the parsed signal directly into costing (1 API call total). Ready-to-test demo files live in `docs/demo_assets/`.
- **Live USD/IDR FX feed + editable alert threshold (`GET /api/fx/live`):** Automatically fetches live USD/IDR market spot rates (Open ER API / Frankfurter with safe fallback), records snapshots in Supabase `public.fx_snapshots`, and lets Staff or Managers edit the `FX alert (Rp)` threshold directly in the Workspace.
- **LLM for language, Python for numbers:** Gemini (`gemini-4-hydrogen`, rotating automatically across `gemini-3.5-flash-lite`, `gemini-3.5-flash`, and `gemini-3.1-flash-lite` on `429` quota limits or `503` spikes) parses messy Bahasa Indonesia / English notices and Manager rejection notes. Pure Python `decimal.Decimal` code (`backend/app/engine/costing.py`) runs 100% of Rupiah/USD math, FX sensitivity bands, split-order solving, and smallest-relaxation suggestions.
- **Database-enforced HITL & Maker-Checker lock:** A PostgreSQL `BEFORE UPDATE` trigger (`trg_enforce_hitl_before_dispatch`) requires `WAITING_APPROVAL` -> `APPROVED_BY_HUMAN` -> `DISPATCHED`, enforces an `APPROVER` signature, and blocks self-approval (the person who submitted the check cannot approve it). All 9 `public` tables in Supabase have Row Level Security (RLS) enabled.
- **Two-way Telegram confirmation + real A4 PDF dispatch:** Once PostgreSQL commits Manager approval, TukarPasok sends the local mill split summary with interactive inline buttons (`Confirm sample (2d)` / `Unable to supply`) and attaches a ReportLab A4 PDF (`sendDocument`) to Telegram. Tapping a button on Telegram updates Supabase and refreshes the browser UI live (via local background `getUpdates` polling with zero ngrok needed, or `POST /api/webhooks/telegram` in cloud deployments).
- **Live Supabase hydration, persistent `History` tab, and `+ Add local mill` CRUD:** Production orders and local mills hydrate from Supabase (`GET /api/boms`), browser sessions persist in `localStorage` so past checks remain reopenable in **`History`**, and users can add new Indonesian mills live (`POST /api/suppliers`) to see the solver immediately incorporate them.
- **Manager-friendly Activity breakdown + judge Developer view:** Every step in **`Activity`** expands into plain business rows by default (`See breakdown`), with a 1-click **`Developer view`** switch to inspect tool names, latency, and raw JSON payloads during judging.

## 2. Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS v4, Phosphor icons | "Signal" dashboard (Geist, zinc + one signal-green accent, see `DESIGN.md`), Light/Dark toggle, A4 print layout |
| Backend API | Python 3.12+, FastAPI, Uvicorn, Pydantic v2 | REST API, multipart upload, Telegram background sync |
| Multimodal LLM | `google-genai` (`models.generate_content`, JSON schema) | `gemini-4-hydrogen` + multi-model fallback chain for text, screenshots, PDFs, and Indonesian constraints |
| Deterministic Engine | Python `decimal.Decimal` | Exact COGS math, 3-scenario FX sensitivity, split-order solver, smallest-relaxation advisor |
| Database | PostgreSQL 16 / Supabase (Transaction Pooler `:6543`) | BOMs, domestic mills, persistent run history, `approver_policies`, RLS, and SQL-trigger HITL lock |
| Document & Dispatch | ReportLab, HTTPX, Telegram Bot API | A4 Sample-RFQ PDF generation, live FX fetch, two-way Telegram inline buttons |

## 3. System Prerequisites

- Node.js 20+ and npm 10+
- Python 3.12+
- PostgreSQL 16+ (Supabase Transaction/Session Pooler or local Docker)
- Google Gemini API key (optional for running offline fallback mode or `pytest` unit tests)
- Optional Telegram Bot token from `@BotFather` for live two-way Telegram dispatch

## 4. Environment Variables

Copy `.env.example` to `.env` before starting the backend (never commit `.env`):

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes (backend) | Supabase Pooler (`:6543` / `:5432`) or local PostgreSQL URI (`sslmode=require` and `prepare_threshold=None` are applied automatically for Supabase) |
| `GEMINI_API_KEY` | Yes (live AI) | Google AI Studio API key for `google-genai` |
| `GEMINI_MODEL` | No | Primary model, defaults to `gemini-4-hydrogen` |
| `GEMINI_FALLBACK_MODEL` | No | First fallback on 429/503, defaults to `gemini-3.5-flash-lite` |
| `GEMINI_SECONDARY_FALLBACK_MODELS` | No | Additional quota-rotation models (`gemini-3.5-flash,gemini-3.1-flash-lite`) |
| `FX_FALLBACK_USD_IDR` | No | Offline USD/IDR fallback rate (`18417.00`) |
| `FX_BREACH_THRESHOLD_USD_IDR` | No | Default FX alert threshold (`18350.00`, also editable live in the UI) |
| `TELEGRAM_BOT_TOKEN` | No | Bot token for outbound Sample-RFQ + A4 PDF and two-way inline button sync |
| `TELEGRAM_DEMO_CHAT_ID` | No | Target Telegram DM or group chat ID (auto-detected if unset after tapping Start) |
| `WEBHOOK_FALLBACK_URL` | No | Optional HTTP webhook fallback URL |
| `BACKEND_CORS_ORIGINS` | No | Allowed frontend origins (default `http://localhost:3000`) |
| `NEXT_PUBLIC_API_URL` | No | FastAPI base URL (default `http://localhost:8000`) |

## 5. Getting Started

### Initialize Supabase (or Local Docker Postgres)

Option A: **Supabase** (set `DATABASE_URL` in `.env`, then run the bootstrap script or paste `database/supabase_setup.sql` in Supabase SQL Editor):

```bash
cd backend
python -m venv .venv
# PowerShell: .\.venv\Scripts\Activate.ps1
# Bash:       source .venv/bin/activate
pip install --prefer-binary -r requirements.txt
python scripts/init_db.py
```

Option B: **Local Docker PostgreSQL**:

```bash
docker compose up -d db
```

### Run Backend Tests & API Server

```bash
# From repo root (with backend/.venv active)
pytest backend/tests -v
uvicorn app.main:app --app-dir backend --reload --port 8000
```

Verify health at `http://localhost:8000/api/health` and OpenAPI docs at `http://localhost:8000/docs`.

### Run the Frontend Console

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. The cloud icon in the sidebar shows the Supabase and Gemini connection; a yellow banner appears if the backend is offline.

### Deploy (automatic on push to `main`)

`.github/workflows/deploy.yml` deploys to Vercel production on every push to `main`, from any contributor's machine:

- `frontend/` changes deploy the `tukarpasok` project (https://tukarpasok.vercel.app).
- `backend/` changes deploy the `tukarpasok-api` project.
- **Actions → Deploy to Vercel → Run workflow** deploys both by hand.

One-time setup by a repository admin: create a token at https://vercel.com/account/tokens (scope: the Denin team), then add it under **Settings → Secrets and variables → Actions** as `VERCEL_TOKEN`. Until it exists, the deploy jobs skip with a warning.

## 6. Key API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Verifies Supabase connection, 9-table schema readiness, and Gemini config |
| `GET` | `/api/fx/live` | Fetches live USD/IDR spot rate, saves snapshot to Supabase, evaluates alert threshold |
| `GET` | `/api/boms` | Returns BOMs, line items, active Indonesian mills, and session policies from Supabase |
| `POST` | `/api/suppliers` | Adds a new custom Indonesian mill directly to Supabase `public.domestic_suppliers` |
| `POST` | `/api/signals/extract-file` | Multimodal Gemini extraction for uploaded PNG/JPG/WEBP screenshots and PDFs |
| `POST` | `/api/shocks/run` | Runs costing shock, split optimization, and persists run + Activity steps to Supabase |
| `GET` | `/api/runs` | Lists persisted runs for the current browser session |
| `GET` | `/api/runs/{run_code}` | Hydrates a saved run back into the Workspace |
| `GET` | `/api/runs/{run_code}/status` | Live polling endpoint for two-way Telegram confirmation updates |
| `POST` | `/api/runs/{run_code}/hitl` | Processes Manager `APPROVE`, `APPROVE_WITH_EDIT`, or `REJECT_WITH_CONSTRAINT` |
| `GET` | `/api/runs/{run_code}/pdf` | Streams generated ReportLab A4 Sample Request PDF |
| `POST` | `/api/webhooks/telegram` | Receives Telegram inline-button callback updates in cloud deployments |
| `POST` | `/api/demo/reset` | Clears transient runs and policies for the current `session_id` |

## 7. Quick Demo Walkthrough

1. **Staff submits a price check (text or screenshot/PDF):** Stay in **`Staff`** role, paste a supplier notice or drag `docs/demo_assets/sample-whatsapp-price-hike.png` onto the message box. TukarPasok reads it with Gemini, protects buyer-nominated trim `NOM-ZIP-03`, proposes a 2-mill split, and locks at `Waiting for approval`.
2. **Manager requests changes in Bahasa Indonesia:** Switch to **`Manager`**, click **`Request changes`**, and enter `"Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari"`. Gemini updates the solver bounds and recalculates a compliant split.
3. **Approve & live two-way Telegram confirmation:** Click **`Approve & request samples`**. PostgreSQL validates `trg_enforce_hitl_before_dispatch`, sends the mill split + A4 PDF + inline buttons to Telegram, and tapping **`Confirm sample (2d)`** on Telegram updates the web screen live to **`Sample delivery confirmed`**.
4. **Custom mill & persistent history:** Open **`Local mills`** -> click **`+ Add local mill`** to add a new mill into Supabase and immediately see it win the next split. Refresh the page and reopen any prior check from **`History`**.
5. **Edge-case checks:** Test `BOM-FOOTWEAR-02` for prompt-injection defense and `BOM-BEVERAGE-03` for honest zero-domestic-substitute escalation.

## 8. Demo Personas & Synthetic Data Notice

- **Access:** No login required. Toggle between **Staff** (`Rina Wulandari`, submits checks) and **Manager** (`Budi Santoso`, approves or requests changes) in the header. Identities are assigned server-side and self-approval is blocked at both API and PostgreSQL trigger levels.
- **Synthetic Data Notice:** All factories, suppliers, BOM costs, OTD/defect figures, and demo files in `docs/demo_assets/` are synthetic demonstration data (`Data sintetis untuk demonstrasi`) in compliance with Tech League 2026 Guidebook Section 07 Rule 9.

## 9. Repository Structure

```text
TukarPasok/
├── DESIGN.md               # Deep Teal & Gold visual system and verified WCAG AA contrast tokens
├── README.md               # Project overview, API reference, and setup guide
├── docker-compose.yml      # Local PostgreSQL 16 with auto-loaded schema and seed
├── database/               # schema.sql (RLS + HITL trigger), seed.sql, supabase_setup.sql, migrations/
├── backend/                # FastAPI API, Gemini multimodal orchestrator, Decimal engine, Telegram sync, PDF builder, pytest
├── frontend/               # Next.js 15 TypeScript console (Workspace, Activity, Local mills, History)
└── docs/                   # Architecture spec, roadmap, proposal outline, compliance checklist, demo_assets/
```

## 10. License and Acknowledgments

- **License:** MIT License (`LICENSE`).
- **AI Assistance Declaration:** Developed by the team with AI-assisted coding, design review, debugging, and documentation tools, declared in the official *Surat Pernyataan Orisinalitas* and *Pitch Deck* per Tech League 2026 guidelines.
- **Acknowledgments:** Built for Tech League 2026 by GDGoC IPB University using Google Gemini (`google-genai`), FastAPI, Next.js, Supabase PostgreSQL, and Telegram Bot API.
