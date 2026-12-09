# TukarPasok

TukarPasok is a B2B digital e-procurement and FX-shock costing console for Indonesian mid-size factories. It parses unstructured supplier price-hike notices, recalculates Bill of Materials (BOM) unit costs deterministically, solves multi-vendor domestic substitution splits, and blocks outbound Sample-RFQ dispatches behind a PostgreSQL Human-in-the-Loop (HITL) approval gate.

Built for Tech League 2026 (Software Development), GDGoC IPB University.

## 1. Key Features

- **Unstructured shock ingestion:** Reads Bahasa Indonesia or English supplier WhatsApp and email price-hike notices alongside USD/IDR exchange-rate breaches, then maps impact to exposed imported BOM lines.
- **Neuro-symbolic costing and split allocation:** Uses Gemini (`gemini-4-hydrogen`) for signal parsing, task decomposition, and natural-language constraint translation while keeping all Rupiah/USD math and MOQ/capacity split solving inside pure Python `decimal.Decimal` code (`backend/app/engine/costing.py`).
- **Verified domestic mill catalog:** Queries Indonesian mills in PostgreSQL by material category, technical spec tolerance (GSM, Shore-C, IV), MOQ, maximum batch capacity, lead time, TKDN score, and defect rate.
- **Database-enforced HITL gate:** A PostgreSQL `BEFORE UPDATE` trigger (`trg_enforce_hitl_before_dispatch`) rejects any transition to `DISPATCHED` unless a human reviewer records an approval decision. Reviewers can approve as proposed, edit split quantities manually, or reject with free-text constraints to trigger live autonomous re-planning.
- **Digital Sample-RFQ and costing sheet:** Approved runs transition to `SAMPLE_REQUESTED` (requiring physical swatch/lab-dip verification before bulk PO), generate a downloadable costing sheet, and fire a Telegram or webhook notification with a local sandbox fallback.
- **Zero-login demo mode with instant reset:** Loads three synthetic Java factory BOMs (`BOM-GARMENT-01`, `BOM-FOOTWEAR-02`, `BOM-BEVERAGE-03`) with one-click shock triggers and a reset control for independent testing.

## 2. Tech Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS v4 | Warm Industrial Ledger operations console with light/dark theme toggle |
| Backend API | Python 3.12+, FastAPI, Uvicorn, Pydantic v2 | Async REST and SSE endpoints |
| AI Orchestration | `google-genai` (>=3.5.0, `gemini-4-hydrogen`), LangGraph | Unstructured parsing, multi-step tool calling, HITL constraint re-planning |
| Deterministic Engine | Python `decimal.Decimal` | Exact COGS margin shock math and multi-vendor split solver |
| Database | PostgreSQL 16 / Supabase | BOM/mill catalog and SQL-trigger HITL enforcement |
| Document and Dispatch | ReportLab, HTTPX | Sample-RFQ costing PDF and Telegram/webhook dispatch |

## 3. System Prerequisites

- Node.js 20+ and npm 10+
- Python 3.12+
- PostgreSQL 16+ (local Docker or Supabase)
- Google Gemini API key (optional for running the frontend interactive simulation or backend unit tests)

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

Open `http://localhost:3000`. The console works immediately in zero-login synthetic demo mode.

### Run the Backend and Deterministic Engine Tests

```bash
# Start local PostgreSQL with schema.sql and seed.sql
docker compose up -d db

# Install backend dependencies and run unit tests
cd backend
python -m venv .venv
# PowerShell: .\.venv\Scripts\Activate.ps1
# Bash:       source .venv/bin/activate
pip install -r requirements.txt
pytest -v
uvicorn app.main:app --reload --port 8000
```

## 6. Usage Example

1. Open the console and select `BOM-GARMENT-01` (5,000 pcs Export-Grade Combed 30s Polo Shirt).
2. Click **Run FX Shock Audit** using the preset Indonesian WhatsApp supplier notice (`+14%` imported yarn hike at `Rp18,417/USD`, 12-day vessel delay), or edit the notice text directly.
3. Review the live tool trace: the agent parses the notice, calculates the margin drop (`18.40%` down to `11.37%`, breaching the `15.00%` floor), queries domestic mills, detects single-mill capacity limits, proposes a two-mill split (`17.03%` recovered margin), and locks at `WAITING_APPROVAL`.
4. To test human-guided re-planning, click **Reject with Constraint**, enter `"Tolak PT Sinar Benang Nusantara, max selisih GSM 2%, kirim max 7 hari"`, and submit. The agent excludes `SUP-JBR-01`, filters out mills failing the 2% GSM or 7-day cap, and proposes a revised split (`PT Kahatex Prima Lokal` 900 kg + `PT Cikarang Knit Jaya` 350 kg, `16.05%` margin).
5. Click **Approve & Dispatch Sample-RFQ** to release the HITL gate, inspect the generated Sample-RFQ costing sheet, and verify the sandbox webhook receipt. Use **Reset Demo State** to restore the initial workspace.

## 7. Demo Credentials

- **Access:** No login required. The app opens directly into the `Demo Procurement Lead (PT Bandung Apparel Sejahtera, Synthetic Data)` session.
- **Synthetic Data Notice:** Every factory, supplier, BOM cost, and contact in this repository is fictional/synthetic in compliance with Tech League 2026 Guidebook Section 07 Rule 9.

## 8. Repository Structure

```text
tukarpasok/
├── DESIGN.md              # Warm Industrial Ledger visual system and verified WCAG AA palette
├── README.md              # Project overview and setup instructions
├── docker-compose.yml     # Local PostgreSQL 16 with auto-loaded schema and seed
├── database/              # schema.sql (with HITL DB trigger) and seed.sql (3 Java BOMs, 10 mills)
├── backend/               # FastAPI API, Gemini tool contracts, Decimal costing engine, pytest suite
├── frontend/              # Next.js 15 TypeScript operational console
└── docs/                  # Architecture spec, 28-day roadmap, ID proposal outline, compliance checklist
```

## 9. License and Acknowledgments

- **License:** MIT License.
- **AI Assistance Declaration:** Developed by the team with AI-assisted coding, design review, debugging, and documentation tools, declared in the official *Surat Pernyataan Orisinalitas* and *Pitch Deck* per Tech League 2026 guidelines.
- **Acknowledgments:** Built for Tech League 2026 by GDGoC IPB University using Google Gemini (`google-genai`), FastAPI, Next.js, and PostgreSQL.
