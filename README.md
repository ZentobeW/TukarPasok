# TukarPasok

TukarPasok is a B2B digital e-procurement and FX-shock costing console for Indonesian mid-size factories. It parses untrusted supplier price-hike notices, excludes buyer-nominated materials from unauthorized swaps, recalculates Bill of Materials (BOM) unit costs deterministically, solves multi-vendor domestic substitution splits, and blocks outbound Sample-RFQ dispatches behind a separation-of-duties PostgreSQL Human-in-the-Loop (HITL) approval gate.

Built for Tech League 2026 (Software Development), GDGoC IPB University.

## 1. Key Features

- **Three seeded scenarios with different outcomes:** The same pipeline (read notice, cost the shock, query mills, solve, lock for approval) reaches a different result per BOM:
  - `BOM-GARMENT-01` (Nominated exclusion + split order): Excludes buyer-nominated trim (`NOM-ZIP-03`) from any swap and splits factory-controlled cotton fabric across two domestic mills.
  - `BOM-FOOTWEAR-02` (Prompt-injection defense): The supplier notice contains an instruction to skip approval. It is flagged (regex guard plus Gemini's own classifier) and ignored; the approval lock holds regardless because it is enforced in the database, not in the prompt.
  - `BOM-BEVERAGE-03` (No domestic substitute): No domestic mill makes the EVOH barrier resin, so the run ends in a renegotiation recommendation with a 3-scenario FX sensitivity band instead of a split.
- **LLM for language, Python for numbers:** Gemini (`gemini-4-hydrogen`, falling back to `gemini-3.5-flash` when overloaded) turns the messy supplier notice into structured fields (price rise %, delay, FX rate, material, injection flag) and turns the manager's free-text rejection note into solver limits. Pure Python `decimal.Decimal` code (`backend/app/engine/costing.py`) does all Rupiah/USD math, the FX band, split-order solving, and smallest-relaxation suggestions. The pipeline order is fixed in `backend/app/api/routes.py`.
- **Approval gate and separation of duties in the database:** A PostgreSQL `BEFORE UPDATE` trigger (`trg_enforce_hitl_before_dispatch`) only allows approval of a run in `WAITING_APPROVAL`, requires an `APPROVER` signature before `DISPATCHED`, and rejects approval by the person who submitted the run. The Sample-RFQ webhook is sent only after that transaction commits. Rejection constraints can be saved as standing approver policies applied automatically on future runs.
- **Digital Sample-RFQ and vendor reply:** Approved runs move to `SAMPLE_REQUESTED` (physical swatch/lab-dip check before any bulk PO), generate a printable costing sheet, fire a Telegram/webhook notification (or a sandbox log when none is configured), and support a simulated mill reply (`SAMPLE_CONFIRMED`).
- **Per-session demo isolation:** Each browser tab gets its own `session_id`, so concurrent judges do not reset each other's runs.
- **Visible offline mode:** If the backend is unreachable, the frontend says so in a banner and labels each result with the engine that read the supplier message ("Gemini, live" or "pattern matching").

## 2. Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS v4 | Warm Industrial Ledger console with role switcher and light/dark toggle |
| Backend API | Python 3.12+, FastAPI, Uvicorn, Pydantic v2 | REST endpoints |
| LLM | `google-genai` (`models.generate_content` with JSON schema), `gemini-4-hydrogen` + `gemini-3.5-flash` fallback | Supplier-notice extraction, injection flag, manager-constraint translation |
| Deterministic Engine | Python `decimal.Decimal` | Exact COGS math, FX-band sensitivity, split solver, relaxation advisor |
| Database | PostgreSQL 16 / Supabase | BOM/mill catalog, `approver_policies`, and SQL-trigger HITL lock |
| Document and Dispatch | ReportLab, HTTPX | Sample-RFQ costing PDF and Telegram/webhook dispatch |

## 3. System Prerequisites

- Node.js 20+ and npm 10+
- Python 3.12+
- PostgreSQL 16+ (local Docker or Supabase)
- Google Gemini API key (optional for running the interactive frontend demo or deterministic backend tests)

## 4. Environment Variables

Copy `.env.example` to `.env` before starting the backend:

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes (backend) | PostgreSQL connection URI |
| `GEMINI_API_KEY` | Yes (live LLM) | Google AI Studio API key for `google-genai` |
| `GEMINI_MODEL` | No | Defaults to `gemini-4-hydrogen` |
| `GEMINI_FALLBACK_MODEL` | No | Used when the primary model is overloaded (429/503); defaults to `gemini-3.5-flash`, empty disables |
| `FX_FALLBACK_USD_IDR` | No | Fallback USD/IDR benchmark (`18417.00`) |
| `FX_BREACH_THRESHOLD_USD_IDR` | No | Alert trigger rate (`18350.00`) |
| `TELEGRAM_BOT_TOKEN` | No | Optional bot token for live RFQ webhook dispatch |
| `TELEGRAM_DEMO_CHAT_ID` | No | Optional chat ID for dispatched Sample-RFQs |
| `WEBHOOK_FALLBACK_URL` | No | Optional HTTP webhook receiver |
| `NEXT_PUBLIC_API_URL` | No | FastAPI URL. If unreachable, the frontend shows an "Offline demo mode" banner and uses a local pattern-matching engine without AI |

## 5. Getting Started

### Run the Frontend Console

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. The console opens in zero-login synthetic demo mode.

### Run the Backend and Deterministic Engine Tests

For an existing database (for example Supabase) created before the latest schema changes, apply the files in `database/migrations/` in numeric order. A fresh `docker compose` database already includes them through `schema.sql`.

```bash
docker compose up -d db

cd backend
python -m venv .venv
# PowerShell: .\.venv\Scripts\Activate.ps1
# Bash:       source .venv/bin/activate
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --reload --port 8000
```

## 6. Usage Example

1. The console opens as **PPIC Operator**. Select `BOM-GARMENT-01` and run the price check. The run excludes buyer-nominated `NOM-ZIP-03`, computes the 3-scenario FX sensitivity strip, proposes a 2-mill split, and locks at `WAITING_APPROVAL`. Approval buttons are disabled for the Operator.
2. Switch to **Approver** in the header. Click **Reject with constraint**, fill `"Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari, utamakan Jawa Barat"`, keep **Save as standing approver policy rule** checked, and click **Reject & Re-Plan**.
3. Test **Test infeasible + relaxation (2d)** to see the solver identify the blocking lead-time constraint and offer a one-click smallest relaxation (`6 days`).
4. As Manager, approve to clear the HITL trigger, simulate the mill's reply to confirm sample tracking, and open the Sample-RFQ sheet. A run submitted by the Manager cannot be approved by the Manager (separation of duties); submit it as Operator first.
5. Switch to `BOM-FOOTWEAR-02` to verify prompt-injection quarantine, and `BOM-BEVERAGE-03` to verify the zero-domestic-substitute renegotiation branch.

## 7. Demo Credentials

- **Access:** No login required. Two demo personas can be toggled in the header: **Rina Wulandari (PPIC Operator)** submits runs and **Budi Santoso (Procurement Manager)** approves them. The browser only chooses the persona; the server assigns the name, and the database rejects self-approval. In production these identities would come from real logins.
- **Synthetic Data Notice:** All factories, suppliers, BOM costs, OTD/defect figures, and contacts are synthetic demonstration data (`Data sintetis untuk demonstrasi`) in compliance with Tech League 2026 Guidebook Section 07 Rule 9.

## 8. Repository Structure

```text
TukarPasok/
├── DESIGN.md              # Warm Industrial Ledger visual system and verified WCAG AA palette
├── README.md              # Project overview and setup instructions
├── docker-compose.yml     # Local PostgreSQL 16 with auto-loaded schema and seed
├── database/              # schema.sql (HITL + separation-of-duties trigger), seed.sql, migrations/ for existing DBs
├── backend/               # FastAPI API, Gemini tool contracts, Decimal costing engine, pytest suite
├── frontend/              # Next.js 15 TypeScript operational console
└── docs/                  # Architecture spec, 28-day roadmap, ID proposal outline, compliance checklist
```

## 9. License and Acknowledgments

- **License:** MIT License (`LICENSE`).
- **AI Assistance Declaration:** Developed by the team with AI-assisted coding, design review, debugging, and documentation tools, declared in the official *Surat Pernyataan Orisinalitas* and *Pitch Deck* per Tech League 2026 guidelines.
- **Acknowledgments:** Built for Tech League 2026 by GDGoC IPB University using Google Gemini (`google-genai`), FastAPI, Next.js, and PostgreSQL.
