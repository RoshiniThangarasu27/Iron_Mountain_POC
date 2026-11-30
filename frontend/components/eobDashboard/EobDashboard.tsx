"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getEobFiles, getEobOverview, type EobFileRow, type EobOverview } from "@/lib/api";
import { presetRange, type RangePreset } from "@/lib/dateRange";
import { RefreshIcon } from "@/components/ui/Icons";
import { ErrorState } from "@/components/ui/States";

import { AccuracyLineChart, ChartCard, FieldAccuracyList, MatchOutcomeBar, OUTCOME_SERIES, STAGE_SERIES, StageColumns, fieldLabel, fillTimeline, shortDate } from "./charts";
import { DateRangeFilter } from "./DateRangeFilter";
import { KpiTiles } from "./KpiTiles";
import { EobFilesTable } from "./EobFilesTable";

const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);

export function EobDashboard() {
  const [preset, setPreset] = useState<RangePreset>("30d");
  const [range, setRange] = useState(() => presetRange("30d"));
  const [overview, setOverview] = useState<EobOverview | null>(null);
  const [files, setFiles] = useState<EobFileRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    try {
      const [o, f] = await Promise.all([getEobOverview(range, controller.signal), getEobFiles(range, controller.signal)]);
      setOverview(o);
      setFiles(f.items);
      setError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Could not load the dashboard");
    } finally {
      if (controllerRef.current === controller) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const busy = (overview?.totals.processing ?? 0) > 0;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 4000);
    return () => clearInterval(timer);
  }, [busy, load]);

  const timeline = overview ? fillTimeline(overview.timeline, overview.bucket, range.date_from, range.date_to) : [];
  const per = overview?.bucket === "week" ? "week" : "day";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DateRangeFilter
          preset={preset}
          from={range.date_from ?? ""}
          to={range.date_to ?? ""}
          onPreset={(p) => {
            setPreset(p);
            setRange(presetRange(p));
          }}
          onCustom={(from, to) => {
            setPreset("custom");
            setRange({ date_from: from || undefined, date_to: to || undefined });
          }}
        />
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-white"
        >
          <RefreshIcon width={16} height={16} className={loading || busy ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {!overview && loading && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200/60" />)}
        </div>
      )}

      {overview && (
        <div className={`space-y-5 transition-opacity ${loading ? "opacity-60" : ""}`}>
          <KpiTiles data={overview} />

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Field extraction accuracy"
              subtitle={`Share of validated fields reviewers did not need to correct, per ${per} of upload`}
              table={{
                headers: ["Period", "Accuracy", "Fields reviewed"],
                rows: timeline.filter((b) => b.reviewed_fields).map((b) => [shortDate(b.start), pct(b.accuracy), b.reviewed_fields]),
              }}
            >
              <AccuracyLineChart buckets={timeline} />
            </ChartCard>
            <ChartCard
              title="EOBs by status"
              subtitle={`Current status of documents uploaded each ${per}`}
              table={{
                headers: ["Period", ...STAGE_SERIES.map((s) => s.label)],
                rows: timeline.map((b) => [shortDate(b.start), ...STAGE_SERIES.map((s) => b[s.key])]),
              }}
            >
              <StageColumns buckets={timeline} />
            </ChartCard>
            <ChartCard
              title="Accuracy by field"
              subtitle="Lowest first: fields reviewers corrected most often"
              table={{
                headers: ["Field", "Accuracy", "Corrected", "Reviewed"],
                rows: overview.accuracy.by_field.map((f) => [fieldLabel(f.field), pct(f.accuracy), f.corrected, f.reviewed]),
              }}
            >
              <FieldAccuracyList rows={overview.accuracy.by_field} />
            </ChartCard>
            <ChartCard
              title="Claim match outcomes"
              subtitle={`${overview.matching.claims} claim line${overview.matching.claims === 1 ? "" : "s"} on validated EOBs`}
              table={{
                headers: ["Outcome", "Claims"],
                rows: OUTCOME_SERIES.map((s) => [s.label, overview.matching[s.key]]),
              }}
            >
              <MatchOutcomeBar matching={overview.matching} />
            </ChartCard>
          </div>

          {files && <EobFilesTable rows={files} onDeleted={() => void load()} />}
        </div>
      )}
    </div>
  );
}
