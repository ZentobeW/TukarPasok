"""Deterministic tool declarations exposed to the Gemini 4 Hydrogen orchestrator.

Each declaration defines the exact JSON schema sent to Google's `google-genai`
Interactions API while the actual computation executes in pure Python / PostgreSQL.
"""

from typing import Any


AGENT_TOOL_DECLARATIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "name": "fetch_fx_rate",
        "description": (
            "Fetches the latest USD/IDR benchmark snapshot (BI JISDOR or cached DB snapshot) "
            "and reports whether the FX breach threshold has been crossed."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "pair": {"type": "string", "enum": ["USD_IDR"], "default": "USD_IDR"},
            },
            "required": ["pair"],
        },
    },
    {
        "type": "function",
        "name": "compute_bom_margin_shock",
        "description": (
            "Deterministically computes exact Decimal unit COGS and gross margin impact for a BOM "
            "under a given USD/IDR rate and supplier price-hike percentage."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "bom_code": {"type": "string"},
                "fx_rate_idr": {"type": "number"},
                "supplier_price_hike_pct": {"type": "number", "default": 0},
                "import_delay_days": {"type": "integer", "default": 0},
            },
            "required": ["bom_code", "fx_rate_idr"],
        },
    },
    {
        "type": "function",
        "name": "query_local_substitutes",
        "description": (
            "Queries PostgreSQL for verified Indonesian domestic mills matching a material category "
            "and optional human-imposed constraints (spec bounds, lead time, exclusions, region)."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "material_category": {"type": "string"},
                "max_lead_days": {"type": "integer"},
                "max_spec_delta_pct": {"type": "number"},
                "excluded_supplier_codes": {
                    "type": "array",
                    "items": {"type": "string"},
                },
                "preferred_region": {"type": "string"},
            },
            "required": ["material_category", "max_lead_days"],
        },
    },
    {
        "type": "function",
        "name": "optimize_split_allocation",
        "description": (
            "Runs the deterministic Python multi-vendor split-order solver to fulfill required batch "
            "quantity across one or more domestic mills while honoring MOQ, capacity, and deadline."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "bom_code": {"type": "string"},
                "material_category": {"type": "string"},
                "max_lead_days": {"type": "integer"},
                "max_spec_delta_pct": {"type": "number"},
                "excluded_supplier_codes": {
                    "type": "array",
                    "items": {"type": "string"},
                },
                "preferred_region": {"type": "string"},
            },
            "required": ["bom_code", "material_category", "max_lead_days"],
        },
    },
    {
        "type": "function",
        "name": "stage_sample_rfq_dispatch",
        "description": (
            "Generates the Costing Sheet & Lab-Dip Sample-RFQ PDF and fires the supplier webhook. "
            "Blocked at the PostgreSQL trigger level until status == APPROVED_BY_HUMAN."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "run_code": {"type": "string"},
            },
            "required": ["run_code"],
        },
    },
]
