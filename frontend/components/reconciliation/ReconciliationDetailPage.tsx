"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { contentUrl, eobExportUrl, getDocument, getEobReview, getMatching, type DocumentRecord, type EobField, type MatchingDetail } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { EobImageViewer } from "@/components/eob/EobImageViewer";
import { ClaimMatchCard } from "@/components/matching/ClaimMatchCard";
import { DownloadIcon, ExternalIcon, SpinnerIcon } from "@/components/ui/Icons";

export function ReconciliationDetailPage({ documentId, claimIndex }: { documentId: string; claimIndex: number }) {
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [detail, setDetail] = useState<MatchingDetail | null>(null);
  const [fields, setFields] = useState<EobField[]>([]);
  const [threshold, setThreshold] = useState(0.8);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportHref, setExportHref] = useState<string | undefined>(undefined);

  useEffect(() => {
    setExportHref(eobExportUrl(documentId));
  }, [documentId]);

  const loadMatching = useCallback(async () => {
    try {
      setDetail(await getMatching(documentId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the match");
    }
  }, [documentId]);

  useEffect(() => {
    const controller = new AbortController();
    getDocument(documentId, controller.signal)
      .then(setDoc)
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load the EOB");
      });
    getEobReview(documentId, controller.signal)
      .then((review) => {
        setFields(review.fields);
        setThreshold(review.confidence_threshold);
      })
      .catch(() => setFields([]));
    void loadMatching();
    return () => controller.abort();
  }, [documentId, loadMatching]);

  const claimFields = useMemo(
    () => fields.filter((f) => f.section === "claims" && f.index === claimIndex && f.box),
    [fields, claimIndex],
  );
  const item = detail?.claims.find((c) => c.index === claimIndex) ?? null;
  const claimIndexes = detail?.claims.map((c) => c.index) ?? [];
  const position = claimIndexes.indexOf(claimIndex);
  const prev = position > 0 ? claimIndexes[position - 1] : null;
  const next = position >= 0 && position < claimIndexes.length - 1 ? claimIndexes[position + 1] : null;
  const navLink = "rounded-lg px-2.5 py-1 text-sm font-medium ring-1 ring-inset ring-slate-300";

  return (
    <div className="flex h-[calc(100vh-4.5rem)] flex-col bg-white">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-5 py-3">
        <Link href="/reconciliation" className={`${navLink} text-slate-600 hover:bg-slate-50`}>
          ← Reconciliation
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold text-slate-900">
            Payment reconciliation · claim #{claimIndex + 1}
            {item?.input.patient_name && <span className="font-normal text-slate-500"> · {item.input.patient_name}</span>}
          </h1>
          <p className="truncate text-xs text-slate-500">
            {doc?.original_filename ?? "Loading…"}
            {detail?.matched_at && <> · matched {formatDateTime(detail.matched_at)}</>}
            {detail?.repository_size != null && <> · compared with {detail.repository_size} extracted 837 claims</>}
          </p>
        </div>
        <nav className="flex items-center gap-2" aria-label="Claims on this EOB">
          {prev != null ? (
            <Link href={`/reconciliation/${documentId}/${prev}`} className={`${navLink} text-slate-700 hover:bg-slate-50`}>
              ‹ Claim #{prev + 1}
            </Link>
          ) : (
            <span className={`${navLink} text-slate-300`}>‹ Previous</span>
          )}
          <span className="text-xs text-slate-500 tabular-nums">
            {position >= 0 ? `${position + 1} of ${claimIndexes.length}` : ""}
          </span>
          {next != null ? (
            <Link href={`/reconciliation/${documentId}/${next}`} className={`${navLink} text-slate-700 hover:bg-slate-50`}>
              Claim #{next + 1} ›
            </Link>
          ) : (
            <span className={`${navLink} text-slate-300`}>Next ›</span>
          )}
          <a
            href={exportHref}
            title="Download every claim on this EOB, one tab per claim"
            className={`${navLink} inline-flex items-center gap-1 text-slate-700 hover:bg-slate-50`}
          >
            <DownloadIcon width={14} height={14} /> Export EOB to Excel
          </a>
          <Link
            href={`/eob/${documentId}?claim=${claimIndex}`}
            className={`${navLink} inline-flex items-center gap-1 text-indigo-700 hover:bg-indigo-50`}
          >
            <ExternalIcon width={14} height={14} /> EOB review page
          </Link>
        </nav>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col bg-slate-900">
          <p className="border-b border-slate-700 px-4 py-2 text-xs text-slate-300">
            {claimFields.length > 0
              ? "This claim's extracted fields are outlined. Hover a row in the comparison to see one field."
              : "Field locations are not available for this EOB."}
          </p>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
            <EobImageViewer
              src={contentUrl(documentId)}
              alt={doc?.original_filename ?? "EOB image"}
              fields={claimFields}
              activePath={activePath}
              showAll
              threshold={threshold}
            />
          </div>
        </div>

        <aside className="w-full shrink-0 overflow-y-auto border-t border-slate-200 bg-slate-50 p-5 lg:w-160 lg:border-l lg:border-t-0">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
          {detail?.summary?.stale && (
            <p className="mb-3 rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
              837 claims changed since this EOB was matched; re-run matching to compare against the latest set.
            </p>
          )}
          {!detail && !error && (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <SpinnerIcon width={14} height={14} /> Loading match…
            </p>
          )}
          {detail && !item && (
            <p className="text-sm text-slate-500">
              Claim #{claimIndex + 1} is not in this EOB&apos;s latest matching result.{" "}
              <Link href="/reconciliation" className="font-medium text-teal-700 hover:underline">
                Back to reconciliation
              </Link>
            </p>
          )}
          {item && (
            <ClaimMatchCard
              eobDocumentId={documentId}
              item={item}
              showNote
              onChanged={() => void loadMatching()}
              onFieldHover={setActivePath}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
