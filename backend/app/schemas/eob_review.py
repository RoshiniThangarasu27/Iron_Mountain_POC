from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

MAX_EDITS = 500


class EobField(BaseModel):
    path: str
    section: str
    index: int | None
    line: int | None = None
    field: str
    type: str
    value: Any
    original: Any
    edited: bool
    verified: bool
    confidence: float | None
    model_confidence: float | None
    ocr_confidence: float | None
    low_confidence: bool
    issues: list[str] = []
    box: list[float] | None
    source: str | None


class EobReviewSummary(BaseModel):
    total: int
    low_confidence: int
    edited: int
    verified: int
    located: int
    needs_attention: int


class EobReviewDetail(BaseModel):
    document_id: str
    extraction_task_id: str
    approved: bool
    approved_at: datetime | None
    updated_at: datetime | None
    confidence_threshold: float
    document_confidence: float | None
    extraction_review_required: bool
    extraction_review_reason: str | None
    ocr: dict[str, Any]
    summary: EobReviewSummary
    remark_legend: dict[str, str | None] = {}
    fields: list[EobField]


class EobReviewUpdate(BaseModel):
    corrections: dict[str, Any] = Field(default_factory=dict, max_length=MAX_EDITS)
    verified: list[str] = Field(default_factory=list, max_length=MAX_EDITS)
    approve: bool = False
