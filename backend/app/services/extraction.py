from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.document import DocType, Document, EobReview
from app.schemas.document import DocumentRead
from app.schemas.extraction import EobStage, ExtractionDetail, ExtractionState, ExtractionStatus, MatchingStatus
from app.services import matching
from app.services.eob_review import clear_review
from app.services.task_results import (
    TaskQueueError,
    forget_tasks,
    load_metas,
    status_from_meta,
    successful_result,
)
from app.worker.tasks import extract_document

logger = logging.getLogger(__name__)

ExtractionQueueError = TaskQueueError


DocState = tuple[ExtractionStatus, MatchingStatus | None, EobStage | None]


def eob_stage(
    doc: Document, extraction: ExtractionStatus, matching_state: MatchingStatus | None, validated: bool
) -> EobStage | None:
    if doc.doc_type != DocType.EOB_835.value:
        return None
    if extraction.state is not ExtractionState.SUCCEEDED:
        return EobStage.UPLOADED
    if not validated:
        return EobStage.EXTRACTED
    summary = matching_state.summary if matching_state else None
    if (
        matching_state is not None
        and matching_state.state is ExtractionState.SUCCEEDED
        and summary is not None
        and not summary.skipped
        and summary.claims > 0
        and summary.needs_review + summary.unmatched == 0
    ):
        return EobStage.CLAIM_MATCHED
    return EobStage.VALIDATED


def validated_ids(db: Session, docs: list[Document]) -> set[uuid.UUID]:
    eob = {d.id: d for d in docs if d.doc_type == DocType.EOB_835.value and d.extraction_task_id}
    if not eob:
        return set()
    rows = db.scalars(select(EobReview).where(EobReview.document_id.in_(eob), EobReview.approved.is_(True)))
    return {r.document_id for r in rows if r.extraction_task_id == eob[r.document_id].extraction_task_id}


def initial_statuses(doc: Document) -> DocState:
    extraction = status_from_meta(doc.extraction_task_id, doc.extraction_requested_at, None)
    matching_state = matching.matching_status(doc, extraction, None, {}, None)
    return extraction, matching_state, eob_stage(doc, extraction, matching_state, False)


def get_statuses(db: Session, docs: list[Document]) -> dict[uuid.UUID, DocState]:
    base = matching.document_statuses(db, docs)
    validated = validated_ids(db, docs)
    return {
        doc_id: (extraction, matching_state, eob_stage(doc, extraction, matching_state, doc_id in validated))
        for doc in docs
        for doc_id, (extraction, matching_state) in [(doc.id, base[doc.id])]
    }


def get_detail(db: Session, doc: Document) -> ExtractionDetail:
    meta = load_metas(db, [doc.extraction_task_id]).get(doc.extraction_task_id or "")
    status = status_from_meta(doc.extraction_task_id, doc.extraction_requested_at, meta)
    result = successful_result(meta) if status.state is ExtractionState.SUCCEEDED else None
    return ExtractionDetail(**status.model_dump(), result=result)


def to_read(doc: Document, statuses: DocState) -> DocumentRead:
    extraction, matching_state, stage = statuses
    return DocumentRead.model_validate(doc).model_copy(
        update={"extraction": extraction, "matching": matching_state, "stage": stage}
    )


def enqueue(db: Session, doc: Document) -> None:
    previous = (doc.extraction_task_id, doc.extraction_requested_at, doc.matching_task_id, doc.matching_requested_at)
    now = datetime.now(timezone.utc)
    task_id = str(uuid.uuid4())
    doc.extraction_task_id = task_id
    doc.extraction_requested_at = now

    is_eob = doc.doc_type == DocType.EOB_835.value
    if is_eob:
        doc.matching_task_id = None
        doc.matching_requested_at = None
    db.commit()

    try:
        extract_document.apply_async(args=[str(doc.id)], task_id=task_id, retry=True, retry_policy={"max_retries": 2})
    except Exception as exc:
        logger.exception("Could not queue extraction for document %s", doc.id)
        (doc.extraction_task_id, doc.extraction_requested_at, doc.matching_task_id, doc.matching_requested_at) = (
            previous
        )
        db.commit()
        raise TaskQueueError("Extraction could not be queued; is the task broker running?") from exc

    forget_tasks([previous[0], previous[2] if is_eob else None])
    if is_eob:
        matching.clear_reviews(db, doc.id)
        clear_review(db, doc.id)
