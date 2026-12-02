"use client";

import { useMemo, useState, type ReactNode } from "react";

import type { EobOverview } from "@/lib/api";
import { useElementWidth } from "@/lib/useElementWidth";

type Bucket = EobOverview["timeline"][number];

const pct = (v: number | null | undefined, digits = 0) => (v == null ? "—" : `${(v * 100).toFixed(digits)}%`);

function parseDay(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function shortDate(value: string): string {
  return parseDay(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function fillTimeline(timeline: Bucket[], bucket: "day" | "week", from?: string, to?: string): Bucket[] {
  if (timeline.length === 0 && !(from && to)) return [];
  const step = bucket === "week" ? 7 : 1;
  const align = (d: Date) => {
    if (bucket !== "week") return d;
    const copy = new Date(d);
    copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
    return copy;
  };
  const known = new Map(timeline.map((b) => [b.start, b]));
  const first = align(parseDay(from ?? timeline[0].start));
  const last = align(parseDay(to ?? timeline[timeline.length - 1].start));
  const out: Bucket[] = [];
  for (let d = new Date(first); d <= last && out.length < 400; d.setDate(d.getDate() + step)) {
    const key = dayKey(d);
    out.push(
      known.get(key) ?? { start: key, uploaded_only: 0, extracted: 0, validated: 0, claim_matched: 0, accuracy: null, reviewed_fields: 0 },
    );
  }
  return out;
}

export function ChartCard({
  title,
  subtitle,
  children,
  table,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  table?: { headers: string[]; rows: (string | number)[][] };
}) {
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {subtitle && <p className="mb-3 text-xs text-slate-500">{subtitle}</p>}
      <div className="min-w-0 flex-1">{children}</div>
      {table && table.rows.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-medium text-slate-500 hover:text-slate-700">Show data table</summary>
          <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  {table.headers.map((h) => (
                    <th key={h} className="px-2 py-1 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums text-slate-700">
                {table.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j} className="px-2 py-1">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

function EmptyChart({ children }: { children: ReactNode }) {
  return <div className="flex h-48 items-center justify-center rounded-lg bg-slate-50 text-center text-xs text-slate-500">{children}</div>;
}

function Tooltip({ x, y, width, lines, chartWidth }: { x: number; y: number; width: number; lines: [string, string][]; chartWidth: number }) {
  const height = 12 + lines.length * 16;
  const left = Math.min(Math.max(4, x + 10), chartWidth - width - 4);
  return (
    <g transform={`translate(${left},${y})`} pointerEvents="none">
      <rect width={width} height={height} rx={6} className="fill-slate-900/95" />
      {lines.map(([value, label], i) => (
        <text key={i} x={10} y={20 + i * 16} className="text-[11px]">
          <tspan className="fill-white font-semibold">{value}</tspan>
          <tspan dx={6} className="fill-slate-300">{label}</tspan>
        </text>
      ))}
    </g>
  );
}

const MARGIN = { top: 12, right: 16, bottom: 26, left: 40 };

function xLabelIndexes(count: number, width: number): Set<number> {
  const max = Math.max(2, Math.floor(width / 70));
  if (count <= max) return new Set(Array.from({ length: count }, (_, i) => i));
  const step = Math.ceil(count / max);
  const set = new Set<number>();
  for (let i = 0; i < count; i += step) set.add(i);
  set.add(count - 1);
  return set;
}

export function AccuracyLineChart({ buckets }: { buckets: Bucket[] }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 220;
  const values = buckets.map((b) => b.accuracy).filter((v): v is number => v != null);
  if (values.length === 0) {
    return (
      <div ref={ref}>
        <EmptyChart>No validated EOBs in this range yet. Accuracy is measured once a reviewer validates the fields.</EmptyChart>
      </div>
    );
  }
  const yMin = Math.max(0, Math.floor((Math.min(...values) * 100 - 5) / 10) * 10);
  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const band = plotW / Math.max(1, buckets.length);
  const x = (i: number) => MARGIN.left + band * i + band / 2;
  const y = (v: number) => MARGIN.top + plotH - ((v * 100 - yMin) / (100 - yMin)) * plotH;
  const span = 100 - yMin;
  const tickStep = span <= 10 ? 2 : span <= 20 ? 5 : span <= 50 ? 10 : 25;
  const ticks = Array.from({ length: Math.floor(span / tickStep) + 1 }, (_, i) => yMin + tickStep * i);

  const segments: string[] = [];
  let current = "";
  buckets.forEach((b, i) => {
    if (b.accuracy == null) {
      if (current) segments.push(current);
      current = "";
      return;
    }
    current += `${current ? "L" : "M"}${x(i)},${y(b.accuracy)}`;
  });
  if (current) segments.push(current);
  const labels = xLabelIndexes(buckets.length, plotW);
  const hovered = hover != null ? buckets[hover] : null;

  return (
    <div ref={ref}>
      <svg width={width} height={height} role="img" aria-label="Field accuracy over time" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t / 100)} y2={y(t / 100)} className="stroke-slate-200" strokeWidth={1} />
            <text x={MARGIN.left - 6} y={y(t / 100) + 4} textAnchor="end" className="fill-slate-500 text-[10px] tabular-nums">
              {Math.round(t)}%
            </text>
          </g>
        ))}
        {buckets.map((b, i) =>
          labels.has(i) ? (
            <text key={b.start} x={x(i)} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">
              {shortDate(b.start)}
            </text>
          ) : null,
        )}
        {hovered && <line x1={x(hover!)} x2={x(hover!)} y1={MARGIN.top} y2={MARGIN.top + plotH} className="stroke-slate-400" strokeWidth={1} />}
        {segments.map((d, i) => (
          <path key={i} d={d} fill="none" className="stroke-[#257de0]" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {buckets.map((b, i) =>
          b.accuracy != null ? (
            <circle key={b.start} cx={x(i)} cy={y(b.accuracy)} r={hover === i ? 5 : 4} className="fill-[#257de0] stroke-white" strokeWidth={2} />
          ) : null,
        )}
        {buckets.map((b, i) => (
          <rect
            key={`hit-${b.start}`}
            x={MARGIN.left + band * i}
            y={MARGIN.top}
            width={band}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
          />
        ))}
        {hovered && (
          <Tooltip
            x={x(hover!)}
            y={MARGIN.top}
            width={170}
            chartWidth={width}
            lines={[
              [shortDate(hovered.start), "period"],
              [pct(hovered.accuracy, 1), "field accuracy"],
              [String(hovered.reviewed_fields), "fields reviewed"],
            ]}
          />
        )}
      </svg>
    </div>
  );
}

export const STAGE_SERIES = [
  { key: "uploaded_only", label: "Uploaded", fill: "fill-[#84b9f3]", swatch: "bg-[#84b9f3]" },
  { key: "extracted", label: "Extracted", fill: "fill-[#338ced]", swatch: "bg-[#338ced]" },
  { key: "validated", label: "Validated", fill: "fill-[#1b64be]", swatch: "bg-[#1b64be]" },
  { key: "claim_matched", label: "EOB matched", fill: "fill-[#0e3d7e]", swatch: "bg-[#0e3d7e]" },
] as const;

function topRoundedPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function niceMax(value: number) {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * magnitude * 4 >= value) ?? 10;
  return step * magnitude * 4;
}

export function StageColumns({ buckets }: { buckets: Bucket[] }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 220;
  const totals = buckets.map((b) => STAGE_SERIES.reduce((sum, s) => sum + b[s.key], 0));
  const max = niceMax(Math.max(0, ...totals));
  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const band = plotW / Math.max(1, buckets.length);
  const barW = Math.max(2, Math.min(24, band * 0.6));
  const y = (v: number) => MARGIN.top + plotH - (v / max) * plotH;
  const ticks = [0, max / 4, max / 2, (max * 3) / 4, max];
  const labels = xLabelIndexes(buckets.length, plotW);
  const stackOrder = [...STAGE_SERIES].reverse();
  const hovered = hover != null ? buckets[hover] : null;

  if (totals.every((t) => t === 0)) {
    return (
      <div ref={ref}>
        <EmptyChart>No EOBs uploaded in this range.</EmptyChart>
      </div>
    );
  }

  return (
    <div ref={ref}>
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Legend">
        {STAGE_SERIES.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5">
            <span className={`size-2.5 rounded-sm ${s.swatch}`} /> {s.label}
          </li>
        ))}
      </ul>
      <svg width={width} height={height} role="img" aria-label="EOB documents by current stage over time" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} className="stroke-slate-200" strokeWidth={1} />
            <text x={MARGIN.left - 6} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[10px] tabular-nums">
              {Number.isInteger(t) ? t : t.toFixed(1)}
            </text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const cx = MARGIN.left + band * i + band / 2;
          let base = 0;
          const top = stackOrder.filter((s) => b[s.key] > 0).at(-1)?.key;
          return (
            <g key={b.start} opacity={hover == null || hover === i ? 1 : 0.55}>
              {stackOrder.map((s) => {
                const value = b[s.key];
                if (value <= 0) return null;
                const y0 = y(base + value);
                const h = Math.max(1, y(base) - y0 - (base > 0 ? 2 : 0));
                base += value;
                return s.key === top ? (
                  <path key={s.key} d={topRoundedPath(cx - barW / 2, y0, barW, h, 4)} className={s.fill} />
                ) : (
                  <rect key={s.key} x={cx - barW / 2} y={y0} width={barW} height={h} className={s.fill} />
                );
              })}
              {labels.has(i) && (
                <text x={cx} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">
                  {shortDate(b.start)}
                </text>
              )}
              <rect x={MARGIN.left + band * i} y={MARGIN.top} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
            </g>
          );
        })}
        {hovered && (
          <Tooltip
            x={MARGIN.left + band * hover! + band / 2}
            y={MARGIN.top}
            width={160}
            chartWidth={width}
            lines={[
              [shortDate(hovered.start), "period"],
              ...STAGE_SERIES.map((s) => [String(hovered[s.key]), s.label] as [string, string]),
            ]}
          />
        )}
      </svg>
    </div>
  );
}

