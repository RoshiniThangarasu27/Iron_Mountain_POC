from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.extractors.eob_extractor.fields import claim_issues, get_value, iter_field_paths
from app.matching.constants import AUTO_MATCH
from app.models.document import DocType, Document, EobReview
from app.schemas.eob_dashboard import (
    AccuracySummary,
    EobFileRow,
    EobFilesResponse,
    EobOverview,
    FieldAccuracy,
    MatchSummary,
    StageTotals,
    TimelineBucket,
)
from app.schemas.extraction import ACTIVE_STATES, EobStage, ExtractionState
from app.services import extraction, matching
from app.services.eob_review import apply_review
from app.services.task_results import load_metas, successful_result

REACHED = {
    EobStage.EXTRACTED: {EobStage.EXTRACTED, EobStage.VALIDATED, EobStage.CLAIM_MATCHED},
    EobStage.VALIDATED: {EobStage.VALIDATED, EobStage.CLAIM_MATCHED},
    EobStage.CLAIM_MATCHED: {EobStage.CLAIM_MATCHED},
}


@dataclass
class DocData:
    doc: Document
    extraction_state: Any
    stage: EobStage | None
    result: dict[str, Any] | None
    effective: dict[str, Any] | None
    review: EobReview | None
    match_result: dict[str, Any] | None


def _zone(tz_offset_minutes: int) -> timezone:
    return timezone(timedelta(minutes=tz_offset_minutes))


def _local_day(value: datetime, tz: timezone) -> date:
    return value.astimezone(tz).date()


def _bounds(date_from: date | None, date_to: date | None, tz: timezone):
    start = datetime.combine(date_from, time.min, tzinfo=tz) if date_from else None
    end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz) if date_to else None
    return start, end


def _load(db: Session, date_from: date | None, date_to: date | None, tz: timezone) -> list[DocData]:
    start, end = _bounds(date_from, date_to, tz)
    stmt = select(Document).where(Document.doc_type == DocType.EOB_835.value)
    if start:
        stmt = stmt.where(Document.created_at >= start)
    if end:
        stmt = stmt.where(Document.created_at < end)
    docs = list(db.scalars(stmt.order_by(Document.created_at.desc())))
    if not docs:
        return []

    statuses = extraction.get_statuses(db, docs)
    metas = load_metas(db, [d.extraction_task_id for d in docs] + [d.matching_task_id for d in docs])
    reviews = {
        r.document_id: r for r in db.scalars(select(EobReview).where(EobReview.document_id.in_([d.id for d in docs])))
    }

    data = []
    for doc in docs:
        ext, _, stage = statuses[doc.id]
        result = successful_result(metas.get(doc.extraction_task_id or ""))
        review = reviews.get(doc.id)
        if review is not None and review.extraction_task_id != doc.extraction_task_id:
            review = None
        effective = apply_review(result, review) if result else None
        match_result = successful_result(metas.get(doc.matching_task_id or ""))
        data.append(DocData(doc, ext, stage, result, effective, review, match_result))
    return data


def _ratio(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 4) if denominator else None


def _bucket_size(data: list[DocData], date_from: date | None, date_to: date | None, tz: timezone) -> str:
    days = [_local_day(d.doc.created_at, tz) for d in data]
    first = date_from or (min(days) if days else date.today())
    last = date_to or (max(days) if days else date.today())
    return "week" if (last - first).days > 62 else "day"


def _bucket_start(day: date, bucket: str) -> date:
    return day - timedelta(days=day.weekday()) if bucket == "week" else day


def _field_review_counts(item: DocData) -> list[tuple[str, bool]]:
    payload = (item.result or {}).get("payload") or {}
    corrections = (item.review.corrections if item.review else None) or {}
    counts = []
    for path, _, _, field in iter_field_paths(payload):
        original = get_value(payload, path)
        if original in (None, "") and path not in corrections:
            continue
        counts.append((field, path in corrections))
    return counts


