"""HITL-gated Digital Sample-RFQ webhook & Telegram Bot dispatcher."""

from __future__ import annotations

from typing import Any
import httpx

from app.config import settings


def _fmt_idr(val: Any) -> str:
    try:
        return f"Rp {int(round(float(val))):,}".replace(",", ".")
    except Exception:
        return "Rp 0"


async def _resolve_telegram_chat_id(client: httpx.AsyncClient, token: str) -> str:
    """Uses TELEGRAM_DEMO_CHAT_ID if set; otherwise auto-discovers latest chat via getUpdates."""
    if settings.telegram_demo_chat_id.strip():
        return settings.telegram_demo_chat_id.strip()

    resp = await client.get(f"https://api.telegram.org/bot{token}/getUpdates")
    if resp.status_code != 200:
        return ""
    data = resp.json()
    for update in reversed(data.get("result", [])):
        msg = update.get("message") or update.get("channel_post") or update.get("my_chat_member")
        chat_id = (msg or {}).get("chat", {}).get("id")
        if chat_id is not None:
            return str(chat_id)
    return ""


async def dispatch_sample_rfq_webhook(
    payload: dict[str, Any],
    *,
    pdf_bytes: bytes | None = None,
) -> dict[str, Any]:
    """Dispatches an approved Digital Sample-RFQ notification (plus A4 PDF) to Telegram.

    Falls back gracefully to SANDBOX_LOGGED if Telegram/Webhook URLs are unset or
    no chat has tapped Start on the bot yet, so smoke tests never crash.
    """
    token = settings.telegram_bot_token.strip()
    if token:
        async with httpx.AsyncClient(timeout=12.0) as client:
            chat_id = await _resolve_telegram_chat_id(client, token)
            if chat_id:
                mills = payload.get("mills", [])
                mill_lines = []
                for m in mills:
                    name = str(m.get("supplier_name", "")).replace(" (Synthetic)", "")
                    qty = int(round(float(m.get("allocated_qty", 0))))
                    uom = m.get("unit_of_measure", "unit")
                    price = _fmt_idr(m.get("unit_price_idr", 0))
                    lead = m.get("lead_days", "")
                    lead_txt = f", {lead}d" if lead else ""
                    mill_lines.append(f"- {name}: {qty:,} {uom} @ {price}{lead_txt}")

                margin_line = ""
                if payload.get("shocked_margin_pct") is not None and payload.get("proposed_margin_pct") is not None:
                    margin_line = (
                        f"Profit margin: {payload['shocked_margin_pct']}% -> "
                        f"{payload['proposed_margin_pct']}%\n"
                    )

                text = (
                    f"TukarPasok Sample Request ({payload.get('rfq_code')})\n"
                    f"Order: {payload.get('product_name') or payload.get('bom_code')}\n"
                    f"Approved by: {payload.get('approved_by')}\n"
                    f"{margin_line}"
                    f"\nSelected Indonesian mills:\n"
                    + ("\n".join(mill_lines) if mill_lines else "- Local mill split confirmed")
                    + "\n\nQuality check first: requesting formal quote + physical sample only. "
                    "No bulk PO is placed until QC approves the sample."
                )

                rfq_code = str(payload.get("rfq_code", "SRFQ-DRAFT"))
                sample_days = max(
                    (int(m.get("sample_lead_days", 2)) for m in mills),
                    default=2,
                )
                reply_markup = {
                    "inline_keyboard": [
                        [
                            {
                                "text": f"Confirm sample ({sample_days}d)",
                                "callback_data": f"confirm:{rfq_code}",
                            },
                            {
                                "text": "Unable to supply",
                                "callback_data": f"decline:{rfq_code}",
                            },
                        ]
                    ]
                }

                msg_resp = await client.post(
                    f"https://api.telegram.org/bot{token}/sendMessage",
                    json={
                        "chat_id": chat_id,
                        "text": text,
                        "reply_markup": reply_markup,
                    },
                )
                msg_resp.raise_for_status()

                pdf_sent = False
                if pdf_bytes:
                    doc_resp = await client.post(
                        f"https://api.telegram.org/bot{token}/sendDocument",
                        data={
                            "chat_id": chat_id,
                            "caption": f"{rfq_code} Costing & Sample Request (A4 PDF)",
                        },
                        files={"document": (f"{rfq_code}.pdf", pdf_bytes, "application/pdf")},
                    )
                    pdf_sent = doc_resp.status_code == 200

                return {
                    "webhook_target": f"TELEGRAM_BOT (chat {chat_id})",
                    "webhook_status": "SENT",
                    "pdf_attached": pdf_sent,
                }

    if settings.webhook_fallback_url:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(settings.webhook_fallback_url, json=payload)
            resp.raise_for_status()
        return {"webhook_target": settings.webhook_fallback_url, "webhook_status": "SENT"}

    return {"webhook_target": "LOCAL_SANDBOX_LOG", "webhook_status": "SANDBOX_LOGGED"}
