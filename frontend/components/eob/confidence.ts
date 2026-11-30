export function confidenceTone(confidence: number | null, threshold: number) {
  if (confidence == null) return { pill: "bg-slate-100 text-slate-600 ring-slate-500/20", box: "fill-slate-400/15 stroke-slate-500" };
  if (confidence >= 0.9) return { pill: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", box: "fill-emerald-400/15 stroke-emerald-500" };
  if (confidence >= threshold) return { pill: "bg-amber-50 text-amber-800 ring-amber-600/30", box: "fill-amber-400/20 stroke-amber-500" };
  return { pill: "bg-red-50 text-red-700 ring-red-600/20", box: "fill-red-400/20 stroke-red-500" };
}

export const percent = (value: number | null | undefined) => (value == null ? "n/a" : `${Math.round(value * 100)}%`);
