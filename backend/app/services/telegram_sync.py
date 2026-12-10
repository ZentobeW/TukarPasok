"""Two-way Telegram inline-button synchronization (polling + webhook compatible).

Works seamlessly on localhost (via background getUpdates polling, zero ngrok needed)
and on cloud deployments (via POST /api/webhooks/telegram).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

import anyio
import httpx

from app.config import settings
from app.db.repository import (
    fetch_run_by_code,
    fetch_run_code_by_rfq_code,
    record_vendor_reply_in_db,
)

_last_update_offset: int | None = None
_poll_lock = asyncio.Lock()


async def _answer_callback(
    client: httpx.AsyncClient,
    token: str,
    callback_id: str,
    text: str,
) -> None:
    try:
        await client.post(
            f"https://api.telegram.org/bot{token}/answerCallbackQuery",
            json={"callback_query_id": callback_id, "text": text, "show_alert": False},
        )
    except Exception:
        pass


async def _clear_buttons_and_confirm(
    client: httpx.AsyncClient,
    token: str,
    chat_id: int | str | None,
    message_id: int | None,
    receipt_text: str,
) -> None:
    if chat_id is None:
        return
    if message_id is not None:
        try:
            await client.post(
                f"https://api.telegram.org/bot{token}/editMessageReplyMarkup",
                json={
                    "chat_id": chat_id,
                    "message_id": message_id,
                    "reply_markup": {"inline_keyboard": []},
                },
            )
        except Exception:
            pass
    try:
        await client.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={"chat_id": chat_id, "text": receipt_text},
        )
    except Exception:
        pass


async def handle_telegram_update(update: dict[str, Any]) -> dict[str, Any]:
    """Processes a single Telegram update (callback_query from inline buttons)."""
    cb = update.get("callback_query")
    if not cb:
        return {"handled": False, "reason": "not_a_callback_query"}

    token = settings.telegram_bot_token.strip()
    callback_id = str(cb.get("id", ""))
    raw_data = str(cb.get("data", ""))
    sender = cb.get("from") or {}
    username = sender.get("username")
    responder = (
        f"@{username}"
        if username
        else " ".join(
            part for part in (sender.get("first_name"), sender.get("last_name")) if part
        )
        or "Telegram Mill Desk"
    )
    msg = cb.get("message") or {}
    chat_id = (msg.get("chat") or {}).get("id")
    message_id = msg.get("message_id")

    if ":" not in raw_data:
        return {"handled": False, "reason": "unrecognized_callback_data"}

    action, rfq_code = raw_data.split(":", 1)
    if action not in ("confirm", "decline") or not rfq_code:
        return {"handled": False, "reason": "invalid_action"}

    run_code = await anyio.to_thread.run_sync(fetch_run_code_by_rfq_code, rfq_code)
    if not run_code:
        if token and callback_id:
            async with httpx.AsyncClient(timeout=8.0) as client:
                await _answer_callback(client, token, callback_id, f"Request {rfq_code} not found.")
        return {"handled": False, "reason": "rfq_not_found", "rfq_code": rfq_code}

    run = await anyio.to_thread.run_sync(fetch_run_by_code, run_code)
    if not run or not run.get("dispatch"):
        return {"handled": False, "reason": "run_not_found", "run_code": run_code}

    if run["dispatch"].get("vendor_reply_json"):
        if token and callback_id:
            async with httpx.AsyncClient(timeout=8.0) as client:
                await _answer_callback(client, token, callback_id, "Reply already recorded in TukarPasok.")
        return {"handled": True, "already_recorded": True, "run_code": run_code}

    mills = [a["supplier_name"].replace(" (Synthetic)", "") for a in run["allocations"]]
    sample_days = max((int(a.get("sample_lead_days", 2)) for a in run["allocations"]), default=2)
    stamp = datetime.now(timezone.utc).strftime("%H:%M UTC")

    if action == "confirm":
        lifecycle_stage = "SAMPLE_CONFIRMED"
        summary = (
            f"Confirmed live via Telegram ({responder} at {stamp}) for {', '.join(mills)}: "
            f"physical swatch sample scheduled (ETA {sample_days} business days). "
            "Bulk production remains locked until QC approves the sample."
        )
        toast = "Confirmed! TukarPasok workspace updated."
        receipt = f"Recorded in TukarPasok ({rfq_code}): Sample confirmed by {responder}. Workspace updated live."
    else:
        lifecycle_stage = "RENEGOTIATION_ESCALATED"
        summary = (
            f"Mill reported unable to supply via Telegram ({responder} at {stamp}) for {rfq_code}. "
            "Manager should request changes or select backup Indonesian mills."
        )
        toast = "Marked unable to supply. Workspace notified."
        receipt = f"Recorded in TukarPasok ({rfq_code}): Marked unable to supply by {responder}. Manager alerted."

    next_order = max((s["step_order"] for s in run["trace_steps"]), default=0) + 1
    await anyio.to_thread.run_sync(
        lambda: record_vendor_reply_in_db(
            run_id=int(run["id"]),
            reply_payload={
                "summary": summary,
                "action": action,
                "channel": "TELEGRAM_INLINE_BUTTON",
                "responder": responder,
                "eta_days": sample_days if action == "confirm" else None,
                "confirmed_at": datetime.now(timezone.utc).isoformat(),
            },
            trace_step={
                "step_order": next_order,
                "step_type": "VENDOR_REPLY",
                "tool_name": "telegram_callback_sync",
                "summary": summary,
                "payload_json": {
                    "rfq_code": rfq_code,
                    "channel": "TELEGRAM_INLINE_BUTTON",
                    "responder": responder,
                    "action": action,
                    "eta_days": sample_days if action == "confirm" else None,
                    "lifecycle_stage": lifecycle_stage,
                },
                "latency_ms": 15,
            },
            lifecycle_stage=lifecycle_stage,
        )
    )

    if token:
        async with httpx.AsyncClient(timeout=8.0) as client:
            if callback_id:
                await _answer_callback(client, token, callback_id, toast)
            await _clear_buttons_and_confirm(client, token, chat_id, message_id, receipt)

    return {
        "handled": True,
        "run_code": run_code,
        "rfq_code": rfq_code,
        "lifecycle_stage": lifecycle_stage,
        "responder": responder,
    }


async def poll_telegram_updates_once() -> list[dict[str, Any]]:
    """Polls Telegram getUpdates once and processes any pending inline-button taps."""
    global _last_update_offset
    token = settings.telegram_bot_token.strip()
    if not token:
        return []

    if _poll_lock.locked():
        return []

    async with _poll_lock:
        params: dict[str, Any] = {
            "timeout": 0,
            "allowed_updates": '["callback_query"]',
        }
        if _last_update_offset is not None:
            params["offset"] = _last_update_offset

        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                resp = await client.get(
                    f"https://api.telegram.org/bot{token}/getUpdates",
                    params=params,
                )
                if resp.status_code != 200:
                    return []
                data = resp.json()
        except Exception:
            return []

        if not data.get("ok"):
            return []

        results: list[dict[str, Any]] = []
        for update in data.get("result", []):
            uid = update.get("update_id")
            if isinstance(uid, int):
                _last_update_offset = uid + 1
            if update.get("callback_query"):
                res = await handle_telegram_update(update)
                results.append(res)
        return results


async def telegram_polling_loop(stop_event: asyncio.Event, interval_seconds: float = 2.5) -> None:
    """Lightweight background loop inside FastAPI lifespan for instant local two-way sync."""
    while not stop_event.is_set():
        try:
            await poll_telegram_updates_once()
        except Exception:
            pass
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)
        except asyncio.TimeoutError:
            continue
