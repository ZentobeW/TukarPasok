# TukarPasok v2 — Upgraded Architecture & Engineering Blueprint

> **Target Competition:** Tech League 2026 — Software Development (GDGoC IPB University)
> **Theme:** *"Agentic Era: Human-AI Collaboration in the Digital Economy"*

---

## 1. How TukarPasok v2 Eliminates Every Blind Spot

| # | Blind Spot / Judge Critique | TukarPasok v2 Architectural Fix | Rubric Impact |
| --- | --- | --- | --- |
| **1** | **"Traditional offline factory ERP, not Digital Economy"** | Repositioned & built visibly as **B2B Digital E-Procurement & Automated Supplier-Network Commerce**: live FX feed, a domestic mill catalog (TKDN certificate flag, MOQ, capacity, lead time, defect history; synthetic data in this demo), a digital Costing Sheet PDF, and **Telegram/Webhook Sample-RFQ dispatch with a simulated mill reply**. | Prelim 20% (Problem & Digital Economy Fit) |
| **2** | **"Why use an AI Agent instead of plain SQL or OR-Tools?"** | **Neuro-Symbolic Architecture**: Gemini (`gemini-4-hydrogen`) turns *unstructured Bahasa Indonesia supplier notices* and *the manager's free-text rejection note* into structured fields. Pure Python (`Decimal`) owns *all financial math, split-order solving, conflict notes and relaxation suggestions*. | Prelim 25% + Final 55% (Agentic + Q&A) |
| **3** | **"Factories cannot auto-swap fabric/foam without physical swatch/lab-dip samples!"** | HITL approval never issues a binding bulk PO; it dispatches a **Dual-Track Digital RFQ + Physical Sample / Lab-Dip Request** (`SAMPLE_REQUESTED -> SAMPLE_APPROVED -> BULK_PO_READY`) with a Spec Diff & Lab-Dip Checklist PDF. | Final 25% (Q&A Realism) |
| **4** | **"Too much industrial jargon (PPIC, GSM, MOQ, TKDN) in 3-minute smoke tests"** | **"3-Second Legibility" Console**: zero-login demo session, 1-click shock triggers, plain visual delta pills (`Margin: 18.4% -> 9.1% (-9.3 pts)`, `Lead Time: 6d (On Track)`, `Spec Delta: -1.1% GSM`), expandable technical drawers, and 1-click **Reset Demo State**. | Prelim 10% + Final 10% (UI/UX) |
| **5** | **"Fake frontend-only HITL button"** | **PostgreSQL-level HITL enforcement**: a `BEFORE UPDATE` trigger on `procurement_runs` raises a SQL exception if a run is approved from any state other than `WAITING_APPROVAL`, if the approver is the person who submitted the run, or if `status = 'DISPATCHED'` is set without `approved_by`, `approved_by_role = 'APPROVER'`, `approved_at`, and `hitl_decision IN ('APPROVED', 'APPROVED_WITH_EDIT')`. The webhook is sent only after this transaction commits. | Prelim 25% + Final 30% (HITL Security) |

---

## 2. System Architecture (Neuro-Symbolic Agentic Flow)

```text
+-------------------------------------------------------------------------+
|                  FRONTEND: Next.js 15 + React 19 (Vercel)               |
|  [Left: FX Pulse & BOM Queue]  [Center: Diff & HITL]  [Right: Trace]   |
+------------------------------+------------------------------------------+
                               | REST (JSON)
                               v
+-------------------------------------------------------------------------+
|                BACKEND: FastAPI + Python 3.12+ (Railway)                |
|                                                                         |
|  +-------------------------------------------------------------------+  |
|  |   LLM EXTRACTION (google-genai models.generate_content + schema)  |  |
|  |  Model: gemini-4-hydrogen, fallback gemini-3.5-flash on 429/503   |  |
|  |  Role: supplier notice -> structured fields + injection flag;     |  |
|  |        manager rejection note -> solver limits                    |  |
|  +---+----------------------+------------------------+---------------+  |
|      | Fixed order (routes) |                        |                  |
|      v                      v                        v                  |
|  +------------------+  +------------------------+  +-----------------+  |
|  | DETERMINISTIC    |  | SUPPLIER NETWORK TOOL  |  | ACTION DISPATCH |  |
|  | COSTING ENGINE   |  | (PostgreSQL Indexed    |  | (HITL-Gated)    |  |
|  | - Decimal COGS   |  |  Mill Catalog Query)   |  | - ReportLab PDF |  |
|  | - Split-Order    |  | - Spec/TKDN/MOQ/Lead   |  | - Telegram Bot  |  |
|  |   Constraint     |  | - Region & Exclusion   |  | - B2B Webhook   |  |
|  |   Solver         |  |   Filters              |  |                 |  |
|  +--------+---------+  +-----------+------------+  +--------+--------+  |
+-----------|------------------------|------------------------|-----------+
            v                        v                        v
+-------------------------------------------------------------------------+
|               DATABASE: PostgreSQL 16 / Supabase                        |
|  Tables: boms, bom_items, domestic_suppliers, fx_snapshots,             |
|          procurement_runs, allocation_plans, agent_trace_steps,         |
|          rfq_dispatches                                                 |
|  Security: BEFORE UPDATE Trigger enforces hard HITL state-machine lock! |
+-------------------------------------------------------------------------+
```

