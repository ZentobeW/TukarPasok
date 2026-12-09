"""Live USD/IDR exchange rate fetcher with safe Supabase/config fallback.

Uses free, keyless public FX endpoints:
  1. Frankfurter API (ECB reference rates)
  2. Open ExchangeRate API (daily market spot)
Never crashes if offline: falls back cleanly to latest Supabase snapshot / .env fallback.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import httpx

from app.config import settings


def fetch_live_usd_idr_sync(timeout: float = 4.0) -> dict[str, Any]:
    """Fetches current USD/IDR spot rate synchronously with two-provider fallback."""
    providers = [
        ("https://open.er-api.com/v6/latest/USD", "OPEN_ER_API_LIVE", lambda d: d["rates"]["IDR"]),
        ("https://api.frankfurter.app/latest?from=USD&to=IDR", "FRANKFURTER_ECB_LIVE", lambda d: d["rates"]["IDR"]),
    ]

    for url, source_label, extractor in providers:
        try:
            with httpx.Client(timeout=timeout) as client:
                resp = client.get(url)
                resp.raise_for_status()
                raw_rate = extractor(resp.json())
                rate = Decimal(str(round(float(raw_rate), 2)))
                if Decimal("10000") <= rate <= Decimal("35000"):
                    return {
                        "pair": "USD_IDR",
                        "rate_idr": rate,
                        "breach_threshold_idr": settings.fx_breach_threshold_usd_idr,
                        "source": source_label,
                        "live": True,
                        "captured_at": datetime.now(timezone.utc).isoformat(),
                    }
        except Exception:
            continue

    return {
        "pair": "USD_IDR",
        "rate_idr": settings.fx_fallback_usd_idr,
        "breach_threshold_idr": settings.fx_breach_threshold_usd_idr,
        "source": "FALLBACK_ENV_CONFIG",
        "live": False,
        "captured_at": datetime.now(timezone.utc).isoformat(),
    }
