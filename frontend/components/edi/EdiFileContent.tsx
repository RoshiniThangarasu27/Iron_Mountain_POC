"use client";

import { useEffect, useMemo, useState } from "react";

import { fetchDocumentText } from "@/lib/api";
import { SpinnerIcon } from "@/components/ui/Icons";

type ViewMode = "segments" | "raw";

const SEGMENT_TERMINATOR = "~";
const ELEMENT_SEPARATOR = "*";

export function EdiFileContent({ documentId }: { documentId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>("segments");

  useEffect(() => {
    const controller = new AbortController();
    setText(null);
    setError(null);
    fetchDocumentText(documentId, controller.signal)
      .then(setText)
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load file");
      });
    return () => controller.abort();
  }, [documentId]);

  const segments = useMemo(
    () =>
      text == null
        ? []
        : text
            .split(SEGMENT_TERMINATOR)
            .map((seg) => seg.trim())
            .filter(Boolean),
    [text],
  );

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 px-4 py-2">
        <h2 className="text-sm font-semibold text-slate-100">
          File content
          {text != null && <span className="ml-2 text-xs font-normal text-slate-400">{segments.length} segments</span>}
        </h2>
        <div className="inline-flex rounded-lg bg-slate-800 p-0.5 text-xs" role="group" aria-label="Content view mode">
          {(["segments", "raw"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`rounded-md px-3 py-1 font-medium transition ${mode === m ? "bg-slate-100 text-slate-900" : "text-slate-300 hover:text-white"}`}
            >
              {m === "segments" ? "Line by line" : "Raw"}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-[70vh] min-h-0 flex-1 overflow-auto lg:max-h-none">
        {error ? (
          <p role="alert" className="m-4 rounded-lg bg-red-950 p-3 text-sm text-red-200">{error}</p>
        ) : text == null ? (
          <p className="flex items-center gap-2 p-6 text-sm text-slate-400">
            <SpinnerIcon width={16} height={16} /> Loading content…
          </p>
        ) : mode === "raw" ? (
          <pre className="whitespace-pre-wrap break-all p-4 font-mono text-xs leading-relaxed text-slate-100">{text}</pre>
        ) : (
          <ol className="py-3 font-mono text-xs leading-relaxed">
            {segments.map((seg, i) => {
              const idx = seg.indexOf(ELEMENT_SEPARATOR);
              const id = idx > 0 ? seg.slice(0, idx) : seg;
              const rest = idx > 0 ? seg.slice(idx) : "";
              return (
                <li key={i} className="flex gap-3 px-4 hover:bg-slate-800/60">
                  <span className="w-8 shrink-0 select-none text-right tabular-nums text-slate-500">{i + 1}</span>
                  <span className="min-w-0 break-all text-slate-200">
                    <span className="font-semibold text-teal-300">{id}</span>
                    {rest}
                    <span className="text-slate-500">{SEGMENT_TERMINATOR}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
