"use client";

import { useEffect, useMemo, useState } from "react";

import type { EobField, EobReviewDetail, EobReviewUpdate } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { AlertIcon, CheckIcon, SpinnerIcon } from "@/components/ui/Icons";

import { confidenceTone, percent } from "./confidence";

const LABELS: Record<string, string> = {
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
  code: "Code",
  description: "Description",
};

const SOURCE_LABEL: Record<string, string> = {
  ocr: "located from the OCR lines the model cited",
  ocr_search: "located by searching the OCR text",
  model: "approximate location estimated by the model",
};

function display(field: EobField, value: EobField["value"]): string {
  if (value == null) return "";
  if (field.type === "amount" && typeof value === "number") return value.toFixed(2);
  return String(value);
}

interface Props {
  detail: EobReviewDetail;
  saving: boolean;
  error: string | null;
  activePath: string | null;
  onActivate: (path: string | null) => void;
  onSave: (update: EobReviewUpdate) => Promise<unknown>;
  focusClaim?: number | null;
}

interface FieldRowProps {
  field: EobField;
  draft: string;
  verified: boolean;
  active: boolean;
  threshold: number;
  onChange: (value: string) => void;
  onToggleVerified: () => void;
  onActivate: (path: string | null) => void;
}

function FieldRow({ field, draft, verified, active, threshold, onChange, onToggleVerified, onActivate }: FieldRowProps) {
  const originalText = display(field, field.original);
  const edited = draft !== originalText;
  const tone = confidenceTone(field.confidence, threshold);
  const attention = field.low_confidence && !edited && !verified;
  const tooltip = [
    `Confidence ${percent(field.confidence)}`,
    `model ${percent(field.model_confidence)}`,
    `OCR ${percent(field.ocr_confidence)}`,
    field.box ? SOURCE_LABEL[field.source ?? ""] ?? "located" : "location not found",
    ...field.issues,
  ].join(" · ");
  const id = `field-${field.path}`;

  return (
    <div
      onMouseEnter={() => onActivate(field.path)}
      onMouseLeave={() => onActivate(null)}
      className={`rounded-lg p-2 transition ${active ? "bg-indigo-50 ring-1 ring-indigo-300" : "hover:bg-slate-50"}`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="truncate text-xs font-medium text-slate-600">
          {LABELS[field.field] ?? field.field}
        </label>
        <span className="flex shrink-0 items-center gap-1">
          {edited && (
            <button
              type="button"
              onClick={() => onChange(originalText)}
              title={`Extracted value: ${originalText || "(empty)"}. Click to revert.`}
              className="rounded px-1.5 py-1 text-[10px] font-semibold uppercase sm:py-0 tracking-wide text-indigo-700 hover:bg-indigo-100"
            >
              edited · revert
            </button>
          )}
          <span title={tooltip} className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ring-1 ring-inset ${tone.pill}`}>
            {percent(field.confidence)}
          </span>
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          value={draft}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => onActivate(field.path)}
          onBlur={() => onActivate(null)}
          inputMode={field.type === "text" ? "text" : "decimal"}
          placeholder="—"
          className={`block w-full min-w-0 scroll-mt-[50vh] scroll-mb-24 rounded-md border px-2 py-1.5 text-sm lg:scroll-mt-0 text-slate-900 focus:outline-none focus:ring-2 ${
            edited
              ? "border-indigo-400 bg-indigo-50/40 focus:ring-indigo-500/30"
              : attention
                ? "border-amber-400 bg-amber-50/40 focus:ring-amber-500/30"
                : "border-slate-300 focus:border-teal-500 focus:ring-teal-500/30"
          }`}
        />
        <button
          type="button"
          onClick={onToggleVerified}
          aria-pressed={verified}
          title={verified ? "Marked as checked by a reviewer" : "Mark this value as checked"}
          className={`shrink-0 rounded-md p-2 ring-1 sm:p-1.5 ring-inset transition ${
            verified ? "bg-emerald-600 text-white ring-emerald-600" : "text-slate-400 ring-slate-300 hover:text-emerald-700"
          }`}
        >
          <CheckIcon width={14} height={14} />
        </button>
      </div>
      {field.issues.length > 0 && !verified && (
        <p className="mt-1 flex items-start gap-1 text-[11px] font-medium text-amber-800">
          <AlertIcon width={11} height={11} className="mt-0.5 shrink-0" />
          {field.issues.join(" · ")}
        </p>
      )}
    </div>
  );
}

export function EobFieldEditor({ detail, saving, error, activePath, onActivate, onSave, focusClaim = null }: Props) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState<Set<string>>(new Set());
  const [attentionOnly, setAttentionOnly] = useState(false);

  useEffect(() => {
    setDrafts(Object.fromEntries(detail.fields.map((f) => [f.path, display(f, f.value)])));
    setVerified(new Set(detail.fields.filter((f) => f.verified).map((f) => f.path)));
  }, [detail]);

  useEffect(() => {
    if (focusClaim == null) return;
    document.getElementById(`eob-claim-${focusClaim}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focusClaim, detail.extraction_task_id]);

  const savedDrafts = useMemo(() => Object.fromEntries(detail.fields.map((f) => [f.path, display(f, f.value)])), [detail]);
  const dirty =
    detail.fields.some((f) => (drafts[f.path] ?? "") !== savedDrafts[f.path]) ||
    detail.fields.some((f) => verified.has(f.path) !== f.verified);

  const sections = useMemo(() => {
    const groups: { key: string; title: string; fields: EobField[] }[] = [];
    for (const field of detail.fields) {
      const key = field.index == null ? field.section : `${field.section}-${field.index}`;
      let group = groups.find((g) => g.key === key);
      if (!group) {
        const title =
          field.section === "payment_info"
            ? "Payment"
            : field.section === "claims"
              ? `Claim ${(field.index ?? 0) + 1}`
              : `Remark code ${(field.index ?? 0) + 1}`;
        group = { key, title, fields: [] };
        groups.push(group);
      }
      group.fields.push(field);
    }
    return groups;
  }, [detail]);

  const needsAttention = (f: EobField) =>
    f.low_confidence && (drafts[f.path] ?? "") === display(f, f.original) && !verified.has(f.path);
  const attentionCount = detail.fields.filter(needsAttention).length;
  const editedCount = detail.fields.filter((f) => (drafts[f.path] ?? "") !== display(f, f.original)).length;

  const submit = (approve: boolean, markAll = false) => {
    const corrections: Record<string, string | null> = {};
    for (const f of detail.fields) {
      const draft = drafts[f.path] ?? "";
      if (draft !== display(f, f.original)) corrections[f.path] = draft.trim() === "" ? null : draft;
    }
    const checked = markAll ? detail.fields.filter((f) => (drafts[f.path] ?? "") !== "").map((f) => f.path) : [...verified];
    if (markAll) setVerified(new Set(checked));
    return onSave({ corrections, verified: checked, approve });
  };

  const allChecked = detail.fields.every((f) => (drafts[f.path] ?? "") === "" || verified.has(f.path));

  const claimTitle = (fields: EobField[]) => {
    const name = fields.find((f) => f.field === "patient_name");
    return name ? drafts[name.path] : "";
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Extracted fields</h3>
        {detail.approved ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
            <CheckIcon width={12} height={12} /> Validated {detail.approved_at && `· ${formatDateTime(detail.approved_at)}`}
          </span>
        ) : (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/30">
            Awaiting validation
          </span>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Hover, tap or focus a field to see where it came from on the image. {detail.summary.total} fields ·{" "}
        {detail.summary.located} located · confidence below {percent(detail.confidence_threshold)} is flagged.
        {!detail.ocr.available && <> OCR unavailable ({detail.ocr.reason}); locations are model estimates.</>}
      </p>

      {detail.extraction_review_required && !detail.approved && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <AlertIcon width={16} height={16} className="mt-0.5 shrink-0" />
          {detail.extraction_review_reason}. Please check the flagged fields carefully before validating.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-medium ${attentionCount ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}`}>
          {attentionCount ? `${attentionCount} need attention` : "Nothing flagged"}
        </span>
        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800">{editedCount} edited</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{verified.size} checked</span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-slate-600">
          <input type="checkbox" checked={attentionOnly} onChange={(e) => setAttentionOnly(e.target.checked)} className="size-3.5 accent-amber-600" />
          Only fields needing attention
        </label>
      </div>

      <div className="space-y-3">
        {sections.map((group) => {
          const visible = attentionOnly ? group.fields.filter(needsAttention) : group.fields;
          if (visible.length === 0) return null;
          const subtitle = group.key.startsWith("claims") ? claimTitle(group.fields) : "";
          return (
            <fieldset
              key={group.key}
              id={group.key.startsWith("claims-") ? `eob-claim-${group.key.slice(7)}` : undefined}
              className={`scroll-mt-[50vh] rounded-xl border p-2 lg:scroll-mt-4 ${
                group.key === `claims-${focusClaim}` ? "border-indigo-400 ring-2 ring-indigo-200" : "border-slate-200"
              }`}
            >
              <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {group.title}
                {subtitle && <span className="ml-1 normal-case tracking-normal text-slate-700">· {subtitle}</span>}
              </legend>
              <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">
                {visible.map((field) => (
                  <FieldRow
                    key={field.path}
                    field={field}
                    draft={drafts[field.path] ?? ""}
                    verified={verified.has(field.path)}
                    active={activePath === field.path}
                    threshold={detail.confidence_threshold}
                    onActivate={onActivate}
                    onChange={(value) => setDrafts((prev) => ({ ...prev, [field.path]: value }))}
                    onToggleVerified={() =>
                      setVerified((prev) => {
                        const next = new Set(prev);
                        if (next.has(field.path)) next.delete(field.path);
                        else next.add(field.path);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
            </fieldset>
          );
        })}
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-5 sm:px-5">
        <span className="mr-auto text-xs text-slate-500">{dirty ? "Unsaved changes" : detail.updated_at ? `Saved ${formatDateTime(detail.updated_at)}` : "No changes yet"}</span>
        <button
          type="button"
          onClick={() => submit(false)}
          disabled={!dirty || saving}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-50"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => submit(true)}
          disabled={saving || (detail.approved && !dirty)}
          title={detail.approved ? "Save the changes and re-run claim matching" : "Save and validate the extraction; claim matching then runs with these values"}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
        >
          {saving ? <SpinnerIcon width={14} height={14} /> : <CheckIcon width={14} height={14} />}
          {detail.approved ? "Save & re-match" : "Save & validate"}
        </button>
        {!(detail.approved && allChecked && !dirty) && (
          <button
            type="button"
            onClick={() => submit(true, true)}
            disabled={saving}
            title="Mark every field as checked, save any edits and validate the extraction in one step"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? <SpinnerIcon width={14} height={14} /> : <CheckIcon width={14} height={14} />}
            Validate all fields
          </button>
        )}
      </div>
    </section>
  );
}
