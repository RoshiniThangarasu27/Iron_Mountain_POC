import re
from typing import Any, NamedTuple

PAYMENT_FIELDS = ("payment_date", "payment_reference")
CLAIM_FIELDS = (
    "claim_id",
    "patient_id",
    "patient_name",
    "provider_name",
    "provider_npi",
    "date_of_service_from",
    "date_of_service_to",
    "billed_amount",
    "allowed_amount",
    "paid_amount",
    "patient_responsibility",
    "remark_codes",
)
CLAIM_LINE_FIELDS = ("service_code", "modifier", "units")
LINE_FIELDS = (
    "date_of_service_from",
    "date_of_service_to",
    "service_code",
    "modifier",
    "units",
    "billed_amount",
    "allowed_amount",
    "paid_amount",
    "patient_responsibility",
    "remark_codes",
)
REMARK_FIELDS = ("code", "description")
AMOUNT_FIELDS = {"billed_amount", "allowed_amount", "paid_amount", "patient_responsibility"}
INTEGER_FIELDS = {"units"}
CODES_FIELDS = {"remark_codes"}
LEGACY_CONFIDENCE_KEYS = {
    "claim_id": "claim_id",
    "patient_id": "patient_id",
    "service_code": "service_code",
    "date_of_service_from": "date_of_service",
    "date_of_service_to": "date_of_service",
}

PATH_PATTERN = re.compile(
    r"^payment_info\.(?P<payment>\w+)$"
    r"|^claims\[(?P<claim>\d+)\]\.service_lines\[(?P<line>\d+)\]\.(?P<line_field>\w+)$"
    r"|^(?P<section>claims|remark_codes)\[(?P<index>\d+)\]\.(?P<field>\w+)$"
)
CODE_SPLIT = re.compile(r"[,;\s]+")
AMOUNT_TOLERANCE = 0.01


class FieldPathError(ValueError):
    pass


class FieldRef(NamedTuple):
    path: str
    section: str
    index: int | None
    line: int | None
    field: str


def parse_path(path: str) -> FieldRef:
    match = PATH_PATTERN.match(path)
    if not match:
        raise FieldPathError(f"Unknown field path '{path}'")
    if match.group("payment"):
        ref = FieldRef(path, "payment_info", None, None, match.group("payment"))
        allowed: tuple[str, ...] = PAYMENT_FIELDS
    elif match.group("line_field"):
        ref = FieldRef(
            path, "service_lines", int(match.group("claim")), int(match.group("line")), match.group("line_field")
        )
        allowed = LINE_FIELDS
    else:
        section = match.group("section")
        ref = FieldRef(path, section, int(match.group("index")), None, match.group("field"))
        allowed = CLAIM_FIELDS + CLAIM_LINE_FIELDS if section == "claims" else REMARK_FIELDS
    if ref.field not in allowed:
        raise FieldPathError(f"Field '{ref.field}' cannot be edited")
    return ref


def field_type(field: str) -> str:
    if field in AMOUNT_FIELDS:
        return "amount"
    if field in INTEGER_FIELDS:
        return "integer"
    if field in CODES_FIELDS:
        return "codes"
    return "text"


def service_lines(claim: Any) -> list[dict[str, Any]]:
    lines = claim.get("service_lines") if isinstance(claim, dict) else None
    return [line for line in lines if isinstance(line, dict)] if isinstance(lines, list) else []


def iter_field_paths(payload: dict[str, Any]):
    if isinstance(payload.get("payment_info"), dict) or payload.get("payment_info") is None:
        for field in PAYMENT_FIELDS:
            yield FieldRef(f"payment_info.{field}", "payment_info", None, None, field)
    for index, claim in enumerate(payload.get("claims") or []):
        if not isinstance(claim, dict):
            continue
        lines = claim.get("service_lines") if isinstance(claim.get("service_lines"), list) else []
        fields = CLAIM_FIELDS if lines else CLAIM_FIELDS + CLAIM_LINE_FIELDS
        for field in fields:
            yield FieldRef(f"claims[{index}].{field}", "claims", index, None, field)
        for line_index, line in enumerate(lines):
            if isinstance(line, dict):
                for field in LINE_FIELDS:
                    yield FieldRef(
                        f"claims[{index}].service_lines[{line_index}].{field}",
                        "service_lines",
                        index,
                        line_index,
                        field,
                    )
    for index, remark in enumerate(payload.get("remark_codes") or []):
        if isinstance(remark, dict):
            for field in REMARK_FIELDS:
                yield FieldRef(f"remark_codes[{index}].{field}", "remark_codes", index, None, field)


def _container(payload: dict[str, Any], ref: FieldRef, create: bool = False) -> dict[str, Any] | None:
    if ref.section == "payment_info":
        if create and not isinstance(payload.get("payment_info"), dict):
            payload["payment_info"] = {}
        container = payload.get("payment_info")
        return container if isinstance(container, dict) else None
    items = payload.get("remark_codes" if ref.section == "remark_codes" else "claims")
    if (
        not isinstance(items, list)
        or ref.index is None
        or ref.index >= len(items)
        or not isinstance(items[ref.index], dict)
    ):
        return None
    container = items[ref.index]
    if ref.section == "service_lines":
        lines = container.get("service_lines")
        if (
            not isinstance(lines, list)
            or ref.line is None
            or ref.line >= len(lines)
            or not isinstance(lines[ref.line], dict)
        ):
            return None
        container = lines[ref.line]
    return container


