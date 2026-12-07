import React from "react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { cn } from "@/utils/cn";

export type ComparisonData = {
  scores?: {
    before: Record<string, any>;
    after: Record<string, any>;
    delta: Record<string, number>;
  };
  data_quality: {
    before: Record<string, any>;
    after: Record<string, any>;
    delta: Record<string, number>;
  };
  ml_benchmark: {
    before: Record<string, any>;
    after: Record<string, any>;
    delta: Record<string, number | null>;
    same_test_ids: boolean;
    split_hash: string;
    train_sizes: Record<string, number>;
  };
  test_integrity: {
    same_test_ids: boolean;
    evaluation_partition?: "validation" | "test";
    test_sample_count: number;
    split_hash: string;
    status: string;
  };
  view_lineage: {
    original_view_id: string;
    corrected_view_id: string;
    excluded_features: string[];
  };
  reaudit?: { performed: boolean; run_id?: string | null; classes_audited: number; runtime_seconds?: number | null };
  row_diff?: Record<string, number>;
  feature_diff?: {
    original_count: number;
    improved_count: number;
    features_retained: number;
    features_excluded: string[];
    features_transformed: string[];
  };
  applied_transformations?: {
    name: string;
    problem: string;
    action: string;
    affected_records: number;
    affected_features: string[];
    reason: string;
    impact_on_metric: string;
    negative_side_effect: string;
  }[];
  scientific_verdict?: {
    verdict_type: string;
    summary: string;
    scores_improved?: string[];
    scores_worsened?: string[];
    scores_unchanged?: string[];
    problems_corrected: string[];
    problems_remaining: string[];
    what_this_proves: string;
    what_this_does_not_prove: string;
  };
};

export const VERDICT_STYLE: Record<string, string> = {
  IMPROVED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  MIXED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  WORSENED: "border-red-500/40 bg-red-500/10 text-red-300",
  NO_MEASURABLE_CHANGE: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  NO_CHANGE: "border-slate-500/40 bg-slate-500/10 text-slate-300",
};

/**
 * Change between two measured values. The unit is explicit (never guessed from magnitude):
 * "points" = 0-100 score points, "pp" = percentage points of a 0-1 metric, "count" = whole numbers.
 * `good` is the direction that counts as an improvement; "neutral" colours nothing (e.g. row counts).
 */
export type DeltaUnit = "points" | "pp" | "count";
export const DeltaChip: React.FC<{ delta: number | null | undefined; unit: DeltaUnit; good?: "up" | "down" | "neutral" }> = ({ delta, unit, good = "up" }) => {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return <span className="text-txt-muted text-xs">—</span>;
  const text =
    unit === "pp" ? `${(delta * 100).toFixed(2)} pp` : unit === "points" ? delta.toFixed(1) : delta.toLocaleString();
  const isZero = Math.abs(delta) < (unit === "pp" ? 0.00005 : unit === "points" ? 0.05 : 0.5);
  const isGood = good === "up" ? delta > 0 : delta < 0;
  const tone = isZero || good === "neutral" ? "text-txt-muted" : isGood ? "text-emerald-400" : "text-red-400";
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-mono font-semibold", tone)}>
      {isZero ? <Minus className="h-3 w-3" /> : delta > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {isZero ? "0" : `${delta > 0 ? "+" : ""}${text}`}
    </span>
  );
};

export const pct = (v: number | null | undefined) => {
  if (v === null || v === undefined) return "—";
  return `${(v * 100).toFixed(2)}%`;
};

export const ML_METRICS = [
  { key: "accuracy", label: "Accuracy" },
  { key: "precision", label: "Precision" },
  { key: "recall", label: "Recall" },
  { key: "macro_f1", label: "Macro F1" },
  { key: "weighted_f1", label: "Weighted F1" },
];

export const DQ_METRICS = [
  { key: "total_rows", label: "Total Rows", good: "neutral" as const },
  { key: "total_columns", label: "Total Columns", good: "neutral" as const },
  { key: "missing_values", label: "Missing Values", good: "down" as const },
  { key: "infinite_values", label: "Infinite Values", good: "down" as const },
  { key: "duplicate_records", label: "Duplicate Records", good: "down" as const },
];
