"use client";

import { PRESETS, type RangePreset } from "@/lib/dateRange";

interface Props {
  preset: RangePreset;
  from: string;
  to: string;
  onPreset: (preset: Exclude<RangePreset, "custom">) => void;
  onCustom: (from: string, to: string) => void;
}

export function DateRangeFilter({ preset, from, to, onPreset, onCustom }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1" role="group" aria-label="Upload date range">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPreset(p.id)}
            aria-pressed={preset === p.id}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              preset === p.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs ring-1 ring-inset ${preset === "custom" ? "bg-white ring-slate-900" : "ring-slate-300"}`}>
        <label className="text-slate-500" htmlFor="range-from">From</label>
        <input
          id="range-from"
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => onCustom(e.target.value, to)}
          className="rounded border-0 bg-transparent p-0.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
        />
        <label className="text-slate-500" htmlFor="range-to">to</label>
        <input
          id="range-to"
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => onCustom(from, e.target.value)}
          className="rounded border-0 bg-transparent p-0.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
        />
      </div>
    </div>
  );
}
