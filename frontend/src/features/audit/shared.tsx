import React from "react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { METRIC_EXPLANATIONS, HeuristicKey } from "@/utils/explanations";

export type AuditSubStep = "4_HEURISTICS" | "5_BASELINE" | "6_SFI" | "7_GGI" | "8_LOGS";

/** The preregistered suspicion rule, shown as a checklist of the measured values (never a bare verdict). */
export const FlagChecklist: React.FC<{ sfi: any }> = ({ sfi }) => {
  const fc = sfi.flag_conditions ?? {};
  const na = sfi.sfi_top === null || sfi.sfi_top === undefined;
  const fmt = (v: number | null | undefined, d = 2) => (typeof v === "number" ? v.toFixed(d) : "N/A");
  const rows: { label: string; met: boolean | null; detail: string }[] = [
    { label: "Single-feature dominance is high (HDF ≥ 0.90)", met: na ? null : !!fc.hdf_high, detail: "" },
    { label: "Fragility exceeds the null (ΔSFI > 0)", met: na || sfi.delta == null ? null : sfi.delta > 0, detail: `ΔSFI = ${fmt(sfi.delta, 3)}` },
    { label: "The excess is statistically unusual (z ≥ 2.0)", met: na || sfi.z == null ? null : sfi.z >= 2, detail: `z = ${fmt(sfi.z)}` },
    {
      label: "The feature can plausibly be a shortcut (controllability category A or B)",
      met: na ? null : !!fc.category_eligible,
      detail: fc.category_c_needs_context ? "Category C: needs analyst context" : `Category ${sfi.categories?.[0] ?? "N/A"}`,
    },
  ];
  return (
    <Card data-testid="flag-checklist">
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">
          {na ? "Shortcut suspicion: not evaluated" : sfi.flag ? "Flagged as a shortcut suspect" : "Not flagged as a shortcut suspect"}
        </CardTitle>
        <CardDescription>
          A class is flagged only when every condition below holds (preregistered rule). A high HDF alone is a reason to look closer, not a verdict.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pb-4 pt-0">
        <ul className="space-y-1.5 text-xs">
          {rows.map((r) => (
            <li key={r.label} className="flex items-start gap-2">
              <span
                aria-label={r.met === null ? "not evaluated" : r.met ? "met" : "not met"}
                className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                  r.met === null ? "bg-bg-elevated text-txt-muted" : r.met ? "bg-status-success/20 text-status-success" : "bg-bg-elevated text-txt-muted"
                }`}
              >
                {r.met === null ? "–" : r.met ? "✓" : "✗"}
              </span>
              <span className="text-txt-secondary">
                {r.label}
                {r.detail && <span className="ml-2 font-mono text-txt-muted">{r.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
};

/** Partition metrics are read from the partition's own measured fields only; a missing value is "N/A", never another partition's number. */
export const fmtPct = (v: number | null | undefined) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "N/A");
export const fmtRoc = (v: number | null | undefined) => (typeof v === "number" ? v.toFixed(3) : "N/A");

export const getHeuristicColor = (val: number | null, heur: HeuristicKey) => {
  if (val === null || val === undefined) return "bg-bg-elevated/40 text-txt-muted border-border";
  const info = METRIC_EXPLANATIONS[heur];
  if (val >= info.threshold * 1.5) return "bg-rose-950/40 text-rose-300 border-rose-800/80";
  if (val >= info.threshold) return "bg-amber-950/40 text-amber-300 border-amber-800/80";
  return "bg-emerald-950/40 text-emerald-300 border-emerald-800/80";
};
