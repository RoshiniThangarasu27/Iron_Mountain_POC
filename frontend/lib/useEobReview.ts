"use client";

import { useCallback, useEffect, useState } from "react";

import { getEobReview, saveEobReview, type EobReviewDetail, type EobReviewUpdate, type ExtractionStatus } from "./api";

export function useEobReview(documentId: string, extraction: ExtractionStatus | null) {
  const [detail, setDetail] = useState<EobReviewDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const succeeded = extraction?.state === "succeeded";
  const taskId = extraction?.task_id ?? null;

  useEffect(() => {
    setError(null);
    if (!succeeded) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    getEobReview(documentId, controller.signal)
      .then(setDetail)
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load extracted fields");
      });
    return () => controller.abort();
  }, [documentId, taskId, succeeded]);

  const save = useCallback(
    async (update: EobReviewUpdate) => {
      setSaving(true);
      setError(null);
      try {
        const next = await saveEobReview(documentId, update);
        setDetail(next);
        return next;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save the review");
        return null;
      } finally {
        setSaving(false);
      }
    },
    [documentId],
  );

  return { detail, error, saving, save, loading: succeeded && !detail && !error };
}
