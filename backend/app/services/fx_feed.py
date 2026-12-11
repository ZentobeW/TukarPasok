"""Live USD/IDR exchange rate fetcher with multi-provider mid-market fallback.

Uses free, keyless public FX endpoints in order of accuracy and freshness:
  1. Wise live mid-market rate (real-time spot)
  2. Open ExchangeRate API (daily mid-market spot)
  3. Frankfurter API (ECB reference rate)
Never crashes if offline: falls back cleanly to .env fallback config.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Callable

import httpx

from app.config import settings

_REQUEST_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; TukarPasok/1.0)",
    "Cache-Control": "no-cache",
    "Accept": "application/json",
}


def _extract_wise(data: dict[str, Any]) -> tuple[float, str | None]:
    price = float(data["value"])
    ts_ms = data.get("time")
    updated = (
        datetime.fromtimestamp(int(ts_ms) / 1000.0, tz=timezone.utc).isoformat()
        if isinstance(ts_ms, (int, float)) and ts_ms > 0
        else None
    )
    return price, updated


def _extract_open_er(data: dict[str, Any]) -> tuple[float, str | None]:
    price = float(data["rates"]["IDR"])
    ts = data.get("time_last_update_unix")
    updated = (
        datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat()
        if isinstance(ts, (int, float)) and ts > 0
        else None
    )
    return price, updated


def _extract_frankfurter(data: dict[str, Any]) -> tuple[float, str | None]:
    price = float(data["rates"]["IDR"])
    date_str = data.get("date")
    updated = f"{date_str}T00:00:00+00:00" if isinstance(date_str, str) and date_str else None
    return price, updated


def fetch_live_usd_idr_sync(timeout: float = 3.5) -> dict[str, Any]:
    """Fetches current USD/IDR mid-market spot rate synchronously with three-provider fallback."""
    providers: list[tuple[str, str, Callable[[dict[str, Any]], tuple[float, str | None]]]] = [
        (
            "https://wise.com/rates/live?source=USD&target=IDR",
            "WISE_MID_MARKET_LIVE",
            _extract_wise,
        ),
        ("https://open.er-api.com/v6/latest/USD", "OPEN_ER_API_LIVE", _extract_open_er),
        (
            "https://api.frankfurter.app/latest?from=USD&to=IDR",
            "FRANKFURTER_ECB_LIVE",
            _extract_frankfurter,
        ),
    ]

    for url, source_label, extractor in providers:
        try:
            with httpx.Client(timeout=timeout, headers=_REQUEST_HEADERS, follow_redirects=True) as client:
                resp = client.get(url)
                resp.raise_for_status()
                raw_rate, provider_updated_at = extractor(resp.json())
                rate = Decimal(str(round(float(raw_rate), 2)))
                if Decimal("10000") <= rate <= Decimal("35000"):
                    now_iso = datetime.now(timezone.utc).isoformat()
                    return {
                        "pair": "USD_IDR",
                        "rate_idr": rate,
                        "breach_threshold_idr": settings.fx_breach_threshold_usd_idr,
                        "source": source_label,
                        "live": True,
                        "captured_at": now_iso,
                        "provider_updated_at": provider_updated_at or now_iso,
                    }
        except Exception:
            continue

    now_iso = datetime.now(timezone.utc).isoformat()
    return {
        "pair": "USD_IDR",
        "rate_idr": settings.fx_fallback_usd_idr,
        "breach_threshold_idr": settings.fx_breach_threshold_usd_idr,
        "source": "FALLBACK_ENV_CONFIG",
        "live": False,
        "captured_at": now_iso,
        "provider_updated_at": None,
    }
