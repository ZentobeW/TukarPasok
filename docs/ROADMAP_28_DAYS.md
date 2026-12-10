# TukarPasok — 28-Day Execution Roadmap & Demo Script

> **Today:** December 9, 2026 (**Last day of Early Bird Registration — Rp69.000/tim!**)
> **Code Freeze Deadline:** January 6, 2027 (23:59 WIB) — **28 days**
> **Preliminary Judging:** January 7–10, 2027 (Top 5 Finalists announced Jan 11)
> **Pitch Deck Deadline:** January 16, 2027 (23:59 WIB)
> **Live Final (Zoom):** January 17, 2027 (10 min pitch + live demo, 10 min Q&A)
> **Offline Awarding:** January 30, 2027 (at least 1 team rep MUST attend!)

---

## Phase 1: Foundation & Deterministic Core (Days 1–5 | Dec 9 – Dec 13)

- **Day 1 (Dec 9):**
  - Register team on `league.gdgocipb.com` before Early Bird closes tonight (Rp69.000/tim) + upload KTM/IG follow/twibbon.
  - Initialize public GitHub repo, provision Supabase PostgreSQL project, run `database/schema.sql` & `database/seed.sql`.
  - Verify all macro statistics & URLs intended for the Proposal (Guidebook p. 25 compliance).
- **Days 2–3 (Dec 10–11):**
  - Complete FastAPI CRUD endpoints (`/api/boms`, `/api/runs/{id}`, `/api/demo/reset`).
  - Expand `backend/app/engine/costing.py` + `pytest` suite (cover single-mill, 2-mill split, infeasible constraint, and manual qty edit).
- **Days 4–5 (Dec 12–13):**
  - Implement ReportLab **Costing Sheet & Lab-Dip Sample-RFQ PDF** generator (`services/pdf_generator.py`).
  - Implement Telegram Bot + fallback Webhook dispatcher (`services/webhook.py`) and verify the PostgreSQL HITL trigger rejects premature dispatches.

## Phase 2: Gemini 4 Hydrogen Agentic Orchestrator (Days 6–12 | Dec 14 – Dec 20)

- **Days 6–8 (Dec 14–16):**
  - Integrate `google-genai` (`models.generate_content` with a JSON schema, `gemini-4-hydrogen`) with all 5 deterministic tools.
  - Implement unstructured Bahasa Indonesia/English supplier notice parser + multi-step reasoning loop.
- **Days 9–10 (Dec 17–18):**
  - Implement **Natural-Language HITL Re-Planning** (`REJECT_WITH_CONSTRAINT` -> LLM translates human note into typed `excluded_supplier_ids`, `max_spec_delta_pct`, `max_lead_days`, `preferred_region` -> re-runs solver -> re-locks `WAITING_APPROVAL`).
- **Days 11–12 (Dec 19–20):**
  - Implement real-time **SSE streaming** (`/api/runs/{id}/stream`) emitting structured tool-trace events + latency metrics + error fallbacks (graceful retry/fallback if FX API or webhook times out).

## Phase 3: Anti-AI-Slop Frontend Console & Deployment (Days 13–19 | Dec 21 – Dec 27)

- **Days 13–15 (Dec 21–23):**
  - Build Next.js 15 3-column operational workspace (Left: FX Pulse & BOM Queue; Center: Cost & Spec Diff Card + HITL Gate Panel; Right: Live SSE Tool Trace).
  - Add 1-click presets + custom unstructured supplier WhatsApp text input + 1-click **Reset Demo State**.
- **Days 16–17 (Dec 24–25):**
  - Deploy Frontend to **Vercel**, Backend to **Railway / Cloud Run**, Database to **Supabase**.
  - Verify zero-login access, mobile/desktop responsiveness, PDF downloads, and live Telegram/Webhook firing.
- **Days 18–19 (Dec 26–27):**
  - Adversarial smoke testing: test edge cases (impossible constraints -> graceful `NO_FEASIBLE_SPLIT` HITL alert, rapid clicks, cold starts, custom judge inputs).

