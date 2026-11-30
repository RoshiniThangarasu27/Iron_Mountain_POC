import re
from typing import Any

PAYMENT_FIELDS = ("payment_date", "payment_reference")
CLAIM_FIELDS = (
    "claim_id",
    "patient_id",
    "patient_name",
    "provider_name",
    "provider_npi",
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
REMARK_FIELDS = ("code", "description")
AMOUNT_FIELDS = {"billed_amount", "allowed_amount", "paid_amount", "patient_responsibility"}
INTEGER_FIELDS = {"units"}
LEGACY_CONFIDENCE_KEYS = {
    "claim_id": "claim_id",
    "patient_id": "patient_id",
    "service_code": "service_code",
    "date_of_service_from": "date_of_service",
    "date_of_service_to": "date_of_service",
}

PATH_PATTERN = re.compile(r"^(payment_info)\.(\w+)$|^(claims|remark_codes)\[(\d+)\]\.(\w+)$")


class FieldPathError(ValueError):
    pass


def parse_path(path: str) -> tuple[str, int | None, str]:
    match = PATH_PATTERN.match(path)
    if not match:
        raise FieldPathError(f"Unknown field path '{path}'")
    if match.group(1):
        section, index, field = "payment_info", None, match.group(2)
        allowed = PAYMENT_FIELDS
    else:
        section, index, field = match.group(3), int(match.group(4)), match.group(5)
        allowed = CLAIM_FIELDS if section == "claims" else REMARK_FIELDS
    if field not in allowed:
        raise FieldPathError(f"Field '{field}' cannot be edited")
    return section, index, field


def field_type(field: str) -> str:
    if field in AMOUNT_FIELDS:
        return "amount"
    if field in INTEGER_FIELDS:
        return "integer"
    return "text"


def iter_field_paths(payload: dict[str, Any]):
    if isinstance(payload.get("payment_info"), dict) or payload.get("payment_info") is None:
        for field in PAYMENT_FIELDS:
            yield f"payment_info.{field}", "payment_info", None, field
    for index, claim in enumerate(payload.get("claims") or []):
        if isinstance(claim, dict):
            for field in CLAIM_FIELDS:
                yield f"claims[{index}].{field}", "claims", index, field
    for index, remark in enumerate(payload.get("remark_codes") or []):
        if isinstance(remark, dict):
            for field in REMARK_FIELDS:
                yield f"remark_codes[{index}].{field}", "remark_codes", index, field


def get_value(payload: dict[str, Any], path: str) -> Any:
    section, index, field = parse_path(path)
    container = payload.get(section)
    if index is not None:
        container = container[index] if isinstance(container, list) and index < len(container) else None
    return container.get(field) if isinstance(container, dict) else None


def set_value(payload: dict[str, Any], path: str, value: Any) -> None:
    section, index, field = parse_path(path)
    if index is None:
        if not isinstance(payload.get(section), dict):
            payload[section] = {}
        payload[section][field] = value
        return
    items = payload.get(section)
    if not isinstance(items, list) or index >= len(items) or not isinstance(items[index], dict):
        raise FieldPathError(f"'{path}' does not exist in this extraction")
    items[index][field] = value


def coerce(field: str, value: Any) -> Any:
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    kind = field_type(field)
    text = str(value).strip()
    if kind == "amount":
        try:
            return round(float(text.replace("$", "").replace(",", "")), 2)
        except ValueError as exc:
            raise FieldPathError(f"'{text}' is not a valid amount") from exc
    if kind == "integer":
        try:
            return int(float(text))
        except ValueError as exc:
            raise FieldPathError(f"'{text}' is not a whole number") from exc
    return text


def _amount(value: Any) -> float | None:
    try:
        return None if value in (None, "") else float(value)
    except (TypeError, ValueError):
        return None


def claim_issues(payload: dict[str, Any]) -> dict[str, list[str]]:
    issues: dict[str, list[str]] = {}

    def flag(index: int, fields: tuple[str, ...], message: str) -> None:
        for field in fields:
            issues.setdefault(f"claims[{index}].{field}", []).append(message)

    for index, claim in enumerate(payload.get("claims") or []):
        if not isinstance(claim, dict):
            continue
        billed = _amount(claim.get("billed_amount"))
        allowed = _amount(claim.get("allowed_amount"))
        paid = _amount(claim.get("paid_amount"))
        if billed is not None and allowed is not None and allowed > billed:
            flag(index, ("allowed_amount", "billed_amount"), "Allowed is more than billed")
        if paid is not None and allowed is not None and paid > allowed:
            flag(index, ("paid_amount", "allowed_amount"), "Paid is more than allowed")
        if paid is not None and billed is not None and paid > billed:
            flag(index, ("paid_amount", "billed_amount"), "Paid is more than billed")
    return issues
