"""Costing Sheet & Physical Lab-Dip Sample-RFQ PDF builder (ReportLab).

Renders a clean A4 portrait PDF summary containing:
  1. Order header & Manager approval audit stamp
  2. Costing comparison (Original vs. New Import Price vs. Local Mill Split)
  3. Selected Indonesian mills table (quantity, price, spec, lead time)
  4. Quality check reminder (physical sample required before bulk PO)
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle


TEAL = colors.HexColor("#0D7377")
GOLD = colors.HexColor("#7D610B")
INK = colors.HexColor("#2A2A2A")
MUTED = colors.HexColor("#525E5B")
RULE = colors.HexColor("#D9DED9")
WELL = colors.HexColor("#F5F6F2")


def _idr(amount: Any) -> str:
    try:
        val = int(round(float(amount)))
        return f"Rp {val:,}".replace(",", ".")
    except Exception:
        return "Rp 0"


def build_sample_rfq_pdf_bytes(run_payload: dict[str, Any]) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"TukarPasok Sample Request {run_payload.get('rfq_code', '')}",
    )

    styles = getSampleStyleSheet()
    kicker = ParagraphStyle("Kicker", parent=styles["Normal"], fontSize=9, textColor=TEAL, leading=12)
    h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=16, textColor=INK, spaceAfter=4)
    sub = ParagraphStyle("Sub", parent=styles["Normal"], fontSize=9.5, textColor=MUTED, leading=13)
    h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=11, textColor=INK, spaceBefore=10, spaceAfter=6)
    body = ParagraphStyle("Body", parent=styles["Normal"], fontSize=9, textColor=INK, leading=13)

    story: list[Any] = []
    rfq_code = run_payload.get("rfq_code", "RFQ-DRAFT")
    product_name = run_payload.get("product_name", "Production Order")
    bom_code = run_payload.get("bom_code", "")
    factory_name = str(run_payload.get("factory_name", "")).replace(" (Synthetic)", "")
    factory_region = run_payload.get("factory_region", "")
    approved_by = str(run_payload.get("approved_by", "Manager")).replace(" (Synthetic)", "")
    approved_at = run_payload.get("approved_at", "")

    story.append(Paragraph(f"<b>TukarPasok</b> · Sample Request {rfq_code}", kicker))
    story.append(Paragraph("Sample Request & Cost Summary", h1))
    story.append(Paragraph(f"{product_name} ({bom_code}) · {factory_name}, {factory_region}", sub))
    story.append(Spacer(1, 6 * mm))

    meta_table = Table(
        [
            ["Factory (demo data)", "Approved by", "Approval status"],
            [factory_name, approved_by, f"{run_payload.get('lifecycle_stage', 'SAMPLE_REQUESTED')} ({approved_at})"],
        ],
        colWidths=[58 * mm, 52 * mm, 68 * mm],
    )
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), WELL),
                ("TEXTCOLOR", (0, 0), (-1, 0), MUTED),
                ("FONTSIZE", (0, 0), (-1, 0), 8),
                ("FONTSIZE", (0, 1), (-1, 1), 9),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("TEXTCOLOR", (1, 1), (1, 1), TEAL),
                ("BOX", (0, 0), (-1, -1), 0.75, RULE),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, RULE),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 5 * mm))

    story.append(Paragraph("Cost comparison per item", h2))
    cost_table = Table(
        [
            ["Original budget cost", "New import price", "Local mill split plan"],
            [
                f"{_idr(run_payload.get('baseline_cogs_per_unit_idr'))}\n({run_payload.get('baseline_margin_pct', 0)}% margin)",
                f"{_idr(run_payload.get('shocked_cogs_per_unit_idr'))}\n({run_payload.get('shocked_margin_pct', 0)}% margin)",
                f"{_idr(run_payload.get('proposed_cogs_per_unit_idr'))}\n({run_payload.get('proposed_margin_pct', 0)}% margin)",
            ],
        ],
        colWidths=[59 * mm, 59 * mm, 60 * mm],
    )
    cost_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), WELL),
                ("TEXTCOLOR", (0, 0), (-1, 0), MUTED),
                ("FONTSIZE", (0, 0), (-1, 0), 8),
                ("FONTSIZE", (0, 1), (-1, 1), 10),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("TEXTCOLOR", (1, 1), (1, 1), GOLD),
                ("TEXTCOLOR", (2, 1), (2, 1), TEAL),
                ("BOX", (0, 0), (-1, -1), 0.75, RULE),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, RULE),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(cost_table)
    story.append(Spacer(1, 5 * mm))

    story.append(Paragraph("Selected Indonesian mills", h2))
    mill_rows = [["Mill", "Region", "Quantity", "Unit Price", "Subtotal", "Lead"]]
    for line in run_payload.get("allocations", []):
        mill_rows.append(
            [
                str(line.get("supplier_name", "")).replace(" (Synthetic)", ""),
                str(line.get("region", "")),
                f"{int(round(float(line.get('allocated_qty', 0)))):,} {line.get('unit_of_measure', '')}",
                _idr(line.get("unit_price_idr", 0)),
                _idr(line.get("subtotal_idr", 0)),
                f"{line.get('lead_days', 0)}d",
            ]
        )
    mill_table = Table(mill_rows, colWidths=[46 * mm, 32 * mm, 26 * mm, 28 * mm, 32 * mm, 14 * mm])
    mill_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), TEAL),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, WELL]),
                ("BOX", (0, 0), (-1, -1), 0.75, RULE),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, RULE),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(mill_table)
    story.append(Spacer(1, 6 * mm))

    story.append(
        Paragraph(
            "<b>Quality check first:</b> This document requests a formal quote and physical swatch / "
            "lab-dip sample only. No bulk purchase order is released until your quality team approves "
            "the returned physical sample.",
            body,
        )
    )
    story.append(Spacer(1, 3 * mm))
    story.append(
        Paragraph(
            "<b>Data sintetis untuk demonstrasi.</b> The factory, mills, prices and quality figures "
            "in this document are fictional and were created for the Tech League 2026 demo.",
            body,
        )
    )

    doc.build(story)
    return buf.getvalue()


def render_sample_rfq_pdf(run_payload: dict[str, Any], output_dir: Path) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    rfq_code = run_payload.get("rfq_code", "RFQ-DRAFT")
    target = output_dir / f"{rfq_code}.pdf"
    target.write_bytes(build_sample_rfq_pdf_bytes(run_payload))
    return target
