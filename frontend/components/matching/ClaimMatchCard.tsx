"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import {
  deleteReview,
  MATCH_WEIGHTS,
  saveReview,
  type ClaimMatchItem,
  type EobServiceLine,
  type LineMatch,
  type MatchCandidate,
  type RemarkCode,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { AlertIcon, CheckIcon, SpinnerIcon, XIcon } from "@/components/ui/Icons";

import { MatchStatusChip } from "./MatchStatusChip";
import { ScoreBar } from "./ScoreBar";

interface Props {
  eobDocumentId: string;
  item: ClaimMatchItem;
  onChanged: () => void;
  showNote?: boolean;
  onFieldHover?: (path: string | null) => void;
}

const ROW_FIELD: Record<string, string> = {
  "Claim ID": "claim_id",
  "Member ID": "patient_id",
  Patient: "patient_name",
  "Date of service": "date_of_service_from",
  "Service code": "service_code",
  "Billed amount": "billed_amount",
  Provider: "provider_name",
};

const money = (v: number | string | null | undefined) => (v == null || v === "" ? "—" : formatCurrency(String(v)));

function dateRange(from: string | null | undefined, to: string | null | undefined) {
  if (!from && !to) return "—";
  if (!to || from === to) return from ?? to ?? "—";
  return `${from} – ${to}`;
}

type Verdict = "match" | "partial" | "miss" | "differs" | "na";

const VERDICT_STYLE: Record<Verdict, string> = {
  match: "text-emerald-700",
  partial: "text-amber-700",
  miss: "text-slate-400",
  differs: "text-amber-700",
  na: "text-slate-400",
};

function VerdictCell({ verdict, children }: { verdict: Verdict; children: ReactNode }) {
  return <td className={`hidden whitespace-nowrap px-2 py-1.5 text-right tabular-nums sm:table-cell ${VERDICT_STYLE[verdict]}`}>{children}</td>;
}

function points(candidate: MatchCandidate, field: keyof typeof MATCH_WEIGHTS): [number, Verdict] {
  const earned = candidate.score_breakdown[field] ?? 0;
  const max = MATCH_WEIGHTS[field];
  return [earned, earned >= max ? "match" : earned > 0 ? "partial" : "miss"];
}

