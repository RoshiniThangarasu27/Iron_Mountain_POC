import re
from typing import Any

from app.extractors.eob_extractor.fields import LEGACY_CONFIDENCE_KEYS, get_value, iter_field_paths

NORMALIZE = re.compile(r"[^A-Z0-9]")


def _clamp_box(box: Any) -> list[float] | None:
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        return None
    try:
        x0, y0, x1, y1 = (min(1.0, max(0.0, float(v))) for v in box)
    except (TypeError, ValueError):
        return None
    if x1 <= x0 or y1 <= y0:
        return None
    return [round(x0, 4), round(y0, 4), round(x1, 4), round(y1, 4)]


def _union(boxes: list[list[float]]) -> list[float] | None:
    if not boxes:
        return None
    return [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]


def _as_confidence(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(min(1.0, max(0.0, number)), 4)


def _normalized(value: Any) -> str:
    if isinstance(value, list):
        return ""
    if isinstance(value, float):
        value = f"{value:.2f}"
    return NORMALIZE.sub("", str(value).upper())


def _locate_unique(value: Any, lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    needle = _normalized(value)
    if len(needle) < 3:
        return []
    hits = [line for line in lines if needle in _normalized(line["text"])]
    return hits if len(hits) == 1 else []


def build_field_evidence(payload: dict[str, Any], model_evidence: Any, ocr: dict[str, Any]) -> dict[str, dict]:
    model_evidence = model_evidence if isinstance(model_evidence, dict) else {}
    lines_by_id = {line["id"]: line for line in ocr.get("lines") or []}
    evidence: dict[str, dict] = {}

    claims = payload.get("claims") or []
    for path, section, index, _line, field in iter_field_paths(payload):
        value = get_value(payload, path)
        cited = model_evidence.get(path) if isinstance(model_evidence.get(path), dict) else {}

        model_confidence = _as_confidence(cited.get("confidence"))
        if model_confidence is None and section == "claims" and field in LEGACY_CONFIDENCE_KEYS:
            claim = claims[index] if index is not None and index < len(claims) else None
            legacy = (claim.get("confidence") if isinstance(claim, dict) else None) or {}
            model_confidence = _as_confidence(legacy.get(LEGACY_CONFIDENCE_KEYS[field]))

        source_lines = [lines_by_id[i] for i in cited.get("lines") or [] if isinstance(i, str) and i in lines_by_id]
        if len(source_lines) > 1 and value not in (None, ""):
            needle = _normalized(value)
            containing = [line for line in source_lines if len(needle) >= 2 and needle in _normalized(line["text"])]
            source_lines = containing or source_lines
        source = "ocr" if source_lines else None
        if not source_lines and value not in (None, "") and lines_by_id:
            source_lines = _locate_unique(value, list(lines_by_id.values()))
            source = "ocr_search" if source_lines else None

        box = _union([line["box"] for line in source_lines])
        if box is None and not lines_by_id:
            box = _clamp_box(cited.get("box"))
            source = "model" if box else None

        ocr_values = [line["confidence"] for line in source_lines if line.get("confidence") is not None]
        ocr_confidence = round(min(ocr_values), 4) if ocr_values else None
        candidates = [c for c in (model_confidence, ocr_confidence) if c is not None]

        evidence[path] = {
            "confidence": min(candidates) if candidates else None,
            "model_confidence": model_confidence,
            "ocr_confidence": ocr_confidence,
            "box": box,
            "source": source,
            "lines": [line["id"] for line in source_lines],
        }
    return evidence
