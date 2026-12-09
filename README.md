# TukarPasok

TukarPasok is a B2B digital e-procurement and FX-shock costing console for Indonesian mid-size factories. It parses untrusted supplier price-hike notices, excludes buyer-nominated materials from unauthorized swaps, recalculates Bill of Materials (BOM) unit costs deterministically, solves multi-vendor domestic substitution splits, and blocks outbound Sample-RFQ dispatches behind a separation-of-duties PostgreSQL Human-in-the-Loop (HITL) approval gate.

Built for Tech League 2026 (Software Development), GDGoC IPB University.

## 1. Key Features

- **Adaptive agent branching (not a fixed pipeline):** Different BOM scenarios execute different tool sequences:
  - `BOM-GARMENT-01` (Nominated exclusion + split order): Excludes buyer-nominated trim (`NOM-ZIP-03`), resolves supplier spec aliases (`CM 30/1` to `Combed Cotton 30s 180 GSM`), and splits factory-controlled cotton fabric across two domestic mills.
  - `BOM-FOOTWEAR-02` (Prompt-injection defense): Detects and quarantines untrusted override instructions embedded in supplier WhatsApp notices (`detect_prompt_injection`) while the database trigger holds the HITL gate.
  - `BOM-BEVERAGE-03` (No domestic substitute fallback): Recognizes zero domestic mills for specialty EVOH barrier resin and branches away from split allocation into an import renegotiation and 3-scenario FX sensitivity brief.
- **Neuro-symbolic separation:** Gemini (`gemini-4-hydrogen`) handles unstructured message parsing, spec alias resolution, and natural-language constraint interpretation. Pure Python `decimal.Decimal` code (`backend/app/engine/costing.py`) handles all Rupiah/USD math, 3-scenario FX sensitivity bands, split-order solving, and smallest-constraint relaxation suggestions.
- **Separation of duties and persistent approver policy memory:** A PostgreSQL `BEFORE UPDATE` trigger (`trg_enforce_hitl_before_dispatch`) requires an `APPROVER` role signature before transitioning to `DISPATCHED` (`PPIC Operator` can audit, only `Procurement Approver` can authorize). Rejection constraints can be saved as standing approver policies applied automatically on future runs.
- **Digital Sample-RFQ and vendor reply loop:** Approved runs transition to `SAMPLE_REQUESTED` (requiring physical swatch/lab-dip verification before bulk PO), generate a printable costing sheet, fire a sandbox webhook, and support a simulated digital mill reply (`SAMPLE_CONFIRMED`).
- **Per-session demo isolation:** Browser session state and database `session_id` scoping keep concurrent judges from resetting each other's test runs.

## 2. Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS v4 | Warm Industrial Ledger console with role switcher and light/dark toggle |
| Backend API | Python 3.12+, FastAPI, Uvicorn, Pydantic v2 | Async REST and SSE endpoints |
| AI Orchestration | `google-genai` (>=3.5.0, `gemini-4-hydrogen`), LangGraph | Unstructured parsing, adaptive branching, constraint translation |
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
| `FX_FALLBACK_USD_IDR` | No | Fallback USD/IDR benchmark (`18417.00`) |
| `FX_BREACH_THRESHOLD_USD_IDR` | No | Alert trigger rate (`18350.00`) |
| `TELEGRAM_BOT_TOKEN` | No | Optional bot token for live RFQ webhook dispatch |
| `TELEGRAM_DEMO_CHAT_ID` | No | Optional chat ID for dispatched Sample-RFQs |
| `WEBHOOK_FALLBACK_URL` | No | Optional HTTP webhook receiver |
| `NEXT_PUBLIC_API_URL` | No | FastAPI URL (when unset, frontend runs the deterministic local engine mirror) |

## 5. Getting Started

### Run the Frontend Console

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. The console opens in zero-login synthetic demo mode.

### Run the Backend and Deterministic Engine Tests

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

1. Open the console as **PPIC Operator** and select `BOM-GARMENT-01`. Click **Run FX Shock Audit**. Watch the agent exclude buyer-nominated `NOM-ZIP-03`, resolve `CM 30/1` to `Combed Cotton 30s`, compute the 3-scenario FX sensitivity strip, propose a 2-mill split, and lock at `WAITING_APPROVAL`. Notice that approval buttons are disabled for the Operator role.
2. Switch to **Approver** in the header. Click **Reject with constraint**, fill `"Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari, utamakan Jawa Barat"`, keep **Save as standing approver policy rule** checked, and click **Reject & Re-Plan**.
3. Test **Test infeasible + relaxation (2d)** to see the solver identify the blocking lead-time constraint and offer a one-click smallest relaxation (`6 days`).
4. Click **Approve & Dispatch Sample-RFQ** to clear the HITL trigger, click **Simulate mill digital reply** to confirm sample tracking, and open **Inspect Sample-RFQ Sheet**.
5. Switch to `BOM-FOOTWEAR-02` to verify prompt-injection quarantine, and `BOM-BEVERAGE-03` to verify the zero-domestic-substitute renegotiation branch.

## 7. Demo Credentials

- **Access:** No login required. Two built-in roles (**PPIC Operator** and **Procurement Approver**) can be toggled in the header to demonstrate separation of duties.
- **Synthetic Data Notice:** All factories, suppliers, BOM costs, OTD/defect figures, and contacts are synthetic demonstration data (`Data sintetis untuk demonstrasi`) in compliance with Tech League 2026 Guidebook Section 07 Rule 9.

## 8. Repository Structure

```text
TukarPasok/
├── DESIGN.md              # Warm Industrial Ledger visual system and verified WCAG AA palette
├── README.md              # Project overview and setup instructions
├── docker-compose.yml     # Local PostgreSQL 16 with auto-loaded schema and seed
├── database/              # schema.sql (with separation-of-duties HITL trigger) and seed.sql
├── backend/               # FastAPI API, Gemini tool contracts, Decimal costing engine, pytest suite
├── frontend/              # Next.js 15 TypeScript operational console
└── docs/                  # Architecture spec, 28-day roadmap, ID proposal outline, compliance checklist
```

## 9. License and Acknowledgments

- **License:** MIT License (`LICENSE`).
- **AI Assistance Declaration:** Developed by the team with AI-assisted coding, design review, debugging, and documentation tools, declared in the official *Surat Pernyataan Orisinalitas* and *Pitch Deck* per Tech League 2026 guidelines.
- **Acknowledgments:** Built for Tech League 2026 by GDGoC IPB University using Google Gemini (`google-genai`), FastAPI, Next.js, and PostgreSQL.
