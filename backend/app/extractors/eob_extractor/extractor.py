import base64
import json
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import openai
from openai import AzureOpenAI

from app.core.config import settings
from app.extractors.eob_extractor.evidence import build_field_evidence
from app.extractors.eob_extractor.ocr import run_ocr
from app.extractors.errors import ExtractionConfigError, ExtractionError

PROMPT_PATH = Path(__file__).with_name("extraction_prompt.txt")
USER_INSTRUCTION = "Extract the EOB into structured JSON."

STATUS_HINTS = {
    401: ": check AZURE_OPENAI_KEY",
    403: ": the key has no access to this resource",
    404: ": check AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_DEPLOYMENT",
}

TRANSIENT_ERRORS: tuple[type[Exception], ...] = (
    openai.APIConnectionError,
    openai.APITimeoutError,
    openai.RateLimitError,
    openai.InternalServerError,
)


@lru_cache
def load_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


def _setting_problem(name: str, value: str) -> str | None:
    for index, char in enumerate(value):
        if ord(char) > 127:
            return f"{name} contains a non-ASCII character at position {index + 1}; copy the value again from Azure"
        if char.isspace() or char in "\"'":
            return f"{name} contains a space or quote at position {index + 1}; remove it"
    if name == "AZURE_OPENAI_ENDPOINT":
        if "%22" in value.lower() or "%27" in value.lower():
            return "AZURE_OPENAI_ENDPOINT contains an encoded quote (%22 or %27); remove it"
        parsed = urlparse(value)
        if parsed.scheme != "https" or not parsed.netloc:
            return "AZURE_OPENAI_ENDPOINT must be an https:// URL"
    return None


def validate_settings() -> None:
    if not settings.azure_openai_configured:
        raise ExtractionConfigError(
            "Azure OpenAI is not configured: set AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_KEY and AZURE_OPENAI_DEPLOYMENT"
        )
    for name in ("AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_KEY", "AZURE_OPENAI_DEPLOYMENT", "AZURE_OPENAI_API_VERSION"):
        problem = _setting_problem(name, getattr(settings, name))
        if problem:
            raise ExtractionConfigError(problem)


def get_client() -> AzureOpenAI:
    validate_settings()
    return AzureOpenAI(
        azure_endpoint=settings.AZURE_OPENAI_ENDPOINT,
        api_key=settings.AZURE_OPENAI_KEY,
        api_version=settings.AZURE_OPENAI_API_VERSION,
        timeout=settings.AZURE_OPENAI_TIMEOUT_SECONDS,
        max_retries=0,
    )


def strip_code_fences(content: str) -> str:
    content = content.strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[1] if "\n" in content else ""
    if content.endswith("```"):
        content = content[:-3]
    return content.strip()


def normalize(payload: Any) -> dict[str, Any]:
    if isinstance(payload, str):
        payload = json.loads(payload)
    if not isinstance(payload, dict):
        raise ExtractionError("Model response is not a JSON object")
    return payload


def validate_claim(claim: dict[str, Any]) -> list[str]:
    errors = []
    billed = claim.get("billed_amount")
    allowed = claim.get("allowed_amount")
    paid = claim.get("paid_amount")
    try:
        if billed is not None and allowed is not None and float(allowed) > float(billed):
            errors.append("allowed > billed")
        if paid is not None and allowed is not None and float(paid) > float(allowed):
            errors.append("paid > allowed")
    except (TypeError, ValueError):
        errors.append("non-numeric amount")
    return errors


def review_decision(payload: dict[str, Any]) -> dict[str, Any]:
    confidence = payload.get("document_confidence")
    try:
        confidence_value = float(confidence) if confidence is not None else 0.0
    except (TypeError, ValueError):
        confidence_value = 0.0

    if payload.get("requires_human_review", False):
        return {"required": True, "reason": "LLM requested review"}
    if confidence_value < settings.EOB_REVIEW_CONFIDENCE_THRESHOLD:
        return {"required": True, "reason": f"Low document confidence ({confidence_value})"}
    return {"required": False, "reason": None}


def user_instruction(ocr: dict[str, Any]) -> str:
    lines = ocr.get("lines") or []
    if not lines:
        return USER_INSTRUCTION + '\n\nNo OCR lines are available: give an approximate "box" for each field.'
    listed = "\n".join(f"{line['id']}: {line['text']}" for line in lines[: settings.OCR_MAX_PROMPT_LINES])
    return f"{USER_INSTRUCTION}\n\nOCR lines (id: text), in reading order:\n{listed}"


def call_model(image: bytes, mime_type: str, instruction: str = USER_INSTRUCTION) -> str:
    client = get_client()
    image_base64 = base64.b64encode(image).decode("ascii")
    try:
        response = _create_completion(client, image_base64, mime_type, instruction)
    except TRANSIENT_ERRORS:
        raise
    except openai.APIStatusError as exc:
        hint = STATUS_HINTS.get(exc.status_code, "")
        raise ExtractionError(f"Azure OpenAI rejected the request (HTTP {exc.status_code}){hint}") from None
    except Exception as exc:
        raise ExtractionError(f"Azure OpenAI request failed ({type(exc).__name__})") from None
    content = response.choices[0].message.content if response.choices else None
    if not content:
        raise ExtractionError("Model returned empty content")
    return content


def _create_completion(client: AzureOpenAI, image_base64: str, mime_type: str, instruction: str):
    return client.chat.completions.create(
        model=settings.AZURE_OPENAI_DEPLOYMENT,
        messages=[
            {"role": "system", "content": load_prompt()},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": instruction},
                    {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{image_base64}"}},
                ],
            },
        ],
        temperature=0,
    )


def extract_eob(image: bytes, mime_type: str, on_step=None) -> dict[str, Any]:
    validate_settings()
    if on_step:
        on_step("reading_text")
    ocr = run_ocr(image)
    if on_step:
        on_step("calling_model")
    content = call_model(image, mime_type, user_instruction(ocr))
    try:
        payload = normalize(strip_code_fences(content))
    except json.JSONDecodeError as exc:
        raise ExtractionError(f"Model did not return valid JSON: {exc.msg}") from exc

    model_evidence = payload.pop("field_evidence", None)
    field_evidence = build_field_evidence(payload, model_evidence, ocr)

    claims = payload.get("claims") or []
    validation = {
        str(claim.get("claim_id") or index): issues
        for index, claim in enumerate(claims)
        if isinstance(claim, dict) and (issues := validate_claim(claim))
    }
    return {
        "payload": payload,
        "review": review_decision(payload),
        "validation_errors": validation,
        "model": settings.AZURE_OPENAI_DEPLOYMENT,
        "field_evidence": field_evidence,
        "ocr": {"available": ocr["available"], "reason": ocr.get("reason"), "line_count": len(ocr.get("lines") or [])},
    }
