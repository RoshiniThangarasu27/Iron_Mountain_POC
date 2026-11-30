from __future__ import annotations

import io
import re
import uuid
from datetime import datetime, timezone
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy.orm import Session

from app.matching.constants import AUTO_MATCH_THRESHOLD, MATCH_WEIGHTS, REVIEW_THRESHOLD
from app.models.document import DocType, Document
from app.services import matching
from app.services.eob_review import apply_review, current_review
from app.services.task_results import load_metas, successful_result

STATUS_LABEL = {
    "auto_matched": "Auto-confirmed",
    "confirmed": "Confirmed",
    "no_match": "Marked no match",
    "needs_review": "Needs review",
    "unmatched": "Unmatched",
}
FIELD_LABELS = {
    "patient_name": "Patient",
    "date_of_service": "Date of service",
    "service_code": "Service code",
    "billed_amount": "Billed amount",
    "provider_name": "Provider",
}
HEADER_FILL = PatternFill("solid", fgColor="E2E8F0")
SECTION_FILL = PatternFill("solid", fgColor="CBD5E1")
CURRENCY = '"$"#,##0.00'
SCORE = "0.0"
FORMULA_PREFIXES = ("=", "+", "-", "@")


class ClaimNotFound(Exception):
    pass


def _naive(value: datetime | None) -> datetime | None:
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value else None


def _number(value: Any) -> float | None:
    try:
        return None if value in (None, "") else float(value)
    except (TypeError, ValueError):
        return None


def _dates(start: Any, end: Any) -> str | None:
    if not start and not end:
        return None
    return start or end if not end or start == end else f"{start} – {end}"


def _set(cell, value: Any, fmt: str | None = None) -> None:
    cell.value = value
    if isinstance(value, str) and value.startswith(FORMULA_PREFIXES):
        cell.data_type = "s"
    if isinstance(value, datetime):
        cell.number_format = "yyyy-mm-dd hh:mm"
    elif fmt and isinstance(value, (int, float)):
        cell.number_format = fmt


def _result(earned: float | None, possible: int) -> str:
    if not earned:
        return "No match"
    return "Match" if earned >= possible else "Partial"


MATCHED_ON_LABELS = {**FIELD_LABELS, "claim_id": "Claim ID", "member_id": "Member ID"}


def _matched_on(candidate: dict[str, Any]) -> str:
    return ", ".join(MATCHED_ON_LABELS.get(f, f) for f in candidate.get("matched_on") or [])


def _band(score: Any) -> str | None:
    if not isinstance(score, (int, float)):
        return None
    if score >= AUTO_MATCH_THRESHOLD:
        return f"Auto-confirm range (≥{AUTO_MATCH_THRESHOLD})"
    if score >= REVIEW_THRESHOLD:
        return f"Review range ({REVIEW_THRESHOLD}–{AUTO_MATCH_THRESHOLD})"
    return f"Below review (<{REVIEW_THRESHOLD})"


def _iso(value: Any) -> datetime | None:
    try:
        return _naive(datetime.fromisoformat(str(value))) if value else None
    except ValueError:
        return None


def _breakdown(candidate: dict[str, Any]) -> str:
    b = candidate.get("score_breakdown") or {}
    return ", ".join(f"{FIELD_LABELS[k]} {b.get(k, 0):g}/{v}" for k, v in MATCH_WEIGHTS.items())


def _comparison(eob: dict[str, Any], candidate: dict[str, Any]) -> list[list[Any]]:
    edi = candidate.get("claim") or {}
    b = candidate.get("score_breakdown") or {}
    lines = edi.get("service_lines") or []
    code = str(eob.get("service_code") or "").upper().removeprefix("HC:")
    line = next((ln for ln in lines if str(ln.get("procedure_code", "")).upper().removeprefix("HC:") == code), None)
    agrees = set(candidate.get("identifier_matches") or [])
    differs = {c.get("label") for c in candidate.get("identifier_conflicts") or []}

    def ident(label: str, eob_value: Any, edi_value: Any) -> list[Any]:
        result = (
            "Agrees · not scored" if label in agrees else "Differs · not scored" if label in differs else "Not scored"
        )
        return [label, eob_value, edi_value, result, "not scored", None, None, ""]

    def scored(
        label: str, key: str, eob_value: Any, edi_value: Any, note: str = "", fmt_value: bool = False
    ) -> list[Any]:
        earned, possible = b.get(key), MATCH_WEIGHTS[key]
        return [
            label,
            eob_value,
            edi_value,
            _result(earned, possible),
            f"{earned or 0:g}/{possible}",
            earned,
            possible,
            note,
        ]

    code_note = (
        "Code matches, but code and billed amount score together and the amounts differ"
        if line and not b.get("service_code")
        else ""
    )
    return [
        ident("Claim ID", eob.get("claim_id"), edi.get("claim_id")),
        ident("Member ID", eob.get("patient_id"), edi.get("member_id")),
        scored("Patient", "patient_name", eob.get("patient_name"), edi.get("patient_name")),
        scored(
            "Date of service",
            "date_of_service",
            _dates(eob.get("date_of_service_from"), eob.get("date_of_service_to")),
            _dates(edi.get("date_of_service_from"), edi.get("date_of_service_to")),
        ),
        scored(
            "Service code",
            "service_code",
            eob.get("service_code"),
            (line or {}).get("procedure_code") or ", ".join(str(ln.get("procedure_code")) for ln in lines),
            code_note,
        ),
        scored(
            "Billed amount",
            "billed_amount",
            _number(eob.get("billed_amount")),
            _number((line or {}).get("line_charge_amount") or edi.get("claim_amount")),
        ),
        scored("Provider", "provider_name", eob.get("provider_name"), edi.get("provider_name")),
    ]


