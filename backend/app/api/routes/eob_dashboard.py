from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.eob_dashboard import EobFilesResponse, EobOverview
from app.services import eob_dashboard

router = APIRouter(prefix="/api/eob", tags=["eob dashboard"])

DateFrom = Annotated[date | None, Query(description="Upload date from (inclusive, viewer's local date)")]
DateTo = Annotated[date | None, Query(description="Upload date to (inclusive, viewer's local date)")]
TzOffset = Annotated[int, Query(ge=-840, le=840, description="Viewer's offset from UTC in minutes, e.g. 330 for IST")]


def _check(date_from: date | None, date_to: date | None) -> None:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="date_from is after date_to")


@router.get("/overview", response_model=EobOverview)
def get_overview(
    date_from: DateFrom = None, date_to: DateTo = None, tz_offset: TzOffset = 0, db: Session = Depends(get_db)
):
    _check(date_from, date_to)
    return eob_dashboard.overview(db, date_from, date_to, tz_offset)


@router.get("/files", response_model=EobFilesResponse)
def get_files(
    date_from: DateFrom = None, date_to: DateTo = None, tz_offset: TzOffset = 0, db: Session = Depends(get_db)
):
    _check(date_from, date_to)
    return eob_dashboard.files(db, date_from, date_to, tz_offset)
