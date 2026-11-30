import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.extractors.eob_extractor.fields import FieldPathError
from app.models.document import Document
from app.schemas.eob_review import EobReviewDetail, EobReviewUpdate
from app.schemas.extraction import ACTIVE_STATES
from app.services import eob_review, matching
from app.services.task_results import TaskQueueError

router = APIRouter(prefix="/api/documents", tags=["eob review"])


def _get_doc(db: Session, doc_id: uuid.UUID) -> Document:
    doc = db.get(Document, doc_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    return doc


@router.get("/{doc_id}/eob-review", response_model=EobReviewDetail)
def get_eob_review(doc_id: uuid.UUID, db: Session = Depends(get_db)):
    try:
        return eob_review.get_review(db, _get_doc(db, doc_id))
    except eob_review.EobReviewUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))


@router.put("/{doc_id}/eob-review", response_model=EobReviewDetail)
def save_eob_review(doc_id: uuid.UUID, payload: EobReviewUpdate, db: Session = Depends(get_db)):
    doc = _get_doc(db, doc_id)
    try:
        detail, rematch = eob_review.save_review(db, doc, payload)
    except eob_review.EobReviewUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except FieldPathError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc))

    if rematch:
        _, current = matching.document_statuses(db, [doc])[doc.id]
        if current is None or current.state not in ACTIVE_STATES:
            try:
                matching.enqueue_matching(db, doc)
            except TaskQueueError:
                pass
    return detail