GREEN_FILL = PatternFill("solid", fgColor="CCFBF1")
AMBER_FILL = PatternFill("solid", fgColor="FEF3C7")
SLATE_FILL = PatternFill("solid", fgColor="F1F5F9")
DARK_FILL = PatternFill("solid", fgColor="0F172A")
RESULT_COLOR = {"Match": "047857", "Partial": "B45309", "No match": "94A3B8"}
SHEET_FORBIDDEN = re.compile(r"[\\[\]:*?/]")


def _sheet_title(index: int, patient: Any, used: set[str]) -> str:
    base = SHEET_FORBIDDEN.sub(" ", f"Claim {index + 1} - {patient}" if patient else f"Claim {index + 1}")[:31].strip()
    title, n = base, 2
    while title.lower() in used:
        suffix = f" ({n})"
        title, n = base[: 31 - len(suffix)] + suffix, n + 1
    used.add(title.lower())
    return title


def _money(value: Any) -> str:
    number = _number(value)
    return "—" if number is None else f"${number:,.2f}"


def _write_claim_sheet(
    ws,
    doc: Document,
    claim: dict[str, Any],
    eob: dict[str, Any],
    payment: dict[str, Any],
    review,
    result: dict[str, Any],
) -> None:
    index = claim["index"]
    status = matching.effective_status(claim, review).value
    candidates = claim.get("candidates") or []
    shown = claim.get("best_match")
    if review is not None and review.edi_document_id is not None:
        shown = next((c for c in candidates if str(c.get("document_id")) == str(review.edi_document_id)), shown)
    shown = shown or {}
    edi = shown.get("claim") or {}

    for col, width in zip("ABCDEF", (22, 30, 30, 22, 14, 60)):
        ws.column_dimensions[col].width = width

    def put(
        row: int,
        col: int,
        value: Any,
        *,
        bold: bool = False,
        size: int | None = None,
        color: str | None = None,
        fill=None,
        fmt: str | None = None,
    ):
        cell = ws.cell(row=row, column=col)
        _set(cell, value, fmt)
        cell.font = Font(bold=bold, size=size or 11, color=color)
        if fill is not None:
            cell.fill = fill
        cell.alignment = Alignment(vertical="top", wrap_text=True)
        return cell

    put(1, 1, f"EOB CLAIM #{index + 1}", color="64748B")
    put(
        1,
        4,
        STATUS_LABEL.get(status, status),
        bold=True,
        color="0F766E",
        fill=GREEN_FILL if status in ("confirmed", "auto_matched") else AMBER_FILL,
    )
    put(2, 1, eob.get("patient_name") or "Unknown patient", bold=True, size=14)
    summary = " · ".join(
        str(part)
        for part in (
            eob.get("claim_id") or "No claim ID",
            _dates(eob.get("date_of_service_from"), eob.get("date_of_service_to")) or "—",
            eob.get("service_code") or "—",
            f"billed {_money(eob.get('billed_amount'))}",
            f"paid {_money(eob.get('paid_amount'))}",
        )
    )
    put(3, 1, summary, color="64748B")
    ws.merge_cells("A3:F3")

    if review is not None:
        banner = (
            f"Confirmed as {review.edi_claim_id}"
            if review.decision == "accepted"
            else "Marked as no matching 837 claim"
        )
        if review.decision == "accepted" and review.edi_document_id is None:
            banner += " (837 document was deleted)"
    elif status == "auto_matched":
        banner = f"Auto-confirmed as {shown.get('claim_id')} · score {shown.get('score', 0):.1f}. No review needed."
    else:
        banner = "Not reviewed yet"
    put(5, 1, banner, bold=True, fill=GREEN_FILL if status in ("confirmed", "auto_matched") else AMBER_FILL)
    ws.merge_cells("A5:F5")
    row = 6
    if review is not None and review.note:
        put(row, 1, f"“{review.note}”", color="0F766E")
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
        row += 1
    reasons = (claim.get("hitl") or {}).get("reasons") or []
    if review is None and reasons:
        put(row, 1, "Review reasons: " + "; ".join(reasons), color="92400E", fill=AMBER_FILL)
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
        row += 1

    row += 1
    for col, cand in enumerate(candidates[:5], start=1):
        label = f"{'Best · ' if col == 1 else ''}{cand.get('claim_id')} · {cand.get('score', 0):.1f}"
        is_shown = cand is shown or str(cand.get("document_id")) == str(shown.get("document_id"))
        put(
            row,
            col,
            label,
            bold=True,
            color="FFFFFF" if is_shown else "334155",
            fill=DARK_FILL if is_shown else SLATE_FILL,
        )
    row += 1
    if len(candidates) <= 1:
        put(row, 1, "No other 837 claim scored close enough to list as an alternative.", color="64748B")
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
        row += 1
    put(row, 1, "From", color="64748B")
    put(row, 2, shown.get("filename") or "—")
    row += 2

    put(row, 1, "Match score", color="64748B")
    put(row, 4, f"{shown.get('score', 0):.1f} / 100", bold=True)
    row += 1
    put(row, 1, f"Thresholds: review {REVIEW_THRESHOLD} · auto {AUTO_MATCH_THRESHOLD}", color="94A3B8")
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
    row += 2

    for col, header in enumerate(["FIELD", "EOB", "837 CLAIM", "RESULT", "POINTS", "NOTE"], start=1):
        put(row, col, header, bold=True, color="475569", fill=HEADER_FILL)
    row += 1
    for entry in _comparison(eob, shown) if shown else []:
        label, eob_value, edi_value, outcome, points, _earned, _possible, note = entry
        put(row, 1, label, color="475569")
        put(row, 2, eob_value, fmt=CURRENCY if label == "Billed amount" else None)
        put(row, 3, edi_value, fmt=CURRENCY if label == "Billed amount" else None)
        put(row, 4, outcome, color=RESULT_COLOR.get(outcome, "B45309"))
        put(row, 5, points, color=RESULT_COLOR.get(outcome, "B45309"))
        put(row, 6, note or None, color="64748B")
        row += 1

    row += 1
    put(row, 1, "MORE DETAILS", bold=True, color="475569", fill=HEADER_FILL)
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
    row += 1
    details = [
        ("EOB allowed", _number(eob.get("allowed_amount")), CURRENCY),
        ("EOB patient owes", _number(eob.get("patient_responsibility")), CURRENCY),
        ("Payment reference", payment.get("payment_reference"), None),
        ("Payment date", payment.get("payment_date"), None),
        ("837 claim amount", _number(edi.get("claim_amount")), CURRENCY),
        ("837 provider NPI", edi.get("provider_npi"), None),
        (
            "837 service lines",
            "; ".join(
                f"{ln.get('procedure_code')} {_money(ln.get('line_charge_amount'))} × {ln.get('units') or 1}"
                for ln in edi.get("service_lines") or []
            )
            or None,
            None,
        ),
        ("Score breakdown", _breakdown(shown) if shown else None, None),
        ("Score band", _band(shown.get("score")), None),
        ("Matched on", _matched_on(shown) or None, None),
        ("Reviewed at (UTC)", _naive(review.updated_at) if review else None, None),
        ("Matched at (UTC)", _iso(result.get("matched_at")), None),
        ("837 claims compared", result.get("repository_size"), None),
    ]
    for label, value, fmt in details:
        put(row, 1, label, color="475569")
        put(row, 2, value, fmt=fmt)
        ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=6)
        row += 1


