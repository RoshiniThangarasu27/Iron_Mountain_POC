from typing import Any

from app.extractors.eob_extractor.fields import claim_total, resolve_codes, service_lines

LINE_KEYS = (
    "date_of_service_from",
    "date_of_service_to",
    "service_code",
    "modifier",
    "units",
    "billed_amount",
    "allowed_amount",
    "paid_amount",
    "patient_responsibility",
)


def _lines(eob_claim: dict[str, Any], legend: dict[str, str | None]) -> list[dict[str, Any]]:
    lines = service_lines(eob_claim)
    if lines:
        return [
            {
                "line": i,
                **{k: line.get(k) for k in LINE_KEYS},
                "remark_codes": resolve_codes(line.get("remark_codes"), legend),
            }
            for i, line in enumerate(lines)
        ]
    if eob_claim.get("service_code") in (None, ""):
        return []
    return [{"line": None, **{k: eob_claim.get(k) for k in LINE_KEYS}, "remark_codes": []}]


def to_match_input(eob_claim: dict[str, Any], legend: dict[str, str | None] | None = None) -> dict[str, Any]:
    legend = legend or {}
    lines = _lines(eob_claim, legend)
    codes = [str(line["service_code"]) for line in lines if line.get("service_code") not in (None, "")]
    return {
        "patient_id": eob_claim.get("patient_id"),
        "claim_id": eob_claim.get("claim_id"),
        "patient_name": eob_claim.get("patient_name"),
        "date_of_service_from": eob_claim.get("date_of_service_from"),
        "date_of_service_to": eob_claim.get("date_of_service_to"),
        "service_code": ", ".join(dict.fromkeys(codes)) or None,
        "billed_amount": claim_total(eob_claim, "billed_amount"),
        "allowed_amount": claim_total(eob_claim, "allowed_amount"),
        "paid_amount": claim_total(eob_claim, "paid_amount"),
        "patient_responsibility": claim_total(eob_claim, "patient_responsibility"),
        "provider_name": eob_claim.get("provider_name"),
        "remark_codes": resolve_codes(eob_claim.get("remark_codes"), legend),
        "service_lines": lines,
    }


def claim_summary(claim: dict[str, Any]) -> dict[str, Any]:
    return {
        "claim_id": claim.get("claim_id"),
        "member_id": claim.get("member_id"),
        "patient_name": claim.get("patient_name"),
        "date_of_service_from": claim.get("date_of_service_from"),
        "date_of_service_to": claim.get("date_of_service_to"),
        "claim_amount": claim.get("claim_amount"),
        "provider_name": claim.get("provider_name"),
        "provider_npi": claim.get("provider_npi"),
        "service_lines": claim.get("service_lines") or [],
    }