function Comparison({
  item,
  candidate,
  onFieldHover,
}: {
  item: ClaimMatchItem;
  candidate: MatchCandidate;
  onFieldHover?: (path: string | null) => void;
}) {
  const eob = item.input;
  const claim = candidate.claim;
  const lines = claim.service_lines ?? [];
  const matchedLines = (candidate.line_matches ?? [])
    .map((m) => (m.edi_line != null ? lines[m.edi_line] : undefined))
    .filter((l): l is (typeof lines)[number] => Boolean(l));
  const legacyLine = lines.find(
    (l) => (l.procedure_code ?? "").toUpperCase() === String(eob.service_code ?? "").toUpperCase(),
  );
  const shownLines = matchedLines.length ? matchedLines : legacyLine ? [legacyLine] : [];
  const firstLine = eob.service_lines?.find((l) => l.line != null)?.line;
  const pathFor = (label: string) => {
    const field = ROW_FIELD[label];
    if (firstLine != null && (field === "service_code" || field === "billed_amount")) {
      return `claims[${item.index}].service_lines[${firstLine}].${field}`;
    }
    return `claims[${item.index}].${field}`;
  };

  const idVerdict = (label: string): [string, Verdict] => {
    if (candidate.identifier_matches.includes(label)) return ["agrees · not scored", "match"];
    if (candidate.identifier_conflicts.some((c) => c.label === label)) return ["differs · not scored", "differs"];
    return ["not scored", "na"];
  };

  const rows: { label: string; eob: ReactNode; claim: ReactNode; verdict: [ReactNode, Verdict] }[] = [
    { label: "Claim ID", eob: eob.claim_id ?? "—", claim: claim.claim_id ?? "—", verdict: idVerdict("Claim ID") },
    { label: "Member ID", eob: eob.patient_id ?? "—", claim: claim.member_id ?? "—", verdict: idVerdict("Member ID") },
  ];
  const scored: [string, keyof typeof MATCH_WEIGHTS, ReactNode, ReactNode][] = [
    ["Patient", "patient_name", eob.patient_name ?? "—", claim.patient_name ?? "—"],
    [
      "Date of service",
      "date_of_service",
      dateRange(eob.date_of_service_from, eob.date_of_service_to),
      dateRange(claim.date_of_service_from, claim.date_of_service_to),
    ],
    [
      "Service code",
      "service_code",
      eob.service_code ?? "—",
      (shownLines.length ? shownLines : lines).map((l) => l.procedure_code).filter(Boolean).join(", ") || "—",
    ],
    [
      "Billed amount",
      "billed_amount",
      money(eob.billed_amount),
      money(
        shownLines.length
          ? shownLines.reduce((sum, l) => sum + (Number(l.line_charge_amount) || 0), 0)
          : claim.claim_amount,
      ),
    ],
    ["Provider", "provider_name", eob.provider_name ?? "—", claim.provider_name ?? "—"],
  ];
  for (const [label, field, eobValue, claimValue] of scored) {
    const [earned, verdict] = points(candidate, field);
    rows.push({ label, eob: eobValue, claim: claimValue, verdict: [`${Number(earned.toFixed(2))}/${MATCH_WEIGHTS[field]}`, verdict] });
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-50 font-medium uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-2 py-1.5">Field</th>
            <th className="px-2 py-1.5">EOB</th>
            <th className="px-2 py-1.5">837 claim</th>
            <th className="hidden px-2 py-1.5 text-right sm:table-cell">Points</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr
              key={row.label}
              onMouseEnter={onFieldHover ? () => onFieldHover(pathFor(row.label)) : undefined}
              onMouseLeave={onFieldHover ? () => onFieldHover(null) : undefined}
              onClick={onFieldHover ? () => onFieldHover(pathFor(row.label)) : undefined}
              className={onFieldHover ? "hover:bg-indigo-50" : undefined}
            >
              <td className="px-2 py-1.5 align-top font-medium text-slate-600 sm:whitespace-nowrap sm:align-middle">
                {row.label}
                <span className={`block text-[11px] font-normal tabular-nums sm:hidden ${VERDICT_STYLE[row.verdict[1]]}`}>{row.verdict[0]}</span>
              </td>
              <td className="break-words px-2 py-1.5 align-top text-slate-900 sm:align-middle">{row.eob}</td>
              <td className="break-words px-2 py-1.5 align-top text-slate-900 sm:align-middle">{row.claim}</td>
              <VerdictCell verdict={row.verdict[1]}>{row.verdict[0]}</VerdictCell>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function lineOutcome(match: LineMatch | undefined): [string, string] {
  if (!match || !match.code_match) return ["No match", "text-slate-400"];
  if (match.amount_score >= 1) return ["Match", "text-emerald-700"];
  if (match.amount_score > 0) return ["Partial", "text-amber-700"];
  return ["Code only", "text-amber-700"];
}

function CodeChips({ codes }: { codes: RemarkCode[] | undefined }) {
  if (!codes?.length) return <span className="text-slate-400">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {codes.map((c) => (
        <span
          key={c.code}
          title={c.description ?? "Not in the remark code legend"}
          className={`rounded px-1 font-mono text-[11px] font-semibold ${c.description ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-800"}`}
        >
          {c.code}
        </span>
      ))}
    </span>
  );
}

function ServiceLines({
  item,
  candidate,
  onFieldHover,
}: {
  item: ClaimMatchItem;
  candidate: MatchCandidate | null;
  onFieldHover?: (path: string | null) => void;
}) {
  const lines: EobServiceLine[] = item.input.service_lines ?? [];
  const ediLines = candidate?.claim.service_lines ?? [];
  const byLine = new Map((candidate?.line_matches ?? []).map((m) => [m.eob_line, m]));
  const remarkMap = new Map<string, { code: RemarkCode; levels: string[] }>();
  const addRemark = (code: RemarkCode, level: string) => {
    const entry = remarkMap.get(code.code) ?? { code, levels: [] };
    entry.levels.push(level);
    remarkMap.set(code.code, entry);
  };
  (item.input.remark_codes ?? []).forEach((code) => addRemark(code, "Claim"));
  lines.forEach((l, i) => l.line != null && l.remark_codes.forEach((code) => addRemark(code, `Line ${i + 1}`)));
  const remarks = [...remarkMap.values()];
  if (!lines.length && !remarks.length) return null;
  const path = (line: EobServiceLine) =>
    line.line != null ? `claims[${item.index}].service_lines[${line.line}].service_code` : `claims[${item.index}].service_code`;

  return (
    <div className="space-y-3">
      {lines.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <caption className="bg-slate-50 px-2 py-1.5 text-left font-semibold text-slate-700">
              Service lines <span className="font-normal text-slate-500">· {lines.length} on the EOB, compared with the 837 lines</span>
            </caption>
            <thead className="bg-slate-50 font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-2 py-1.5">Line</th>
                <th className="px-2 py-1.5">Code</th>
                <th className="hidden px-2 py-1.5 text-right sm:table-cell">Billed / paid</th>
                <th className="px-2 py-1.5">Remarks</th>
                <th className="px-2 py-1.5">837 line</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((line, i) => {
                const match = byLine.get(line.line);
                const edi = match?.edi_line != null ? ediLines[match.edi_line] : undefined;
                const [label, tone] = candidate ? lineOutcome(match) : ["—", "text-slate-400"];
                return (
                  <tr
                    key={i}
                    onMouseEnter={onFieldHover ? () => onFieldHover(path(line)) : undefined}
                    onMouseLeave={onFieldHover ? () => onFieldHover(null) : undefined}
                    onClick={onFieldHover ? () => onFieldHover(path(line)) : undefined}
                    className={onFieldHover ? "hover:bg-indigo-50" : undefined}
                  >
                    <td className="px-2 py-1.5 align-top">
                      <span className="font-medium text-slate-700">{line.line != null ? `#${i + 1}` : "Claim"}</span>
                      <span className="block whitespace-nowrap text-[11px] text-slate-500">{dateRange(line.date_of_service_from, line.date_of_service_to)}</span>
                      <span className="block whitespace-nowrap text-[11px] tabular-nums text-slate-500 sm:hidden">
                        {money(line.billed_amount)} / {money(line.paid_amount)}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 align-top">
                      <span className="font-mono text-slate-900">{line.service_code ?? "—"}</span>
                      {line.units != null && line.units !== "" && <span className="block text-[11px] text-slate-500">× {line.units}</span>}
                    </td>
                    <td className="hidden whitespace-nowrap px-2 py-1.5 text-right align-top tabular-nums sm:table-cell">
                      <span className="text-slate-900">{money(line.billed_amount)}</span>
                      <span className="block text-[11px] text-slate-500">{money(line.paid_amount)}</span>
                    </td>
                    <td className="px-2 py-1.5 align-top">
                      <CodeChips codes={line.remark_codes} />
                    </td>
                    <td className="px-2 py-1.5 align-top">
                      {edi ? (
                        <span className="whitespace-nowrap font-mono text-slate-900">
                          {edi.procedure_code} <span className="font-sans tabular-nums text-slate-500">{money(edi.line_charge_amount)}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      <span className={`block text-[11px] font-medium ${tone}`}>{label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {remarks.length > 0 && (
        <div className="rounded-lg border border-slate-200 p-2">
          <p className="mb-1 text-xs font-semibold text-slate-700">Remark codes</p>
          <ul className="space-y-1 text-xs">
            {remarks.map(({ code, levels }) => (
              <li key={code.code} className="flex items-start gap-2">
                <span className="shrink-0 rounded bg-slate-100 px-1 font-mono font-semibold text-slate-700">{code.code}</span>
                <span className="min-w-0">
                  <span className={code.description ? "text-slate-700" : "text-amber-700"}>
                    {code.description ?? "Not in the remark code legend"}
                  </span>
                  <span className="mt-0.5 flex flex-wrap gap-1">
                    {levels.map((level) => (
                      <span key={level} className="rounded-full bg-indigo-50 px-1.5 text-[10px] font-medium text-indigo-700">
                        {level}
                      </span>
                    ))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ClaimMatchCard({ eobDocumentId, item, onChanged, showNote = false, onFieldHover }: Props) {
  const reviewedIndex = useMemo(
    () => (item.review?.edi_document_id ? item.candidates.findIndex((c) => c.document_id === item.review?.edi_document_id) : -1),
    [item],
  );
  const [selected, setSelected] = useState(reviewedIndex >= 0 ? reviewedIndex : 0);
  const [note, setNote] = useState(item.review?.note ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(reviewedIndex >= 0 ? reviewedIndex : 0);
    setNote(item.review?.note ?? "");
  }, [item, reviewedIndex]);

  const candidate = item.candidates[selected] ?? null;
  const reasons = item.hitl.reasons ?? [];
  const eob = item.input;

  const run = async (label: string, action: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the review");
    } finally {
      setBusy(null);
    }
  };

  const confirm = () =>
    candidate?.document_id &&
    run("confirm", () =>
      saveReview(eobDocumentId, item.index, { decision: "accepted", edi_document_id: candidate.document_id, note: note || null }),
    );
  const noMatch = () => run("no_match", () => saveReview(eobDocumentId, item.index, { decision: "no_match", note: note || null }));
  const undo = () => run("undo", () => deleteReview(eobDocumentId, item.index));

  const confirmedThis = item.review?.decision === "accepted" && item.review.edi_document_id === candidate?.document_id;
  const isAuto = item.effective_status === "auto_matched";
  const viewingAutoMatch = isAuto && selected === 0;

  return (
    <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">EOB claim #{item.index + 1}</p>
          <p className="truncate font-semibold text-slate-900">{eob.patient_name || "Unknown patient"}</p>
          <p className="text-xs text-slate-500">
            {eob.claim_id ? <span className="font-mono">{eob.claim_id}</span> : "No claim ID"} ·{" "}
            {dateRange(eob.date_of_service_from, eob.date_of_service_to)} · {eob.service_code || "—"} · billed {money(eob.billed_amount)} · paid{" "}
            {money(eob.paid_amount)}
          </p>
        </div>
        <MatchStatusChip status={item.effective_status} />
      </header>

      {item.review && (
        <div className="flex items-start justify-between gap-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900">
          <div className="min-w-0">
            {item.review.decision === "accepted" ? (
              <p>
                Confirmed as <span className="font-mono font-semibold">{item.review.edi_claim_id ?? "?"}</span>
                {!item.review.edi_document_id && <span className="text-amber-800"> (837 document was deleted)</span>}
              </p>
            ) : (
              <p>Marked as no matching 837 claim</p>
            )}
            {item.review.note && <p className="truncate text-xs text-teal-800">“{item.review.note}”</p>}
          </div>
          <button
            type="button"
            onClick={undo}
            disabled={busy !== null}
            className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-teal-800 ring-1 ring-inset ring-teal-300 hover:bg-teal-100 disabled:opacity-50"
          >
            {busy === "undo" ? "Undoing…" : "Undo"}
          </button>
        </div>
      )}

      {isAuto && item.best_match && (
        <p className="flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <CheckIcon width={16} height={16} className="mt-0.5 shrink-0" />
          <span>
            Auto-confirmed as <span className="font-mono font-semibold">{item.best_match.claim_id ?? "?"}</span> · score{" "}
            {item.best_match.score.toFixed(1)}. No review needed.
          </span>
        </p>
      )}

      {!item.review && reasons.length > 0 && (
        <ul className="space-y-0.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {reasons.map((r) => (
            <li key={r} className="flex items-start gap-1.5">
              <AlertIcon width={12} height={12} className="mt-0.5 shrink-0" /> {r}
            </li>
          ))}
        </ul>
      )}

      {item.candidates.length === 0 ? (
        <p className="text-sm text-slate-500">No extracted 837 claims were available to compare against.</p>
      ) : (
        <>
          <div role="tablist" aria-label="Candidate 837 claims" className="flex flex-wrap gap-1.5">
            {item.candidates.map((c, i) => (
              <button
                key={`${c.document_id}-${i}`}
                type="button"
                role="tab"
                aria-selected={i === selected}
                onClick={() => setSelected(i)}
                title={c.filename ?? undefined}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition ${
                  i === selected ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
                }`}
              >
                {i === 0 ? "Best · " : ""}
                <span className="font-mono">{c.claim_id ?? "?"}</span> · {c.score.toFixed(1)}
              </button>
            ))}
          </div>

          {item.candidates.length === 1 && (
            <p className="text-xs text-slate-500">No other 837 claim scored close enough to list as an alternative.</p>
          )}

          {candidate && (
            <div className="space-y-3">
              <p className="truncate text-xs text-slate-500">
                From{" "}
                <Link href={`/837/${candidate.document_id}`} className="font-medium text-teal-700 hover:underline">
                  {candidate.filename}
                </Link>
              </p>
              <ScoreBar score={candidate.score} />
              <Comparison item={item} candidate={candidate} onFieldHover={onFieldHover} />
            </div>
          )}
        </>
      )}

      <ServiceLines item={item} candidate={candidate ?? null} onFieldHover={onFieldHover} />

      {showNote && (
        <label className="block text-xs font-medium text-slate-600">
          Reviewer note
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            placeholder="Optional"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-normal text-slate-900 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </label>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}

      <div className="flex flex-wrap gap-2">
        {!viewingAutoMatch && (
          <button
            type="button"
            onClick={confirm}
            disabled={!candidate?.document_id || busy !== null || confirmedThis}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
          >
            {busy === "confirm" ? <SpinnerIcon width={14} height={14} /> : <CheckIcon width={14} height={14} />}
            {confirmedThis ? "Confirmed" : isAuto ? `Use ${candidate?.claim_id ?? "this claim"} instead` : `Confirm ${candidate?.claim_id ?? "match"}`}
          </button>
        )}
        <button
          type="button"
          onClick={noMatch}
          disabled={busy !== null || item.review?.decision === "no_match"}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50"
        >
          {busy === "no_match" ? <SpinnerIcon width={14} height={14} /> : <XIcon width={14} height={14} />}
          {isAuto ? "Reject auto-match" : "No match"}
        </button>
      </div>
    </article>
  );
}