def normalize_codes(value: Any) -> list[str]:
    if value is None:
        return []
    items = value if isinstance(value, list) else [value]
    codes: list[str] = []
    for item in items:
        if isinstance(item, dict):
            item = item.get("code")
        if item is None:
            continue
        for code in CODE_SPLIT.split(str(item).strip().upper()):
            if code and code not in codes:
                codes.append(code)
    return codes


def get_value(payload: dict[str, Any], path: str) -> Any:
    ref = parse_path(path)
    container = _container(payload, ref)
    value = container.get(ref.field) if container is not None else None
    if ref.field in CODES_FIELDS and ref.section != "remark_codes":
        return normalize_codes(value) or None
    return value


def set_value(payload: dict[str, Any], path: str, value: Any) -> None:
    ref = parse_path(path)
    container = _container(payload, ref, create=True)
    if container is None:
        raise FieldPathError(f"'{path}' does not exist in this extraction")
    container[ref.field] = value


def coerce(field: str, value: Any) -> Any:
    kind = field_type(field)
    if kind == "codes":
        return normalize_codes(value) or None
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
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


def amount(value: Any) -> float | None:
    try:
        return None if value in (None, "") else float(value)
    except (TypeError, ValueError):
        return None


def remark_legend(payload: dict[str, Any]) -> dict[str, str | None]:
    legend: dict[str, str | None] = {}
    for remark in payload.get("remark_codes") or []:
        if not isinstance(remark, dict):
            continue
        for code in normalize_codes(remark.get("code")):
            description = remark.get("description")
            legend[code] = str(description).strip() if description not in (None, "") else legend.get(code)
    return legend


def resolve_codes(value: Any, legend: dict[str, str | None]) -> list[dict[str, Any]]:
    return [{"code": code, "description": legend.get(code)} for code in normalize_codes(value)]


def claim_total(claim: dict[str, Any], field: str) -> float | None:
    value = amount(claim.get(field))
    if value is not None:
        return value
    values = [amount(line.get(field)) for line in service_lines(claim)]
    values = [v for v in values if v is not None]
    return round(sum(values), 2) if values else None


def normalize_payload(payload: dict[str, Any]) -> dict[str, Any]:
    legend = payload.get("remark_codes")
    if not isinstance(legend, list):
        legend = []
        payload["remark_codes"] = legend
    known = set(remark_legend(payload))

    def tidy(container: dict[str, Any]) -> None:
        raw = container.get("remark_codes")
        for item in raw if isinstance(raw, list) else []:
            if isinstance(item, dict) and item.get("description"):
                for code in normalize_codes(item.get("code")):
                    if code not in known:
                        legend.append({"code": code, "description": item["description"]})
                        known.add(code)
        container["remark_codes"] = normalize_codes(raw)

    for claim in payload.get("claims") or []:
        if not isinstance(claim, dict):
            continue
        tidy(claim)
        if isinstance(claim.get("service_lines"), list):
            claim["service_lines"] = [line for line in claim["service_lines"] if isinstance(line, dict)]
            for line in claim["service_lines"]:
                tidy(line)
    return payload


def _amount_checks(values: dict[str, Any], flag) -> None:
    billed = amount(values.get("billed_amount"))
    allowed = amount(values.get("allowed_amount"))
    paid = amount(values.get("paid_amount"))
    if billed is not None and allowed is not None and allowed > billed:
        flag(("allowed_amount", "billed_amount"), "Allowed is more than billed")
    if paid is not None and allowed is not None and paid > allowed:
        flag(("paid_amount", "allowed_amount"), "Paid is more than allowed")
    if paid is not None and billed is not None and paid > billed:
        flag(("paid_amount", "billed_amount"), "Paid is more than billed")


def claim_issues(payload: dict[str, Any]) -> dict[str, list[str]]:
    issues: dict[str, list[str]] = {}
    legend = remark_legend(payload)

    def add(path: str, message: str) -> None:
        bucket = issues.setdefault(path, [])
        if message not in bucket:
            bucket.append(message)

    def check_codes(prefix: str, container: dict[str, Any]) -> None:
        if not legend:
            return
        missing = [code for code in normalize_codes(container.get("remark_codes")) if code not in legend]
        if missing:
            add(f"{prefix}.remark_codes", f"Not in the remark code legend: {', '.join(missing)}")

    for index, claim in enumerate(payload.get("claims") or []):
        if not isinstance(claim, dict):
            continue
        prefix = f"claims[{index}]"
        _amount_checks(claim, lambda fields, message, p=prefix: [add(f"{p}.{f}", message) for f in fields])
        check_codes(prefix, claim)
        lines = service_lines(claim)
        for line_index, line in enumerate(lines):
            line_prefix = f"{prefix}.service_lines[{line_index}]"
            _amount_checks(line, lambda fields, message, p=line_prefix: [add(f"{p}.{f}", message) for f in fields])
            check_codes(line_prefix, line)
        for field, label in (("billed_amount", "billed"), ("paid_amount", "paid")):
            total = amount(claim.get(field))
            parts = [amount(line.get(field)) for line in lines]
            if total is None or not parts or any(p is None for p in parts):
                continue
            line_sum = round(sum(parts), 2)
            if abs(line_sum - total) > AMOUNT_TOLERANCE:
                add(f"{prefix}.{field}", f"Service lines {label} add up to ${line_sum:,.2f}")
    return issues
