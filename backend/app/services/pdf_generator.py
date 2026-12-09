"""Costing Sheet & Physical Lab-Dip Sample-RFQ PDF builder (ReportLab).

To be wired in Phase 1 (Days 4-5) so approved HITL runs emit an instant
downloadable PDF containing:
  1. BOM Costing Diff Table (Baseline vs. Shocked Import vs. Approved Local Split)
  2. Vendor Split Allocation & TKDN Telemetry
  3. Mandatory Physical Swatch / Lab-Dip Verification Checklist
  4. Human HITL Sign-Off Timestamp & Reviewer Signature
"""

from pathlib import Path
from typing import Any


def render_sample_rfq_pdf(run_payload: dict[str, Any], output_dir: Path) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    rfq_code = run_payload.get("rfq_code", "RFQ-DRAFT")
    target = output_dir / f"{rfq_code}.pdf"
    # Phase 1 implementation: render structured ReportLab document here.
    raise NotImplementedError(f"Wire ReportLab PDF renderer to output {target}")