def overview(db: Session, date_from: date | None, date_to: date | None, tz_offset_minutes: int = 0) -> EobOverview:
    tz = _zone(tz_offset_minutes)
    data = _load(db, date_from, date_to, tz)
    bucket = _bucket_size(data, date_from, date_to, tz)
    totals = StageTotals(uploaded=len(data))
    by_field: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    confidences: list[float] = []
    reviewed = corrected = claims_extracted = 0
    timeline: dict[date, TimelineBucket] = {}
    match = MatchSummary()
    threshold = settings.EOB_REVIEW_CONFIDENCE_THRESHOLD

    doc_ids = [d.doc.id for d in data if d.match_result]
    match_reviews = matching.load_reviews(db, doc_ids)

    for item in data:
        stage = item.stage
        if item.extraction_state.state in ACTIVE_STATES:
            totals.processing += 1
        if item.extraction_state.state is ExtractionState.FAILED:
            totals.failed += 1
        for target, reached in REACHED.items():
            if stage in reached:
                setattr(totals, target.value, getattr(totals, target.value) + 1)

        start = _bucket_start(_local_day(item.doc.created_at, tz), bucket)
        point = timeline.setdefault(start, TimelineBucket(start=start))
        key = "uploaded_only" if stage in (None, EobStage.UPLOADED) else stage.value
        setattr(point, key, getattr(point, key) + 1)

        if item.result:
            payload = item.result.get("payload") or {}
            claims_extracted += len([c for c in payload.get("claims") or [] if isinstance(c, dict)])
            for path, info in (item.result.get("field_evidence") or {}).items():
                if info.get("confidence") is not None and get_value(payload, path) not in (None, ""):
                    confidences.append(info["confidence"])

        if stage in REACHED[EobStage.VALIDATED]:
            counts = _field_review_counts(item)
            for field, was_corrected in counts:
                by_field[field][0] += 1
                by_field[field][1] += int(was_corrected)
            doc_corrected = sum(c for _, c in counts)
            reviewed += len(counts)
            corrected += doc_corrected
            point.reviewed_fields += len(counts)
            point.accuracy = (point.accuracy or 0) + (len(counts) - doc_corrected)

            if item.match_result and not item.match_result.get("skipped"):
                for claim in item.match_result.get("claims") or []:
                    review = match_reviews.get((item.doc.id, claim["index"]))
                    status = matching.effective_status(claim, review).value
                    match.claims += 1
                    setattr(match, status, getattr(match, status) + 1)
                    best = claim.get("best_match") or {}
                    was_auto = best.get("status") == AUTO_MATCH and not (claim.get("hitl") or {}).get(
                        "requires_human_review"
                    )
                    if was_auto:
                        match.auto_decisions += 1
                        kept = review is None or (
                            review.decision == "accepted"
                            and str(review.edi_document_id) == str(best.get("document_id"))
                        )
                        match.auto_overridden += int(not kept)

    for point in timeline.values():
        point.accuracy = _ratio(int(point.accuracy or 0), point.reviewed_fields)
    match.auto_precision = _ratio(match.auto_decisions - match.auto_overridden, match.auto_decisions)

    field_rows = [
        FieldAccuracy(field=name, reviewed=r, corrected=c, accuracy=_ratio(r - c, r))
        for name, (r, c) in by_field.items()
    ]
    field_rows.sort(key=lambda f: (f.accuracy if f.accuracy is not None else 2, -f.reviewed))

    return EobOverview(
        date_from=date_from,
        date_to=date_to,
        bucket=bucket,
        totals=totals,
        accuracy=AccuracySummary(
            reviewed_fields=reviewed,
            corrected_fields=corrected,
            accuracy=_ratio(reviewed - corrected, reviewed),
            average_confidence=round(sum(confidences) / len(confidences), 4) if confidences else None,
            low_confidence_rate=_ratio(sum(c < threshold for c in confidences), len(confidences)),
            by_field=field_rows,
        ),
        matching=match,
        claims_extracted=claims_extracted,
        timeline=sorted(timeline.values(), key=lambda p: p.start),
    )


def _sum(claims: list[dict[str, Any]], field: str) -> float | None:
    values = []
    for claim in claims:
        try:
            if claim.get(field) not in (None, ""):
                values.append(float(claim[field]))
        except (TypeError, ValueError):
            continue
    return round(sum(values), 2) if values else None


def files(db: Session, date_from: date | None, date_to: date | None, tz_offset_minutes: int = 0) -> EobFilesResponse:
    data = _load(db, date_from, date_to, _zone(tz_offset_minutes))
    threshold = settings.EOB_REVIEW_CONFIDENCE_THRESHOLD
    match_reviews = matching.load_reviews(db, [d.doc.id for d in data if d.match_result])
    statuses = extraction.get_statuses(db, [d.doc for d in data])
    rows: list[EobFileRow] = []

    for item in data:
        _, matching_state, _ = statuses[item.doc.id]
        row = EobFileRow(
            document_id=item.doc.id,
            filename=item.doc.original_filename,
            uploaded_at=item.doc.created_at,
            stage=item.stage,
            extraction_state=item.extraction_state.state.value,
            extraction_error=item.extraction_state.error,
            matching_state=matching_state.state.value if matching_state else None,
        )
        if item.result and item.effective:
            payload = item.effective.get("payload") or {}
            claims = [c for c in payload.get("claims") or [] if isinstance(c, dict)]
            payment = payload.get("payment_info") or {}
            row.payment_date = payment.get("payment_date")
            row.payment_reference = payment.get("payment_reference")
            row.claims = len(claims)
            row.total_billed = _sum(claims, "billed_amount")
            row.total_paid = _sum(claims, "paid_amount")
            row.total_patient_responsibility = _sum(claims, "patient_responsibility")
            try:
                row.document_confidence = float(payload.get("document_confidence"))
            except (TypeError, ValueError):
                row.document_confidence = None

            original = item.result.get("payload") or {}
            evidence = item.result.get("field_evidence") or {}
            corrections = (item.review.corrections if item.review else None) or {}
            verified = set((item.review.verified if item.review else None) or [])
            confidences = []
            issues = claim_issues(payload)
            for path, *_ in iter_field_paths(original):
                if get_value(original, path) in (None, ""):
                    continue
                confidence = (evidence.get(path) or {}).get("confidence")
                if confidence is not None:
                    confidences.append(confidence)
                flagged = confidence is None or confidence < threshold or bool(issues.get(path))
                if path not in corrections and path not in verified and flagged:
                    row.fields_to_check += 1
            row.min_confidence = min(confidences) if confidences else None
            row.edited = len(corrections)

        if item.match_result and not item.match_result.get("skipped"):
            for claim in item.match_result.get("claims") or []:
                status = matching.effective_status(claim, match_reviews.get((item.doc.id, claim["index"]))).value
                if status in ("auto_matched", "confirmed"):
                    row.matched += 1
                elif status == "no_match":
                    row.no_match += 1
                else:
                    row.to_review += 1
        rows.append(row)
    return EobFilesResponse(items=rows)