## Phase 4: Preliminary Deliverables & Code Freeze (Days 20–28 | Dec 28 – Jan 6)

- **Days 20–22 (Dec 28–30):**
  - Draft 10-page Bahasa Indonesia **Proposal Teknis** following `docs/PROPOSAL_OUTLINE_ID.md` (Times New Roman 14/12, 1.5 spacing, justified, 4-3-3-3 cm margins, IEEE bibliography <= 1p, Lampiran <= 5p with 3–6 live screenshots).
- **Days 23–24 (Dec 31 – Jan 1):**
  - Design **4:5 Poster Karya** (`1080 × 1350 px`, PNG/JPG <= 5 MB) with clear value headline, architecture visual, live UI screenshot, and **no-login QR Code** pointing to live Vercel URL.
  - Complete **Surat Pernyataan Orisinalitas** (including full AI tool declaration + digital signature & meterai).
- **Days 25–26 (Jan 2–3):**
  - Rehearse and record the **90s–3m continuous single-take uncut Video Demonstrasi** (target **2m25s**, >=1080p, uploaded to YouTube Unlisted).
  - Finalize public GitHub `README.md` (all 9 mandatory sections + live URL).
- **Days 27–28 (Jan 4–6):**
  - Full submission audit against `docs/COMPLIANCE_CHECKLIST.md`.
  - **Upload ALL 6 items to Dashboard Peserta by Jan 5 (24-hour safety buffer before Jan 6 23:59 WIB lock!).**

---

## Flagship 2m25s Single-Take Uncut Demo Video Script

> **Rule Reminder:** 90s–3m strictly, **one continuous take**, zero cuts/edits hiding errors, start directly on the deployed app (zero slide intro!).

| Time | On-Screen Action | Key Proof for Judges |
| --- | --- | --- |
| **0:00 – 0:15** | Show live Vercel URL (no login) with 3 seeded Java factory BOMs and USD/IDR FX Pulse banner (`Rp18,417`). | Instant legibility + zero-login readiness. |
| **0:15 – 0:40** | Click `BOM-GARMENT-01` (5,000 pcs Export-Grade Combed 30s Polo) -> click **"Simulate Supplier WA Price-Hike + FX Shock"** showing messy Bahasa Indonesia supplier message. | Unstructured real-world B2B input (not plain SQL form). |
| **0:40 – 1:10** | Watch the Right-Hand **Tool Trace**: `parse_supplier_signal` -> `fetch_fx_rate` -> `compute_bom_margin_shock` (`18.4% -> 9.1%`) -> `query_local_substitutes` -> `optimize_split_allocation` (splits 5,000 kg across 2 Java mills to beat MOQ/deadline conflict) -> **HARD DB HITL LOCK (`WAITING_APPROVAL`)**. | Proves Pillars 1, 2, 3, and 4 simultaneously! |
| **1:10 – 1:45** | Click **"Reject with Constraint"**, type: *"Tolak PT Sinar Benang, max selisih GSM 2%, kirim max 7 hari"* -> click **Re-Plan**. Watch agent re-parse constraint, re-query Postgres, compute new split plan, and re-lock at `WAITING_APPROVAL`. | **Killer proof of true Human-AI Collaboration & adaptive reasoning.** |
| **1:45 – 2:15** | Click **"Approve & Dispatch Sample-RFQ"** -> DB transitions `APPROVED_BY_HUMAN -> DISPATCHED` -> click generated **Costing Sheet & Lab-Dip Sample-RFQ PDF** (briefly show PDF) + show live **Telegram/Webhook notification receipt**. | Proves real external action execution & manufacturing realism. |
| **2:15 – 2:25** | Return to console, show `SAMPLE_REQUESTED` status & click **Reset Demo State** briefly (or show audit log) -> clean close. | Stability + total runtime safely inside 90s–3m! |
