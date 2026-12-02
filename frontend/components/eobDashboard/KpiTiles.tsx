import type { EobOverview } from "@/lib/api";

const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);

function Tile({ label, value, note, accent }: { label: string; value: string; note?: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
        {accent && <span className={`size-2 rounded-full ${accent}`} />}
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
      {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

export function KpiTiles({ data }: { data: EobOverview }) {
  const t = data.totals;
  const share = (n: number) => (t.uploaded ? `${Math.round((n / t.uploaded) * 100)}% of uploaded` : undefined);
  const a = data.accuracy;
  const m = data.matching;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Uploaded"
          value={t.uploaded.toLocaleString()}
          accent="bg-[#84b9f3]"
          note={[t.processing && `${t.processing} processing`, t.failed && `${t.failed} failed`].filter(Boolean).join(" · ") || "EOB images"}
        />
        <Tile label="Extracted" value={t.extracted.toLocaleString()} accent="bg-[#338ced]" note={share(t.extracted)} />
        <Tile label="Validated" value={t.validated.toLocaleString()} accent="bg-[#1b64be]" note={share(t.validated)} />
        <Tile label="EOB matched" value={t.claim_matched.toLocaleString()} accent="bg-[#0e3d7e]" note={share(t.claim_matched)} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Field accuracy" value={pct(a.accuracy)} note={`${a.corrected_fields} of ${a.reviewed_fields} validated fields corrected`} />
        <Tile label="Average field confidence" value={pct(a.average_confidence)} note={a.low_confidence_rate != null ? `${pct(a.low_confidence_rate)} flagged low` : undefined} />
        <Tile
          label="Auto-match precision"
          value={pct(m.auto_precision)}
          note={m.auto_decisions ? `${m.auto_overridden} of ${m.auto_decisions} auto-matches overridden` : "No auto-matches yet"}
        />
        <Tile
          label="Claims matched"
          value={(m.auto_matched + m.confirmed).toLocaleString()}
          note={`of ${data.claims_extracted.toLocaleString()} extracted claim${data.claims_extracted === 1 ? "" : "s"}`}
        />
      </div>
    </div>
  );
}