export const OUTCOME_SERIES = [
  { key: "auto_matched", label: "Auto-confirmed", fill: "fill-[#257de0]", swatch: "bg-[#257de0]", ink: "fill-white" },
  { key: "confirmed", label: "Confirmed by reviewer", fill: "fill-[#f47230]", swatch: "bg-[#f47230]", ink: "fill-slate-950" },
  { key: "no_match", label: "Marked no match", fill: "fill-[#00b894]", swatch: "bg-[#00b894]", ink: "fill-slate-950" },
  { key: "needs_review", label: "Needs review", fill: "fill-[#f2a600]", swatch: "bg-[#f2a600]", ink: "fill-slate-950" },
  { key: "unmatched", label: "Unmatched", fill: "fill-[#ee7fac]", swatch: "bg-[#ee7fac]", ink: "fill-slate-950" },
] as const;

export function MatchOutcomeBar({ matching }: { matching: EobOverview["matching"] }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const total = matching.claims;
  const parts = OUTCOME_SERIES.map((s) => ({ ...s, value: matching[s.key] })).filter((p) => p.value > 0);
  const gaps = Math.max(0, parts.length - 1) * 2;
  let cursor = 0;
  const blocks = parts.map((p) => {
    const w = total ? ((width - gaps) * p.value) / total : 0;
    const block = { ...p, x: cursor, w };
    cursor += w + 2;
    return block;
  });

  return (
    <div ref={ref}>
      {total === 0 ? (
        <EmptyChart>No matched claims yet. Matching runs after an EOB&apos;s fields are validated.</EmptyChart>
      ) : (
        <>
          <svg width={width} height={28} role="img" aria-label={`Claim match outcomes for ${total} claims`}>
            {blocks.map((b) => {
              const share = `${Math.round((b.value / total) * 100)}%`;
              const fits = b.w >= share.length * 7 + 14;
              return (
                <g key={b.key}>
                  <title>{`${b.label}: ${b.value} of ${total} (${share})`}</title>
                  <rect x={b.x} y={0} width={b.w} height={28} rx={4} className={b.fill} />
                  {fits && (
                    <text x={b.x + 8} y={18} className={`text-[11px] font-semibold ${b.ink}`}>
                      {share}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <ul className="mt-3 grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
            {OUTCOME_SERIES.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span className={`size-2.5 rounded-sm ${s.swatch}`} />
                <span className="flex-1">{s.label}</span>
                <span className="tabular-nums font-medium text-slate-900">{matching[s.key]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const FIELD_LABELS: Record<string, string> = {
  payment_date: "Payment date",
  payment_reference: "Payment reference",
  claim_id: "Claim ID",
  patient_id: "Patient / member ID",
  patient_name: "Patient name",
  provider_name: "Provider",
  provider_npi: "Provider NPI",
  date_of_service_from: "Service from",
  date_of_service_to: "Service to",
  service_code: "Service code",
  modifier: "Modifier",
  units: "Units",
  billed_amount: "Billed",
  allowed_amount: "Allowed",
  paid_amount: "Paid",
  patient_responsibility: "Patient owes",
  remark_codes: "Remark codes",
  code: "Legend code",
  description: "Legend description",
};

export const fieldLabel = (f: string) =>
  f.startsWith("line.") ? `Line ${(FIELD_LABELS[f.slice(5)] ?? f.slice(5)).toLowerCase()}` : (FIELD_LABELS[f] ?? f);

export function FieldAccuracyList({ rows }: { rows: EobOverview["accuracy"]["by_field"] }) {
  const [all, setAll] = useState(false);
  const shown = useMemo(() => (all ? rows : rows.slice(0, 8)), [rows, all]);
  if (rows.length === 0) return <EmptyChart>No validated fields in this range yet.</EmptyChart>;
  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {shown.map((r) => (
          <li key={r.field} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 text-xs sm:grid-cols-[8rem_1fr_auto] sm:gap-3" title={`${r.corrected} of ${r.reviewed} corrected by reviewers`}>
            <span className="truncate text-slate-600">{fieldLabel(r.field)}</span>
            <progress
              value={(r.accuracy ?? 0) * 100}
              max={100}
              aria-label={`${fieldLabel(r.field)} accuracy`}
              className="block h-2 w-full appearance-none overflow-hidden rounded-full bg-[#cce3fd] [&::-webkit-progress-bar]:bg-[#cce3fd] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[#257de0] [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-[#257de0]"
            />
            <span className="w-20 text-right tabular-nums text-slate-900 sm:w-24">
              <span className="font-semibold">{pct(r.accuracy)}</span>
              <span className="text-slate-500"> · {r.corrected}/{r.reviewed}</span>
            </span>
          </li>
        ))}
      </ul>
      {rows.length > 8 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-medium text-teal-700 hover:underline">
          {all ? "Show fewer" : `Show all ${rows.length} fields`}
        </button>
      )}
    </div>
  );
}
