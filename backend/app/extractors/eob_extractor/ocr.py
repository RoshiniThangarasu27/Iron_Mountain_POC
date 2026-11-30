import io
import logging
from typing import Any

from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.core.credentials import AzureKeyCredential
from azure.core.exceptions import AzureError

from app.core.config import settings

logger = logging.getLogger(__name__)


def _box(polygon: list[float] | None, width: float, height: float) -> list[float] | None:
    if not polygon or not width or not height:
        return None
    xs, ys = polygon[0::2], polygon[1::2]
    return [
        round(max(0.0, min(xs) / width), 4),
        round(max(0.0, min(ys) / height), 4),
        round(min(1.0, max(xs) / width), 4),
        round(min(1.0, max(ys) / height), 4),
    ]


def _line_confidence(line: Any, words: list[Any]) -> float | None:
    spans = [(s.offset, s.offset + s.length) for s in (line.spans or [])]
    values = [
        w.confidence
        for w in words
        if w.span is not None and w.confidence is not None and any(start <= w.span.offset < end for start, end in spans)
    ]
    return round(min(values), 4) if values else None


def run_ocr(image: bytes) -> dict[str, Any]:
    if not settings.ocr_configured:
        return {"available": False, "reason": "Document Intelligence is not configured", "lines": []}
    try:
        client = DocumentIntelligenceClient(
            endpoint=settings.DOCUMENT_INTELLIGENCE_ENDPOINT,
            credential=AzureKeyCredential(settings.DOCUMENT_INTELLIGENCE_KEY),
        )
        poller = client.begin_analyze_document(settings.DOCUMENT_INTELLIGENCE_MODEL, io.BytesIO(image))
        result = poller.result()
    except (AzureError, ValueError, UnicodeError) as exc:
        logger.warning("OCR failed (%s); continuing without line positions", type(exc).__name__)
        return {"available": False, "reason": f"OCR failed ({type(exc).__name__})", "lines": []}

    page = result.pages[0] if result.pages else None
    if page is None:
        return {"available": False, "reason": "OCR returned no pages", "lines": []}

    words = list(page.words or [])
    lines = []
    for index, line in enumerate(page.lines or [], start=1):
        box = _box(line.polygon, page.width or 0, page.height or 0)
        if box is None or not (line.content or "").strip():
            continue
        lines.append(
            {"id": f"L{index}", "text": line.content.strip(), "box": box, "confidence": _line_confidence(line, words)}
        )
    return {"available": True, "reason": None, "lines": lines}
