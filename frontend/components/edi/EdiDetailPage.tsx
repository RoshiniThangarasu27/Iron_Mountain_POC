"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { contentUrl, deleteDocument, getDocument, type DocumentRecord } from "@/lib/api";
import { formatBytes, formatDateTime } from "@/lib/format";
import { useExtractionPolling } from "@/lib/useExtractionPolling";
import { ExtractionBadge } from "@/components/extraction/ExtractionBadge";
import { ExtractionPanel } from "@/components/extraction/ExtractionPanel";
import { MatchedPayments } from "@/components/matching/MatchedPayments";
import { DeleteButton } from "@/components/ui/DeleteButton";
import { DownloadIcon, ExternalIcon, SpinnerIcon } from "@/components/ui/Icons";

import { EdiFileContent } from "./EdiFileContent";

export function EdiDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getDocument(id, controller.signal)
      .then((d) => {
        if (d.doc_type !== "edi_837") setError("This document is not an 837 EDI file.");
        else setDoc(d);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load the document");
      });
    return () => controller.abort();
  }, [id]);

  const seed = useMemo(() => (doc ? [doc] : []), [doc]);
  const status = useExtractionPolling(seed);

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 text-center">
        <p className="text-sm text-red-700">{error}</p>
        <Link href="/837" className="mt-3 inline-block text-sm font-medium text-teal-700 hover:underline">
          Back to 837 claims
        </Link>
      </main>
    );
  }
  if (!doc) {
    return (
      <main className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
        <SpinnerIcon width={16} height={16} /> Loading 837 file…
      </main>
    );
  }

  const extraction = status.statuses[doc.id] ?? null;

  const handleDelete = async () => {
    setDeleteError(null);
    try {
      await deleteDocument(doc.id);
      router.push("/837");
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const rows: [string, string][] = [
    ["Uploaded", formatDateTime(doc.created_at)],
    ["Size", formatBytes(doc.file_size_bytes)],
    ["Format", doc.mime_type],
    ["SHA-256", doc.sha256_hash.slice(0, 16) + "…"],
  ];
  const action = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50";

  return (
    <div className="flex flex-col bg-white lg:h-[calc(100dvh-4.5rem)]">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <Link href="/837" className="rounded-lg px-2 py-1 text-sm font-medium text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
          ← 837 claims
        </Link>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="w-full min-w-0 truncate text-base font-semibold text-slate-900 sm:w-auto" title={doc.original_filename}>
            {doc.original_filename}
          </h1>
          <ExtractionBadge status={extraction} />
        </div>
      </header>

      <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row lg:overflow-hidden">
        <div className="order-2 flex flex-col bg-slate-950 lg:order-1 lg:min-h-0 lg:flex-1">
          <EdiFileContent documentId={doc.id} />
        </div>

        <aside className="order-1 w-full shrink-0 space-y-5 border-b border-slate-200 p-4 sm:p-5 lg:order-2 lg:w-144 lg:overflow-y-auto lg:border-b-0 lg:border-l">
          <ExtractionPanel
            documentId={doc.id}
            docType={doc.doc_type}
            status={extraction}
            onStatusChange={(s) => status.setStatus(doc.id, s)}
          />
          <hr className="border-slate-200" />
          <MatchedPayments ediDocumentId={doc.id} />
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
            <a href={contentUrl(doc.id)} target="_blank" rel="noopener noreferrer" className={action}>
              <ExternalIcon width={16} height={16} /> Open raw file
            </a>
            <a href={contentUrl(doc.id, true)} className={action}>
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