def build_eob_workbook(db: Session, document_id: uuid.UUID) -> tuple[bytes, str]:
    doc = db.get(Document, document_id)
    if doc is None or doc.doc_type != DocType.EOB_835.value:
        raise ClaimNotFound("EOB document not found")
    metas = load_metas(db, [doc.extraction_task_id, doc.matching_task_id])
    result = successful_result(metas.get(doc.matching_task_id or ""))
    if not result or result.get("skipped"):
        raise ClaimNotFound("This EOB has no completed matching result")
    claims = result.get("claims") or []
    if not claims:
        raise ClaimNotFound("This EOB has no claims to export")

    extraction = successful_result(metas.get(doc.extraction_task_id or ""))
    payload = (apply_review(extraction, current_review(db, doc))["payload"] if extraction else {}) or {}
    eob_claims = payload.get("claims") or []
    payment = payload.get("payment_info") or {}
    reviews = matching.load_reviews(db, [doc.id])

    wb = Workbook()
    wb.remove(wb.active)
    used: set[str] = set()
    for claim in sorted(claims, key=lambda c: c["index"]):
        index = claim["index"]
        eob = (
            eob_claims[index]
            if index < len(eob_claims) and isinstance(eob_claims[index], dict)
            else claim.get("input") or {}
        )
        ws = wb.create_sheet(_sheet_title(index, eob.get("patient_name"), used))
        ws.sheet_view.showGridLines = False
        _write_claim_sheet(ws, doc, claim, eob, payment, reviews.get((doc.id, index)), result)

    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue(), doc.original_filename
