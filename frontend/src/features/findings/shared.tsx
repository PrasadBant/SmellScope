import React from "react";

export interface ScoreDimension {
  key: "data_quality" | "nids_suitability" | "shortcut_risk" | "evaluation_reliability";
  title: string;
  hint: string;
  inverted?: boolean;
}

export const SCORE_DIMENSIONS: ScoreDimension[] = [
  { key: "data_quality", title: "Data Quality", hint: "Higher = cleaner" },
  { key: "nids_suitability", title: "NIDS Suitability", hint: "Higher = more suitable" },
  { key: "shortcut_risk", title: "Shortcut & Leakage Risk", hint: "Higher = greater risk", inverted: true },
  { key: "evaluation_reliability", title: "Evaluation Reliability", hint: "Higher = more reliable" },
];

/** One scorecard. A dimension with no computed score is shown as "Not evaluated", never as a made-up number. */
export const ScoreCard: React.FC<{ dim: ScoreDimension; data?: any }> = ({ dim, data }) => {
  const score: number | undefined = typeof data?.score === "number" ? data.score : undefined;
  const label: string = data?.category?.label ?? (score === undefined ? "Not evaluated" : "");
  const color: string | undefined = data?.category?.color;
  return (
    <div
      data-testid={`score-${dim.key}`}
      className="p-3.5 rounded-lg border border-border bg-bg-card space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase font-bold text-txt-muted">{dim.title}</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-elevated px-2 py-0.5 text-[10px] font-semibold text-txt-secondary">
          {color && score !== undefined && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden />}
          {label}
        </span>
      </div>
      <div className="flex items-baseline justify-between">
        <div className={`text-2xl font-bold font-mono ${score === undefined ? "text-txt-muted" : "text-txt-primary"}`}>
          {score === undefined ? "—" : score.toFixed(1)}
        </div>
        <span className="text-[10px] text-txt-muted">{dim.hint}</span>
      </div>
      <p className="text-[11px] text-txt-muted line-clamp-2">
        {data?.summary ?? "Not computed for this run."}
      </p>
    </div>
  );
};
