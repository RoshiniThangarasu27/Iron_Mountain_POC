"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { getDocument, type DocumentRecord } from "@/lib/api";
import { useExtractionPolling } from "@/lib/useExtractionPolling";
import { SpinnerIcon } from "@/components/ui/Icons";

import { EobDetailView } from "./EobDetailView";

export function EobDetailPage({ id, focusClaim }: { id: string; focusClaim: number | null }) {
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getDocument(id, controller.signal)
      .then((d) => {
        if (d.doc_type !== "eob_835") setError("This document is not an EOB.");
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
        <Link href="/eob" className="mt-3 inline-block text-sm font-medium text-teal-700 hover:underline">
          Back to the EOB dashboard
        </Link>
      </main>
    );
  }
  if (!doc) {
    return (
      <main className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
        <SpinnerIcon width={16} height={16} /> Loading EOB…
      </main>
    );
  }

  return (
    <EobDetailView
      doc={doc}
      extraction={status.statuses[doc.id] ?? null}
      onExtractionChange={(s) => status.setStatus(doc.id, s)}
      matching={status.matching[doc.id] ?? null}
      stage={status.stages[doc.id] ?? null}
      onMatchingChange={(s) => status.setMatching(doc.id, s)}
      onReviewed={() => status.refresh([doc.id])}
      onDeleted={() => router.push("/eob")}
      focusClaim={focusClaim}
    />
  );
}
