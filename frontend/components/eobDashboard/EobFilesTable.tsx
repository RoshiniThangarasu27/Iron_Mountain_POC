"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { bulkDeleteDocuments, type EobFileRow, type EobStage } from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { EobStageBadge, STAGES } from "@/components/eob/EobStage";
import { Checkbox } from "@/components/ui/Checkbox";
import { DeleteButton } from "@/components/ui/DeleteButton";
import { AlertIcon, SpinnerIcon } from "@/components/ui/Icons";

const money = (v: number | null) => (v == null ? "—" : formatCurrency(String(v)));
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);

function confidenceTone(v: number | null) {
  if (v == null) return "bg-slate-100 text-slate-600";
  if (v >= 0.9) return "bg-emerald-50 text-emerald-700";
  if (v >= 0.8) return "bg-amber-50 text-amber-800";
  return "bg-red-50 text-red-700";
}

function ExtractionNote({ row }: { row: EobFileRow }) {
  if (row.extraction_state === "failed") {
    return (
      <span title={row.extraction_error ?? undefined} className="inline-flex items-center gap-1 text-xs text-red-700">
        <AlertIcon width={12} height={12} /> Extraction failed
      </span>
    );
  }
  if (row.extraction_state !== "succeeded") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-indigo-700">
        <SpinnerIcon width={12} height={12} /> Extracting…
      </span>
    );
  }
  return null;
}

function ConfidenceSummary({ row }: { row: EobFileRow }) {
  if (row.extraction_state !== "succeeded") return <span className="text-xs text-slate-400">—</span>;
  return (
    <>
      <span title="Lowest field confidence in this file" className={`rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${confidenceTone(row.min_confidence)}`}>
        {pct(row.min_confidence)}
      </span>
      <span className="mt-0.5 block text-xs">
        {row.fields_to_check > 0 ? (
          <span className="text-amber-700">{row.fields_to_check} fields to check</span>
        ) : (
          <span className="text-slate-500">
            {row.stage === "validated" || row.stage === "claim_matched" ? "all fields checked" : "nothing flagged"}
          </span>
        )}
        {row.edited > 0 && <span className="text-indigo-700"> · {row.edited} edited</span>}
      </span>
    </>
  );
}

function MatchSummary({ row }: { row: EobFileRow }) {
  if (row.stage === "uploaded") return <span className="text-xs text-slate-400">—</span>;
  if (row.stage === "extracted") return <span className="text-xs text-slate-400">After validation</span>;
  if (row.matching_state && row.matching_state !== "succeeded" && row.matching_state !== "failed") {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-indigo-700">
        <SpinnerIcon width={12} height={12} /> Matching…
      </span>
    );
  }
  if (row.matching_state === "failed") return <span className="text-xs text-red-700">Matching failed</span>;
  const chip = "rounded-full px-1.5 py-0.5 text-xs font-medium";
  return (
    <span className="flex flex-wrap gap-1">
      {row.matched > 0 && <span className={`${chip} bg-emerald-50 text-emerald-700`}>{row.matched} matched</span>}
      {row.to_review > 0 && <span className={`${chip} bg-amber-50 text-amber-800`}>{row.to_review} to review</span>}
      {row.no_match > 0 && <span className={`${chip} bg-slate-100 text-slate-600`}>{row.no_match} no match</span>}
      {row.matched + row.to_review + row.no_match === 0 && <span className="text-xs text-slate-400">No claims</span>}
    </span>
  );
}

