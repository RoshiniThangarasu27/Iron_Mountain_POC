from __future__ import annotations

import copy
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import settings
from app.extractors.eob_extractor.fields import (
    FieldPathError,
    claim_issues,
    coerce,
    field_type,
    get_value,
    iter_field_paths,
    parse_path,
    remark_legend,
    set_value,
)
from app.models.document import DocType, Document, EobReview
from app.schemas.eob_review import EobField, EobReviewDetail, EobReviewSummary, EobReviewUpdate
from app.services.task_results import load_metas, successful_result


class EobReviewUnavailable(Exception):
    pass


def current_review(db: Session, doc: Document) -> EobReview | None:
    review = db.get(EobReview, doc.id)
    if review is None or review.extraction_task_id != doc.extraction_task_id:
        return None
    return review


def apply_review(extraction_result: dict[str, Any], review: EobReview | None) -> dict[str, Any]:
    if review is None:
        return extraction_result
    result = copy.deepcopy(extraction_result)
    payload = result.setdefault("payload", {})
    for path, value in (review.corrections or {}).items():
        try:
            set_value(payload, path, value)
        except FieldPathError:
            continue
    if review.approved:
        result["review"] = {"required": False, "reason": None, "approved_by_human": True}
    return result


def _extraction_result(db: Session, doc: Document) -> dict[str, Any]:
    if doc.doc_type != DocType.EOB_835.value:
        raise EobReviewUnavailable("Field review is only available for EOB documents")
    meta = load_metas(db, [doc.extraction_task_id]).get(doc.extraction_task_id or "")
    result = successful_result(meta)
    if result is None:
        raise EobReviewUnavailable("The EOB has no completed extraction to review")
    return result


def _as_float(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def build_detail(doc: Document, result: dict[str, Any], review: EobReview | None) -> EobReviewDetail:
    payload = result.get("payload") or {}
    evidence = result.get("field_evidence") or {}
    corrections = (review.corrections if review else None) or {}
    verified = set((review.verified if review else None) or [])
    threshold = settings.EOB_REVIEW_CONFIDENCE_THRESHOLD

    effective = copy.deepcopy(payload)
    for path, value in corrections.items():
        try:
            set_value(effective, path, value)
        except FieldPathError:
            continue
    issues = claim_issues(effective)

    fields: list[EobField] = []
    for path, section, index, line, field in iter_field_paths(payload):
        original = get_value(payload, path)
        edited = path in corrections
        info = evidence.get(path) or {}
        confidence = info.get("confidence")
        has_value = original not in (None, "", []) or edited
        fields.append(
            EobField(
                path=path,
                section=section,
                index=index,
                line=line,
                field=field,
                type=field_type(field),
                value=corrections[path] if edited else original,
                original=original,
                edited=edited,
                verified=path in verified,
                confidence=confidence,
                model_confidence=info.get("model_confidence"),
                ocr_confidence=info.get("ocr_confidence"),
                low_confidence=has_value and (confidence is None or confidence < threshold or bool(issues.get(path))),
                issues=issues.get(path, []),
                box=info.get("box"),
                source=info.get("source"),
            )
        )

    gate = result.get("review") or {}
    return EobReviewDetail(
        document_id=str(doc.id),
        extraction_task_id=doc.extraction_task_id or "",
        approved=bool(review and review.approved),
        approved_at=review.approved_at if review else None,
        updated_at=review.updated_at if review else None,
        confidence_threshold=threshold,
        document_confidence=_as_float(payload.get("document_confidence")),
        extraction_review_required=bool(gate.get("required")),
        extraction_review_reason=gate.get("reason"),
        ocr=result.get("ocr") or {"available": False, "reason": "Extracted before OCR support", "line_count": 0},
        summary=EobReviewSummary(
            total=len(fields),
            low_confidence=sum(f.low_confidence for f in fields),
            edited=sum(f.edited for f in fields),
            verified=sum(f.verified for f in fields),
            located=sum(f.box is not None for f in fields),
            needs_attention=sum(f.low_confidence and not (f.edited or f.verified) for f in fields),
        ),
        remark_legend=remark_legend(effective),
        fields=fields,
    )


def get_review(db: Session, doc: Document) -> EobReviewDetail:
    result = _extraction_result(db, doc)
    return build_detail(doc, result, current_review(db, doc))


def save_review(db: Session, doc: Document, update: EobReviewUpdate) -> tuple[EobReviewDetail, bool]:
    result = _extraction_result(db, doc)
    payload = result.get("payload") or {}
    valid_paths = {path for path, *_ in iter_field_paths(payload)}

    corrections: dict[str, Any] = {}
    for path, raw in update.corrections.items():
        if path not in valid_paths:
            raise FieldPathError(f"'{path}' is not a field of this extraction")
        value = coerce(parse_path(path).field, raw)
        if value != get_value(payload, path):
            corrections[path] = value

    unknown = [p for p in update.verified if p not in valid_paths]
    if unknown:
        raise FieldPathError(f"'{unknown[0]}' is not a field of this extraction")

    review = db.get(EobReview, doc.id)
    if review is None:
        review = EobReview(document_id=doc.id, extraction_task_id=doc.extraction_task_id)
        db.add(review)
    elif review.extraction_task_id != doc.extraction_task_id:
        review.extraction_task_id = doc.extraction_task_id
        review.approved = False
        review.approved_at = None

    changed = review.corrections != corrections or bool(update.approve and not review.approved)
    review.corrections = corrections
    review.verified = sorted(set(update.verified))
    if update.approve and not review.approved:
        review.approved = True
        review.approved_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(review)
    rematch = changed and review.approved
    return build_detail(doc, result, review), rematch


def clear_review(db: Session, document_id: uuid.UUID) -> None:
    db.execute(delete(EobReview).where(EobReview.document_id == document_id))
    db.commit()
