import React from "react";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { cn } from "@/utils/cn";
import type { Rec } from "./types";

const SEVERITY_STYLES: Record<string, string> = {
  HIGH: "bg-red-500/20 text-red-400 border-red-500/30",
  MEDIUM: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  LOW: "bg-slate-500/20 text-slate-400 border-slate-500/30",
};

const RSM_STYLES: Record<string, string> = {
  SAFE: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  WARN: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  REVIEW: "bg-blue-500/20 text-blue-400 border-blue-500/30",
};

interface RecommendationCardProps {
  rec: Rec;
  isSelected: boolean;
  isExpanded: boolean;
  onToggleSelect: (id: string) => void;
  onToggleExpand: (id: string) => void;
}

/** One recommendation: what was detected, why it matters, the suggested fix, and collapsible advanced evidence. */
export const RecommendationCard: React.FC<RecommendationCardProps> = ({ rec, isSelected, isExpanded, onToggleSelect, onToggleExpand }) => (
    <div
        className={cn(
        "rounded-xl border transition-all duration-150",
        isSelected
          ? "border-accent-primary/60 bg-accent-primary/5"
          : "border-border bg-bg-card"
      )}
    >
      <div className="p-4">
        <div className="flex items-start gap-3">
          {/* Checkbox */}
          <input
            type="checkbox"
            checked={isSelected}
            aria-label={`Select recommendation: ${rec.problem_name}`}
            onChange={() => onToggleSelect(rec.id)}
            className="mt-0.5 h-4 w-4 rounded border-border bg-bg-elevated accent-accent-primary cursor-pointer"
          />

          <div className="flex-1 min-w-0 space-y-2">
            {/* Top Row */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-txt-primary">{rec.problem_name}</span>
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                  SEVERITY_STYLES[rec.severity] || SEVERITY_STYLES.LOW
                )}
              >
                {rec.severity}
              </span>
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium",
                  RSM_STYLES[rec.rsm_tier] || RSM_STYLES.SAFE
                )}
              >
                RSM: {rec.rsm_tier}
              </span>
              {rec.is_reversible && (
                <span className="inline-flex items-center gap-0.5 rounded-full border border-slate-500/30 bg-slate-500/10 px-2 py-0.5 text-[10px] text-slate-400">
                  <RotateCcw className="h-2.5 w-2.5" /> Reversible
                </span>
              )}
            </div>

            {/* Detected */}
            <p className="text-xs text-txt-muted leading-relaxed">{rec.detected}</p>

            {/* Key Stats Row */}
            <div className="flex flex-wrap gap-4 text-xs text-txt-muted">
              {rec.affected_records > 0 && (
                <span>
                  <strong className="text-txt-secondary">{rec.affected_records.toLocaleString()}</strong> affected records
                </span>
              )}
              {rec.affected_columns.length > 0 && (
                <span>
                  Columns:{" "}
                  <strong className="text-txt-secondary font-mono text-[10px]">
                    {rec.affected_columns.slice(0, 3).join(", ")}
                    {rec.affected_columns.length > 3 && ` +${rec.affected_columns.length - 3} more`}
                  </strong>
                </span>
              )}
            </div>

            {/* Why it matters / fix */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg bg-bg-elevated/60 p-2.5 space-y-1">
                <p className="text-[10px] font-semibold text-txt-muted uppercase tracking-wide">Why it matters</p>
                <p className="text-xs text-txt-secondary leading-relaxed">{rec.why_it_matters}</p>
              </div>
              <div className="rounded-lg bg-bg-elevated/60 p-2.5 space-y-1">
                <p className="text-[10px] font-semibold text-txt-muted uppercase tracking-wide">Suggested fix</p>
                <p className="text-xs text-txt-secondary leading-relaxed">{rec.suggested_correction}</p>
              </div>
            </div>

            {/* Expandable Evidence */}
            <button
              onClick={() => onToggleExpand(rec.id)}
              className="flex items-center gap-1 text-[11px] text-txt-muted hover:text-txt-secondary transition-colors pt-1"
            >
              {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              Advanced evidence
            </button>

            {isExpanded && (
              <div className="rounded-lg border border-border bg-bg-elevated/40 p-3 space-y-2">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-txt-muted">Expected benefit: </span>
                    <span className="text-txt-secondary">{rec.expected_benefit}</span>
                  </div>
                  <div>
                    <span className="text-txt-muted">Potential risk: </span>
                    <span className="text-txt-secondary">{rec.potential_risk}</span>
                  </div>
                </div>
                <p className="text-xs text-txt-secondary" data-testid="rec-evidence">
                  <span className="text-txt-muted">Evidence: </span>
                  {typeof rec.evidence === "string"
                    ? rec.evidence
                    : (rec.evidence as { description?: string } | null)?.description ?? "No measured evidence recorded."}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
);