export function EobFilesTable({ rows, onDeleted }: { rows: EobFileRow[]; onDeleted: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<EobStage | "">("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!stage || r.stage === stage) &&
        (!q || [r.filename, r.payment_reference].some((v) => v != null && v.toLowerCase().includes(q))),
    );
  }, [rows, query, stage]);

  const allSelected = visible.length > 0 && visible.every((r) => selected.has(r.document_id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const removeSelected = async () => {
    setError(null);
    try {
      await bulkDeleteDocuments([...selected], "eob_835");
      setSelected(new Set());
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">EOB files</h3>
          <p className="text-xs text-slate-500">
            {visible.length} of {rows.length} uploaded file{rows.length === 1 ? "" : "s"} in this range. Open a file to review it.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search file or payment ref…"
            className="min-w-0 flex-1 rounded-lg border sm:w-56 sm:flex-none border-slate-300 px-2.5 py-1.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value as EobStage | "")}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="">All statuses</option>
            {STAGES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          {selected.size > 0 && <DeleteButton onConfirm={removeSelected} label={`Delete ${selected.size} file${selected.size === 1 ? "" : "s"}`} />}
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-500">
          {rows.length === 0 ? "No EOB files uploaded in this date range." : "No files match these filters."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-500 md:hidden">
            <Checkbox
              checked={allSelected}
              indeterminate={!allSelected && visible.some((r) => selected.has(r.document_id))}
              onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((r) => r.document_id)))}
              aria-label="Select all files"
            />
            Select all
          </div>
          <ul className="divide-y divide-slate-100 md:hidden" aria-label="EOB files">
            {visible.map((row) => (
              <li key={row.document_id} className={`flex items-start gap-3 px-4 py-3 ${selected.has(row.document_id) ? "bg-teal-50/60" : ""}`}>
                <div className="pt-0.5">
                  <Checkbox checked={selected.has(row.document_id)} onChange={() => toggle(row.document_id)} aria-label={`Select ${row.filename}`} />
                </div>
                <Link href={`/eob/${row.document_id}`} className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate font-medium text-slate-900">{row.filename}</p>
                    <EobStageBadge stage={row.stage} />
                  </div>
                  <p className="text-xs text-slate-500">
                    Uploaded {formatDateTime(row.uploaded_at)}
                    {row.payment_reference && <> · <span className="font-mono">{row.payment_reference}</span></>}
                  </p>
                  <ExtractionNote row={row} />
                  {row.extraction_state === "succeeded" && (
                    <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
                      <div>
                        <dt className="text-slate-500">Claims</dt>
                        <dd className="font-medium tabular-nums text-slate-900">{row.claims}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Billed</dt>
                        <dd className="tabular-nums text-slate-900">{money(row.total_billed)}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Paid</dt>
                        <dd className="font-medium tabular-nums text-slate-900">{money(row.total_paid)}</dd>
                      </div>
                    </dl>
                  )}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><ConfidenceSummary row={row} /></div>
                    <MatchSummary row={row} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <table aria-label="EOB files" className="hidden w-full text-left text-sm md:table">
            <thead className="bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-10 py-3 pl-4 pr-0">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={!allSelected && visible.some((r) => selected.has(r.document_id))}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((r) => r.document_id)))}
                    aria-label="Select all files"
                  />
                </th>
                <th className="px-3 py-3">File</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Payment</th>
                <th className="px-3 py-3 text-right">Claims</th>
                <th className="px-3 py-3 text-right">Billed</th>
                <th className="px-3 py-3 text-right">Paid</th>
                <th className="px-3 py-3">Confidence</th>
                <th className="px-3 py-3">837 matching</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((row) => {
                const href = `/eob/${row.document_id}`;
                return (
                  <tr
                    key={row.document_id}
                    onClick={() => router.push(href)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") router.push(href);
                    }}
                    tabIndex={0}
                    className={`cursor-pointer transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none ${selected.has(row.document_id) ? "bg-teal-50/60" : ""}`}
                  >
                    <td className="py-3 pl-4 pr-0" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <Checkbox checked={selected.has(row.document_id)} onChange={() => toggle(row.document_id)} aria-label={`Select ${row.filename}`} />
                    </td>
                    <td className="max-w-72 px-3 py-3">
                      <p className="truncate font-medium text-slate-900" title={row.filename}>{row.filename}</p>
                      <p className="text-xs text-slate-500">Uploaded {formatDateTime(row.uploaded_at)}</p>
                    </td>
                    <td className="px-3 py-3">
                      <EobStageBadge stage={row.stage} />
                      <div className="mt-0.5"><ExtractionNote row={row} /></div>
                    </td>
                    <td className="max-w-44 px-3 py-3 text-xs">
                      <p className="truncate font-mono text-slate-700" title={row.payment_reference ?? undefined}>{row.payment_reference ?? "—"}</p>
                      <p className="text-slate-500">{row.payment_date ?? ""}</p>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.extraction_state === "succeeded" ? row.claims : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{money(row.total_billed)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums text-slate-900">{money(row.total_paid)}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <ConfidenceSummary row={row} />
                    </td>
                    <td className="px-3 py-3"><MatchSummary row={row} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
