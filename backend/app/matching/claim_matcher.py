import re
from typing import Any

from app.matching.constants import (
    AMBIGUITY_GAP,
    AUTO_MATCH,
    AUTO_MATCH_THRESHOLD,
    MATCH_WEIGHTS,
    MAX_SCORE,
    NO_MATCH,
    PROVIDER_MATCHED_ON_MIN_POINTS,
    REVIEW,
    REVIEW_THRESHOLD,
    TOP_CANDIDATES,
)
from app.matching.mapper import claim_summary
from app.matching.scoring import ClaimScorer, normalize_code, normalize_identifier

IDENTIFIER_FIELDS = (("claim_id", "claim_id", "Claim ID"), ("patient_id", "member_id", "Member ID"))


class ClaimMatcher:
    def match(self, eob_claim: dict[str, Any], repository_claims: list[dict[str, Any]]) -> dict[str, Any]:
        candidates = [self.score_claim(eob_claim, claim) for claim in repository_claims]
        candidates.sort(
            key=lambda c: (c["score"], len(c["identifier_matches"]), -len(c["identifier_conflicts"])),
            reverse=True,
        )
        best = candidates[0] if candidates else None
        return {"best_match": best, "top_candidates": self.plausible_candidates(candidates[:TOP_CANDIDATES])}

    @staticmethod
    def plausible_candidates(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not candidates:
            return []
        best = candidates[0]
        if best["score"] < REVIEW_THRESHOLD:
            return [best]
        return [best] + [
            c for c in candidates[1:] if c["score"] >= REVIEW_THRESHOLD or best["score"] - c["score"] < AMBIGUITY_GAP
        ]

    def score_claim(self, eob: dict[str, Any], claim: dict[str, Any]) -> dict[str, Any]:
        total_score = 0.0
        matched_on: list[str] = []
        details: dict[str, float] = {}

        patient_points = (
            self.patient_name_match(eob.get("patient_name"), claim.get("patient_name")) * MATCH_WEIGHTS["patient_name"]
        )
        total_score += patient_points
        if patient_points:
            matched_on.append("patient_name")
        details["patient_name"] = round(patient_points, 2)

        dos_score = (
            ClaimScorer.date_match(eob.get("date_of_service_from"), claim.get("date_of_service_from"))
            + ClaimScorer.date_match(eob.get("date_of_service_to"), claim.get("date_of_service_to"))
        ) / 2
        dos_points = dos_score * MATCH_WEIGHTS["date_of_service"]
        total_score += dos_points
        if dos_points:
            matched_on.append("date_of_service")
        details["date_of_service"] = round(dos_points, 2)

        line_matches = self.match_lines(eob, claim)
        service_points = amount_points = 0.0
        if line_matches:
            scored = [m for m in line_matches if m["amount_score"] > 0]
            service_points = MATCH_WEIGHTS["service_code"] * len(scored) / len(line_matches)
            amount_points = MATCH_WEIGHTS["billed_amount"] * sum(m["amount_score"] for m in scored) / len(line_matches)
        if service_points > 0:
            total_score += service_points + amount_points
            matched_on += ["service_code", "billed_amount"]
        details["service_code"] = round(service_points, 2)
        details["billed_amount"] = round(amount_points, 2)

        provider_points = (
            ClaimScorer.fuzzy_match(eob.get("provider_name"), claim.get("provider_name"))
            * MATCH_WEIGHTS["provider_name"]
        )
        total_score += provider_points
        if provider_points >= PROVIDER_MATCHED_ON_MIN_POINTS:
            matched_on.append("provider_name")
        details["provider_name"] = round(provider_points, 2)

        identifier_matches, identifier_conflicts = self.identifier_check(eob, claim)
        normalized_score = round((total_score / MAX_SCORE) * 100, 2)
        status = self.determine_status(normalized_score)

        return {
            "document_id": claim.get("document_id"),
            "filename": claim.get("filename"),
            "claim_id": claim.get("claim_id"),
            "score": normalized_score,
            "status": status,
            "matched_on": matched_on + [field for field, _ in identifier_matches],
            "score_breakdown": details,
            "identifier_matches": [label for _, label in identifier_matches],
            "identifier_conflicts": identifier_conflicts,
            "line_matches": line_matches,
            "claim": claim_summary(claim),
        }

    @staticmethod
    def match_lines(eob: dict[str, Any], claim: dict[str, Any]) -> list[dict[str, Any]]:
        eob_lines = [line for line in eob.get("service_lines") or [] if normalize_code(line.get("service_code"))]
        if not eob_lines and normalize_code(eob.get("service_code")):
            eob_lines = [
                {"line": None, "service_code": eob.get("service_code"), "billed_amount": eob.get("billed_amount")}
            ]
        edi_lines = claim.get("service_lines") or []
        used: set[int] = set()
        matches = []
        for eob_line in eob_lines:
            code = normalize_code(eob_line.get("service_code"))
            best: tuple[int, float] | None = None
            for j, edi_line in enumerate(edi_lines):
                if j in used or normalize_code(edi_line.get("procedure_code")) != code:
                    continue
                score = ClaimScorer.amount_match(eob_line.get("billed_amount"), edi_line.get("line_charge_amount"))
                if best is None or score > best[1]:
                    best = (j, score)
            if best is not None:
                used.add(best[0])
            matches.append(
                {
                    "eob_line": eob_line.get("line"),
                    "edi_line": best[0] if best else None,
                    "code_match": best is not None,
                    "amount_score": round(best[1], 4) if best else 0.0,
                }
            )
        return matches

    @staticmethod
    def identifier_check(eob: dict[str, Any], claim: dict[str, Any]) -> tuple[list[tuple[str, str]], list[dict]]:
        matches: list[tuple[str, str]] = []
        conflicts: list[dict] = []
        for eob_field, claim_field, label in IDENTIFIER_FIELDS:
            eob_value = normalize_identifier(eob.get(eob_field))
            claim_value = normalize_identifier(claim.get(claim_field))
            if not eob_value or not claim_value:
                continue
            if eob_value == claim_value:
                matches.append((claim_field, label))
            else:
                conflicts.append(
                    {"field": claim_field, "label": label, "eob": eob.get(eob_field), "claim": claim.get(claim_field)}
                )
        return matches, conflicts

    @staticmethod
    def determine_status(score: float) -> str:
        if score >= AUTO_MATCH_THRESHOLD:
            return AUTO_MATCH
        if score >= REVIEW_THRESHOLD:
            return REVIEW
        return NO_MATCH

    @staticmethod
    def normalize_name(name: str | None) -> str:
        if not name:
            return ""
        name = re.sub(r"[,.]", "", str(name).upper())
        return " ".join(part for part in name.split() if len(part) > 1)

    @staticmethod
    def patient_name_match(eob_name: str | None, claim_name: str | None) -> float:
        if not eob_name or not claim_name:
            return 0.0
        eob_tokens = set(ClaimMatcher.normalize_name(eob_name).split())
        claim_tokens = set(ClaimMatcher.normalize_name(claim_name).split())
        return 1.0 if eob_tokens and eob_tokens == claim_tokens else 0.0
