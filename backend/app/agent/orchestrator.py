"""TukarPasok Agent Orchestrator (google-genai >= 3.5.0 Interactions API).

Division of Labor (Neuro-Symbolic):
- Gemini (`gemini-4-hydrogen`) parses messy unstructured Bahasa Indonesia / English
  supplier price-hike notices and human natural-language rejection constraints,
  decides which tools to invoke, and produces concise executive rationales.
- Pure Python (`app.engine.costing`) executes 100% of Rupiah/USD math and split-order
  constraint solving.
- PostgreSQL (`trg_enforce_hitl_before_dispatch`) enforces the hard HITL state lock.
"""

from __future__ import annotations

from typing import Any

from app.agent.tools import AGENT_TOOL_DECLARATIONS
from app.config import settings


SYSTEM_INSTRUCTION = """You are TukarPasok, an autonomous B2B digital e-procurement agent for Indonesian factories.
Rules:
1. NEVER perform arithmetic in text. Always invoke `compute_bom_margin_shock` and `optimize_split_allocation`.
2. Parse unstructured supplier notices (Bahasa Indonesia or English) into structured FX rates, price hike %, and delay days.
3. When a Procurement Lead rejects a plan with natural-language constraints, extract exact excluded supplier codes,
   max spec delta %, max lead days, and preferred region, then re-invoke `query_local_substitutes` and `optimize_split_allocation`.
4. NEVER claim an RFQ or Purchase Order has been dispatched until the run passes human HITL approval.
   Always frame dispatches as Digital RFQ + Physical Sample/Lab-Dip Requests (never automated bulk POs).
"""


def build_gemini_client() -> Any:
    """Initializes the modern `google-genai` (>=3.5.0) client lazily."""
    from google import genai

    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured in environment.")
    return genai.Client(api_key=settings.gemini_api_key)


def get_orchestrator_metadata() -> dict[str, Any]:
    return {
        "sdk": "google-genai>=3.5.0 (Interactions API)",
        "model": settings.gemini_model,
        "tool_count": len(AGENT_TOOL_DECLARATIONS),
        "tools": [t["name"] for t in AGENT_TOOL_DECLARATIONS],
        "hitl_enforcement": "PostgreSQL BEFORE UPDATE trigger (trg_enforce_hitl_before_dispatch)",
    }
