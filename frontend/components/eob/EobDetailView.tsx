"use client";

import Link from "next/link";
import { useState } from "react";

import { contentUrl, deleteDocument, type DocumentRecord, type EobReviewUpdate, type EobStage, type ExtractionStatus, type MatchingStatus } from "@/lib/api";
import { formatBytes, formatDateTime } from "@/lib/format";
import { useEobReview } from "@/lib/useEobReview";
import { EobFieldEditor } from "@/components/eob/EobFieldEditor";
import { EobImageViewer } from "@/components/eob/EobImageViewer";
import { EobStageStepper } from "@/components/eob/EobStage";
import { ExtractionPanel } from "@/components/extraction/ExtractionPanel";
import { MatchingPanel } from "@/components/matching/MatchingPanel";
import { DeleteButton } from "@/components/ui/DeleteButton";
import { DownloadIcon, ExternalIcon, SpinnerIcon } from "@/components/ui/Icons";

interface Props {
  doc: DocumentRecord;
  extraction: ExtractionStatus | null;
  onExtractionChange: (status: ExtractionStatus) => void;
  matching: MatchingStatus | null;
  stage: EobStage | null;
  onMatchingChange: (status: MatchingStatus) => void;
  onReviewed: () => void;
  onDeleted: (id: string) => void;
  focusClaim: number | null;
}

const LEGEND = [
  ["bg-emerald-500", "≥ 90%"],
  ["bg-amber-500", "below 90%"],
  ["bg-red-500", "below threshold"],
  ["bg-slate-400", "no confidence"],
];

export function EobDetailView({
  doc,
  extraction,
  onExtractionChange,
  matching,
  stage,
  onMatchingChange,
  onReviewed,
  onDeleted,
  focusClaim,
}: Props) {
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [imageOpen, setImageOpen] = useState(true);
  const review = useEobReview(doc.id, extraction);
  const fields = review.detail?.fields ?? [];

  const handleDelete = async () => {
    setDeleteError(null);
    try {
      await deleteDocument(doc.id);
      onDeleted(doc.id);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleSave = async (update: EobReviewUpdate) => {
    const saved = await review.save(update);
    if (saved) onReviewed();
  };

  const rows: [string, string][] = [
    ["Uploaded", formatDateTime(doc.created_at)],
    ["Size", formatBytes(doc.file_size_bytes)],
    ["Format", doc.mime_type],
    ["SHA-256", doc.sha256_hash.slice(0, 16) + "…"],
  ];

  return (
    <div className="flex flex-col bg-white lg:h-[calc(100dvh-4.5rem)]">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <Link href="/eob" className="rounded-lg px-2 py-1 text-sm font-medium text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
          ← EOB dashboard
        </Link>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="w-full min-w-0 truncate text-base sm:w-auto font-semibold text-slate-900" title={doc.original_filename}>
            {doc.original_filename}
          </h1>
          <EobStageStepper stage={stage} extraction={extraction} />
        </div>
      </header>

      <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row lg:overflow-hidden">
        <div className="sticky top-0 z-10 flex flex-col bg-slate-900 lg:static lg:min-h-0 lg:flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-700 px-4 py-2 text-xs text-slate-300">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => setShowAll(e.target.checked)}
                disabled={fields.length === 0}
                className="size-3.5 accent-indigo-500"
              />
              Show all field locations
            </label>
            {showAll && (
              <span className="flex flex-wrap items-center gap-3">
                {LEGEND.map(([dot, label]) => (
                  <span key={label} className="inline-flex items-center gap-1">
                    <span className={`size-2 rounded-full ${dot}`} /> {label}
                  </span>
                ))}
              </span>
            )}
            <span className="ml-auto hidden text-slate-400 lg:inline">Hover a field on the right to highlight it here</span>
            <button
              type="button"
              onClick={() => setImageOpen((v) => !v)}
              aria-expanded={imageOpen}
              className="ml-auto rounded-md px-2 py-1 font-medium text-slate-200 ring-1 ring-inset ring-slate-600 hover:bg-slate-800 lg:hidden"
            >
              {imageOpen ? "Hide image" : "Show image"}
            </button>
          </div>
          <div className={`relative ${imageOpen ? "flex" : "hidden"} max-h-[40vh] min-h-0 overflow-auto p-2 sm:p-4 lg:flex lg:max-h-none lg:flex-1`}>
            <EobImageViewer
              src={contentUrl(doc.id)}
              alt={doc.original_filename}
              fields={fields}
              activePath={activePath}
              showAll={showAll}
              threshold={review.detail?.confidence_threshold ?? 0.8}
            />
          </div>
        </div>

        <aside className="w-full shrink-0 space-y-5 border-t border-slate-200 p-4 sm:p-5 lg:w-144 lg:overflow-y-auto lg:border-l lg:border-t-0">
          <ExtractionPanel
            documentId={doc.id}
            docType={doc.doc_type}
            status={extraction}
            onStatusChange={onExtractionChange}
            showEobResult={false}
          />

          {review.loading && (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <SpinnerIcon width={14} height={14} /> Loading extracted fields…
            </p>
          )}
          {review.detail ? (
            <EobFieldEditor
              detail={review.detail}
              saving={review.saving}
              error={review.error}
              activePath={activePath}
              onActivate={setActivePath}
              onSave={handleSave}
              focusClaim={focusClaim}
            />
          ) : (
            review.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{review.error}</p>
          )}

          <hr className="border-slate-200" />
          <MatchingPanel
            documentId={doc.id}
            extraction={extraction}
            status={matching}
            validated={Boolean(review.detail?.approved)}
            onStatusChange={onMatchingChange}
            onReviewed={onReviewed}
          />
          <hr className="border-slate-200" />
          <dl className="space-y-2 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="truncate text-right font-medium text-slate-900" title={k === "SHA-256" ? doc.sha256_hash : v}>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <a
              href={contentUrl(doc.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              <ExternalIcon width={16} height={16} /> Open full size
            </a>
            <a
              href={contentUrl(doc.id, true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              <DownloadIcon width={16} height={16} /> Download
            </a>
            <DeleteButton onConfirm={handleDelete} />
          </div>
          {deleteError && <p role="alert" className="text-xs text-red-700">{deleteError}</p>}
        </aside>
      </div>
    </div>
  );
}
