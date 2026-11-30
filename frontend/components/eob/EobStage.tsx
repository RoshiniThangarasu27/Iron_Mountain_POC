import type { EobStage, ExtractionStatus } from "@/lib/api";
import { CheckIcon } from "@/components/ui/Icons";

export const STAGES: { id: EobStage; label: string }[] = [
  { id: "uploaded", label: "Uploaded" },
  { id: "extracted", label: "Extracted" },
  { id: "validated", label: "Validated" },
  { id: "claim_matched", label: "Claim Matched" },
];

const STYLE: Record<EobStage, string> = {
  uploaded: "bg-slate-100 text-slate-700 ring-slate-500/20",
  extracted: "bg-sky-50 text-sky-700 ring-sky-600/20",
  validated: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
  claim_matched: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
};

const HINT: Record<EobStage, string> = {
  uploaded: "Stored; extraction has not finished yet",
  extracted: "Fields extracted; waiting for a reviewer to validate them",
  validated: "Fields validated; claims are being matched or need review",
  claim_matched: "Every claim on this EOB is matched to an 837 claim or resolved by a reviewer",
};

export function EobStageBadge({ stage }: { stage: EobStage | null }) {
  if (!stage) return null;
  const label = STAGES.find((s) => s.id === stage)?.label;
  return (
    <span title={HINT[stage]} className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${STYLE[stage]}`}>
      {label}
    </span>
  );
}

export function EobStageStepper({ stage, extraction }: { stage: EobStage | null; extraction: ExtractionStatus | null }) {
  const current = STAGES.findIndex((s) => s.id === stage);
  const failed = extraction?.state === "failed";
  return (
    <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Document status">
      {STAGES.map((s, i) => {
        const done = i < current || (i === current && s.id === "claim_matched");
        const isCurrent = i === current && !done;
        return (
          <li key={s.id} className="flex items-center gap-1" aria-current={isCurrent ? "step" : undefined} title={HINT[s.id]}>
            {i > 0 && <span className={`h-px w-4 ${i <= current ? "bg-emerald-400" : "bg-slate-300"}`} aria-hidden />}
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ring-inset ${
                done
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                  : isCurrent
                    ? failed && s.id === "uploaded"
                      ? "bg-red-50 text-red-700 ring-red-600/20"
                      : "bg-indigo-600 text-white ring-indigo-600"
                    : "bg-white text-slate-400 ring-slate-200"
              }`}
            >
              {done && <CheckIcon width={11} height={11} />}
              {s.label}
              {isCurrent && failed && s.id === "uploaded" && " · extraction failed"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
