export type RangePreset = "today" | "7d" | "30d" | "90d" | "all" | "custom";

export const PRESETS: { id: Exclude<RangePreset, "custom">; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "all", label: "All time" },
];

export function localDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function presetRange(preset: Exclude<RangePreset, "custom">): { date_from?: string; date_to?: string } {
  if (preset === "all") return {};
  const today = new Date();
  const days = { today: 0, "7d": 6, "30d": 29, "90d": 89 }[preset];
  const start = new Date(today);
  start.setDate(today.getDate() - days);
  return { date_from: localDate(start), date_to: localDate(today) };
}
