import uuid
from datetime import date, datetime

from pydantic import BaseModel

from app.schemas.extraction import EobStage


class StageTotals(BaseModel):
    uploaded: int = 0
    extracted: int = 0
    validated: int = 0
    claim_matched: int = 0
    processing: int = 0
    failed: int = 0


class FieldAccuracy(BaseModel):
    field: str
    reviewed: int
    corrected: int
    accuracy: float | None


class AccuracySummary(BaseModel):
    reviewed_fields: int = 0
    corrected_fields: int = 0
    accuracy: float | None = None
    average_confidence: float | None = None
    low_confidence_rate: float | None = None
    by_field: list[FieldAccuracy] = []


class MatchSummary(BaseModel):
    claims: int = 0
    auto_matched: int = 0
    confirmed: int = 0
    no_match: int = 0
    needs_review: int = 0
    unmatched: int = 0
    auto_decisions: int = 0
    auto_overridden: int = 0
    auto_precision: float | None = None


class TimelineBucket(BaseModel):
    start: date
    uploaded_only: int = 0
    extracted: int = 0
    validated: int = 0
    claim_matched: int = 0
    accuracy: float | None = None
    reviewed_fields: int = 0


class EobOverview(BaseModel):
    date_from: date | None
    date_to: date | None
    bucket: str
    totals: StageTotals
    accuracy: AccuracySummary
    matching: MatchSummary
    claims_extracted: int
    timeline: list[TimelineBucket]


class EobFileRow(BaseModel):
    document_id: uuid.UUID
    filename: str
    uploaded_at: datetime
    stage: EobStage | None
    extraction_state: str
    extraction_error: str | None
    payment_date: str | None = None
    payment_reference: str | None = None
    claims: int = 0
    total_billed: float | None = None
    total_paid: float | None = None
    total_patient_responsibility: float | None = None
    document_confidence: float | None = None
    min_confidence: float | None = None
    fields_to_check: int = 0
    edited: int = 0
    matched: int = 0
    to_review: int = 0
    no_match: int = 0
    matching_state: str | None = None


class EobFilesResponse(BaseModel):
    items: list[EobFileRow]