---

## 3. Tech League 4-Pillar Mapping

1. **Beyond Text Generation:** Executes PostgreSQL state transitions, deterministic landed-cost & split-order computations, Costing Sheet + Lab-Dip PDF generation, and external Telegram/Webhook dispatches.
2. **Tool Calling / Action Execution:** Five typed backend operations (`fetch_fx_rate`, `compute_bom_margin_shock`, `query_local_substitutes`, `optimize_split_allocation`, `stage_sample_rfq_dispatch`) run against PostgreSQL, the costing engine, ReportLab and the webhook, with each step logged in `agent_trace_steps`. The backend calls them in a fixed order; their JSON declarations in `backend/app/agent/tools.py` are not yet passed to the model.
3. **Reasoning & Task Decomposition:** A shock event (FX breach plus a messy supplier message) is processed as five sub-tasks. The deterministic solver detects when the cheapest mill fails MOQ or the deadline and splits the order across two mills, and the plan is recomputed when the manager rejects it with new limits.
4. **Human-in-the-Loop (HITL):** Hard PostgreSQL state lock at `WAITING_APPROVAL` before any external Sample-RFQ dispatch. Human Procurement Lead chooses:
   - `APPROVE`: Releases Costing PDF + Sample-RFQ Webhook
   - `APPROVE_WITH_EDIT`: Overrides split quantities, recalculates exact margin, then releases
   - `REJECT_WITH_CONSTRAINT`: Feeds natural-language operational constraints back to the agent -> transitions to `REPLANNING` -> generates a new plan -> re-locks at `WAITING_APPROVAL`!

---

## 4. Exact Tool Specifications (Function Calling Contracts)

| Tool Name | Executed By | Inputs | Deterministic Output |
| --- | --- | --- | --- |
| `fetch_fx_rate` | Backend HTTP + DB cache | `pair: "USD_IDR"` | `{ rate_idr, source, captured_at, breach_threshold, is_breached }` |
| `compute_bom_margin_shock` | Pure Python `Decimal` | `bom_id, fx_rate_idr, supplier_price_hike_pct, delay_days` | `{ baseline_cogs_idr, shocked_cogs_idr, baseline_margin_pct, shocked_margin_pct, margin_drop_pts, exposed_items[] }` |
| `query_local_substitutes` | PostgreSQL SQL | `material_category, target_spec_value, max_spec_delta_pct, max_lead_days, excluded_supplier_ids[], preferred_region` | `{ candidates[]: id, name, region, unit_price_idr, moq_qty, max_capacity_qty, lead_days, spec_value, spec_delta_pct, tkdn_pct, defect_rate_pct }` |
| `optimize_split_allocation` | Pure Python Solver | `required_qty, max_lead_days, candidates[]` | `{ feasible, strategy: "SINGLE_MILL" | "SPLIT_ORDER", allocations[], blended_unit_price_idr, max_delivery_days, estimated_recovered_margin_pct, conflict_notes[] }` |
| `stage_sample_rfq_dispatch` | ReportLab + HTTPX *(Blocked until DB `APPROVED_BY_HUMAN`)* | `run_id` | `{ pdf_url, rfq_code, webhook_status, dispatched_vendors[], lifecycle_stage: "SAMPLE_REQUESTED" }` |

---

## 5. REST API Contract (FastAPI)

| Method & Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Liveness check (DB connectivity, schema, Gemini configured, model) |
| `GET /api/fx/live` | Live USD/IDR from two free FX APIs, with fallback and breach flag |
| `GET /api/boms` | Seeded synthetic BOMs, latest FX snapshot, mills and the session's standing policies |
| `POST /api/shocks/run` | Starts a run from a supplier notice (preset or free text) as a demo persona |
| `POST /api/runs/{run_code}/hitl` | Manager decision: `APPROVE`, `APPROVE_WITH_EDIT`, or `REJECT_WITH_CONSTRAINT` (free-text note or one-click relaxation) |
| `POST /api/runs/{run_code}/vendor-reply` | Simulates the mill confirming the sample request |
| `GET /api/runs/{run_code}/pdf` | Costing Sheet and Lab-Dip Sample-RFQ PDF |
| `POST /api/demo/reset` | Deletes this session's runs and policies |

---

## 6. Database State Machine (PostgreSQL-Enforced HITL)

```text
CREATED -> ANALYZING -> WAITING_APPROVAL (HARD DB LOCK)
                            |
        +-------------------+-------------------+
        |                   |                   |
   [REJECT_WITH_        [APPROVE /          [CANCELLED]
    CONSTRAINT]      APPROVE_WITH_EDIT]
        |                   |
        v                   v
   REPLANNING       APPROVED_BY_HUMAN
        |                   |
        +---> WAITING_      v
              APPROVAL  DISPATCHED (SAMPLE_REQUESTED)
```

- **Hard Security Guarantee:** Implemented in `database/schema.sql` via `trg_enforce_hitl_before_dispatch()`. Even if an API bug or rogue LLM tool call attempts `UPDATE procurement_runs SET status = 'DISPATCHED'` directly, PostgreSQL aborts the transaction with `HITL_VIOLATION`.

---

## 7. Anti-AI-Slop UI/UX Console Layout

- **Aesthetic Direction:** High-clarity industrial B2B operations desk (light neutral canvas `#F8FAFC`, crisp slate borders `#E2E8F0`, tabular monospace numerals for Rupiah/USD/GSM/margins, semantic status pills only: Emerald = Safe/Approved, Amber = HITL Lock/Spec Warning, Crimson = Margin Breach).
- **Zero Chatbot Box on Landing:** Opens straight into the 3-column console:
  1. **Left Rail (26%):** Live USD/IDR FX Pulse Header + Active BOM Queue (3 cards with margin health bar) + Unstructured Supplier Notice Trigger Box (3 one-click presets + custom text box).
  2. **Center Stage (44%):** **Cost & Spec Diff Decision Card** — Side-by-side *Shocked Import* vs *Proposed Local Split-Order*, Margin Recovery Banner, Spec Tolerance Badges, Lab-Dip Sample Checklist, and the **HITL Gate Action Panel** (`Approve & Dispatch Sample-RFQ`, `Edit Split Qty`, `Reject with Constraint`).
  3. **Right Rail (30%):** **Live Agent Tool Trace** — Vertical execution timeline shown after each run with Step Badge, Tool Name, Latency (ms), expandable JSON Input/Output, and live DB State badge.
- **Top Bar Utility:** Synthetic Data Badge (`Demo Workspace: PT Bandung Apparel Sejahtera — Synthetic Data`) + `Reset Demo State` button.

---

## 8. Final Q&A Defense Playbook (25% Final Rubric)

1. **"Why not just use SQL or OR-Tools without an LLM?"**
   - *Answer:* Pure SQL/OR-Tools cannot read a messy Indonesian WhatsApp message from a yarn vendor (*"benang combed 30s naik 14%, kapal telat 12 hari"*) or translate a procurement manager's free-form rejection (*"Tolak PT Sinar, batch kemarin warnanya belang, utamakan Jabar max 7 hari"*) into structured solver parameters. Our design uses **Gemini 4 Hydrogen** to turn those messages into structured fields, while delegating **100% of money math and split-order solving to deterministic Python `Decimal` tools**.
2. **"How do you prevent the LLM from hallucinating prices or sending unauthorized RFQs?"**
   - *Answer:* Two structural guardrails: (1) The LLM never computes money; only `backend/app/engine/costing.py` computes COGS/margin with exact `Decimal` arithmetic, and the LLM has no tool that changes run state; (2) A **PostgreSQL `BEFORE UPDATE` trigger** rejects approval outside `WAITING_APPROVAL`, self-approval, and any `DISPATCHED` transition without a recorded approver signature, and the webhook is only sent after that commit.
3. **"Factories don't switch fabrics overnight without physical sample tests—isn't auto-switching unrealistic?"**
   - *Answer:* Exactly why our HITL release dispatches a **Digital RFQ + Physical Lab-Dip / Swatch Sample Request** (transitioning to `SAMPLE_REQUESTED`), never an automated bulk PO.
4. **"How does this fit *Ekonomi Digital*?"**
   - *Answer:* Indonesia's digital economy is not only B2C e-commerce—B2B digital supply-network infrastructure (real-time FX pricing, digital supplier catalogs with TKDN certificates and defect history, and automated webhook RFQ clearing) is how domestic factories stay competitive digitally.
