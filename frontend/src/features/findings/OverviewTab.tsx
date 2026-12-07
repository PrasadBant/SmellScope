import { ClassAuditResult } from "@/types/api";
import { AlertTriangle, BarChart3, ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { SCORE_DIMENSIONS, ScoreCard } from "./shared";
import { fmtNum, fmtPct } from "@/utils/format";

interface OverviewTabProps {
  activeClass: string;
  activeDimensionTab: any;
  availableClasses: ClassAuditResult[];
  classData: ClassAuditResult;
  degraded: any;
  flaggedCount: any;
  latestRunResult: any;
  run: any;
  scoresData: any;
  setActiveDimensionTab: any;
  setSelectedClass: any;
  setShowBreakdown: any;
  sfiEvaluatedCount: any;
  showBreakdown: any;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({ activeClass, activeDimensionTab, availableClasses, classData, degraded, flaggedCount, latestRunResult, run, scoresData, setActiveDimensionTab, setSelectedClass, setShowBreakdown, sfiEvaluatedCount, showBreakdown }) => (
  <div className="space-y-6">
    {/* Section 0: Authoritative Dataset Trust & Scientific Scoring Assessment */}
    <div className="rounded-xl border border-accent-primary/40 bg-gradient-to-b from-accent-primary/10 to-transparent p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-accent-secondary" />
            <h3 className="text-base font-bold text-txt-primary">
              Dataset Trust & Quality Assessment
            </h3>
            <Badge variant="outline" className="font-mono text-[10px]">
              v{scoresData?.scoring_version || "1.0.0"}
            </Badge>
          </div>
          <p className="text-xs text-txt-muted mt-0.5">
            Multi-dimensional scientific evaluation covering technical hygiene, NIDS benchmark suitability, shortcut risk, and test isolation.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {scoresData?.overall_score !== undefined && (
            <div className="flex items-center gap-3 bg-bg-card border border-border px-3.5 py-2 rounded-xl">
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-txt-muted block">Overall Trust Score</span>
                <span
                  className="text-xs font-bold px-2 py-0.5 rounded-full inline-block mt-0.5 text-white"
                  style={{ backgroundColor: scoresData?.overall_category?.color || "#2563EB" }}
                >
                  {scoresData?.overall_category?.label || "Evaluated"}
                </span>
              </div>
              <div className="text-2xl font-black font-mono text-txt-primary">
                {fmtNum(scoresData.overall_score, 1, "—")}
                <span className="text-xs font-normal text-txt-muted ml-1">/100</span>
              </div>
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs font-semibold"
            onClick={() => setShowBreakdown(!showBreakdown)}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {showBreakdown ? "Hide Mathematical Breakdown" : "View Mathematical Breakdown"}
            {showBreakdown ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {/* 4 Dimension Scorecards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-1">
        {SCORE_DIMENSIONS.map((dim) => (
          <ScoreCard key={dim.key} dim={dim} data={scoresData?.dimensions?.[dim.key]} />
        ))}
      </div>

      {/* Expandable Breakdown & Evidence Drawer */}
      {showBreakdown && scoresData && (
        <div className="mt-4 pt-4 border-t border-border/80 space-y-4">
          <div className="bg-bg-elevated/70 p-3 rounded-lg border border-border text-xs space-y-1">
            <div className="font-bold text-txt-primary">Mathematical Synthesis Formula</div>
            <code className="text-accent-secondary font-mono text-[11px] block">
              {scoresData.formula || "Overall = 0.30*Quality + 0.30*Suitability + 0.20*Reliability + 0.20*(100 - Shortcut_Risk)"}
            </code>
            <p className="text-[11px] text-txt-muted pt-1">
              Evidence coverage: <strong className="text-txt-primary">{((scoresData.evidence_coverage ?? 0) * 100).toFixed(0)}%</strong> of heuristics empirically evaluated.
            </p>
          </div>

          {/* Sub-tabs for Dimension Breakdowns */}
          <div className="flex items-center gap-2 border-b border-border pb-2 text-xs">
            <button
              onClick={() => setActiveDimensionTab("data_quality")}
              className={`px-3 py-1 rounded-md font-semibold ${activeDimensionTab === "data_quality"
                ? "bg-accent-primary text-white"
                : "text-txt-muted hover:text-txt-primary"
                }`}
            >
              Data Quality Breakdown
            </button>
            <button
              onClick={() => setActiveDimensionTab("nids_suitability")}
              className={`px-3 py-1 rounded-md font-semibold ${activeDimensionTab === "nids_suitability"
                ? "bg-accent-primary text-white"
                : "text-txt-muted hover:text-txt-primary"
                }`}
            >
              NIDS Suitability Breakdown
            </button>
            <button
              onClick={() => setActiveDimensionTab("shortcut_risk")}
              className={`px-3 py-1 rounded-md font-semibold ${activeDimensionTab === "shortcut_risk"
                ? "bg-accent-primary text-white"
                : "text-txt-muted hover:text-txt-primary"
                }`}
            >
              Shortcut Risk Breakdown
            </button>
            <button
              onClick={() => setActiveDimensionTab("evaluation_reliability")}
              className={`px-3 py-1 rounded-md font-semibold ${activeDimensionTab === "evaluation_reliability"
                ? "bg-accent-primary text-white"
                : "text-txt-muted hover:text-txt-primary"
                }`}
            >
              Evaluation Reliability Breakdown
            </button>
          </div>

          {/* Active Dimension Itemized Table */}
          <div className="overflow-x-auto rounded-lg border border-border bg-bg-card">
            <table className="w-full text-xs text-left">
              <thead className="bg-bg-elevated border-b border-border text-[11px] text-txt-muted uppercase font-bold">
                <tr>
                  <th className="p-2.5">Component / Metric</th>
                  <th className="p-2.5">Measured Value</th>
                  <th className="p-2.5 text-right">Subscore</th>
                  <th className="p-2.5 text-right">Weight</th>
                  <th className="p-2.5 text-right">Contribution</th>
                  <th className="p-2.5">Scientific Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {(scoresData.dimensions?.[activeDimensionTab]?.breakdown || []).map((row: any, i: number) => (
                  <tr key={i} className="hover:bg-bg-elevated/40">
                    <td className="p-2.5 font-bold font-sans text-txt-primary">{row.metric}</td>
                    <td className="p-2.5 text-txt-secondary">{row.measured_value}</td>
                    <td className="p-2.5 text-right font-bold text-txt-primary">{row.subscore ?? "Not evaluated"}</td>
                    <td className="p-2.5 text-right text-txt-muted">{fmtNum(row.weight, 2, "—")}</td>
                    <td className="p-2.5 text-right font-bold text-accent-secondary">{fmtNum(row.contribution, 2, "—")}</td>
                    <td className="p-2.5 font-sans text-txt-muted text-[11px]">{row.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Candidate Shortcuts Alert in Shortcut Risk Tab */}
          {activeDimensionTab === "shortcut_risk" &&
            (scoresData.dimensions?.shortcut_risk?.candidate_shortcuts?.length || 0) > 0 && (
              <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 space-y-2 text-xs">
                <div className="font-bold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" />
                  Identified Spurious Shortcut Candidates:
                </div>
                <div className="space-y-1.5">
                  {scoresData.dimensions.shortcut_risk.candidate_shortcuts.map((sc: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between bg-bg-card/70 p-2 rounded border border-amber-500/20">
                      <div>
                        <strong className="text-txt-primary font-mono">{sc.feature}</strong>
                        <span className="text-txt-muted ml-2 text-[11px]">({sc.class})</span>
                        <span className="text-txt-secondary ml-3 text-[11px]">{sc.reason}</span>
                      </div>
                      <Badge variant={sc.severity === "CRITICAL" ? "danger" : "warning"} className="text-[10px]">
                        {sc.severity}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

          <p className="text-[10px] text-txt-muted italic">
            * Notice: SmellScope scores reflect internal research heuristic evaluations and mathematical integrity diagnostics, not universal commercial certification standards.
          </p>
        </div>
      )}
    </div>

    {/* Section 1: Dataset Health & Executive Verdict */}
    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">1. Dataset</span>
        <p className="text-xl font-bold font-mono text-txt-primary">
          {typeof run?.dataset?.n_rows_loaded === "number" ? `${run.dataset.n_rows_loaded.toLocaleString()} rows` : "—"}
        </p>
        <span className="text-[11px] text-txt-muted">
          {run?.dataset && typeof run.dataset.n_rows_raw === "number" && run.dataset.n_rows_raw > run.dataset.n_rows_loaded
            ? `Sampled from ${run.dataset.n_rows_raw.toLocaleString()} rows (max ${(run.dataset.subsample?.max_rows_per_class ?? 0).toLocaleString()} per class). `
            : ""}
          {run?.dataset ? (degraded > 0 ? `${degraded} warning(s) or degradation(s) recorded in this run` : "No errors or degradations recorded in this run") : "Not evaluated"}
        </span>
      </Card>

      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">2. Evaluated Classes</span>
        <p className="text-xl font-bold font-mono text-txt-primary">{availableClasses.length} {availableClasses.length === 1 ? "class" : "classes"}</p>
        <span className="text-[11px] text-txt-muted">Multi-class stratified audit</span>
      </Card>

      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">3. Shortcut Suspects</span>
        <p className={`text-xl font-bold font-mono ${sfiEvaluatedCount === 0 ? "text-txt-muted" : flaggedCount > 0 ? "text-status-block" : "text-txt-primary"}`}>
          {sfiEvaluatedCount === 0 ? "Not evaluated" : `${flaggedCount} flagged`}
        </p>
        <span className="text-[11px] text-txt-muted">
          {sfiEvaluatedCount === 0
            ? "SFI could not be computed for any class"
            : `${sfiEvaluatedCount} of ${availableClasses.length} classes evaluated · preregistered rule`}
        </span>
      </Card>

      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">4. Evaluation Status</span>
        <p className="text-xl font-bold font-mono text-txt-primary">
          {typeof run?.split?.n_test === "number" ? `${run.split.n_test.toLocaleString()} locked rows` : "—"}
        </p>
        <span className="text-[11px] text-txt-muted">
          {run?.split?.split_hash ? `Held-out test partition (hash ${run.split.split_hash.slice(0, 8)}); diagnostics use train + validation only` : "Not evaluated"}
        </span>
      </Card>
    </div>

    {/* Section 2: Five Heuristic Results */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">Section 2 · Five Heuristic Smell Results Across Classes</CardTitle>
        <CardDescription>
          Evaluates statistical and protocol leakage across attack classes.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-bg-elevated/70 border-b border-border text-[11px] text-txt-muted uppercase font-bold">
            <tr>
              <th className="p-3">Class Name</th>
              <th className="p-3 text-center">UGT (Ghost)</th>
              <th className="p-3 text-center">WL (Window)</th>
              <th className="p-3 text-center">HDF (Dominance)</th>
              <th className="p-3 text-center">PDD (Disparity)</th>
              <th className="p-3 text-center">TC (Temporal)</th>
              <th className="p-3 text-center">SFI Area</th>
              <th className="p-3 text-center">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {availableClasses.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-txt-muted text-xs">
                  Five Heuristics (UGT, WL, HDF, PDD, TC, SFI) are <strong className="text-txt-primary">NOT APPLICABLE</strong> for single-class datasets ({latestRunResult?.dataset?.benign_label || "BENIGN"}-only). Technical Data Quality is evaluated below.
                </td>
              </tr>
            ) : (
              availableClasses.map((c) => (
                <tr
                  key={c.class}
                  onClick={() => setSelectedClass(c.class)}
                  className={`cursor-pointer transition-colors ${c.class === activeClass ? "bg-accent-primary/10" : "hover:bg-bg-elevated/40"
                    }`}
                >
                <td className="p-3 font-semibold text-txt-primary flex items-center gap-2">
                  {c.class}
                  <span className="text-[10px] text-txt-muted font-mono font-normal">N={c.n}</span>
                </td>
                <td className="p-3 text-center font-mono">{typeof c.paper?.UGT === "number" ? c.paper.UGT.toFixed(3) : "N/A"}</td>
                <td className="p-3 text-center font-mono">{typeof c.paper?.WL === "number" ? c.paper.WL.toFixed(3) : "N/A"}</td>
                <td className="p-3 text-center font-mono">{typeof c.paper?.HDF === "number" ? c.paper.HDF.toFixed(3) : "N/A"}</td>
                <td className="p-3 text-center font-mono">{typeof c.paper?.PDD === "number" ? c.paper.PDD.toFixed(3) : "N/A"}</td>
                <td className="p-3 text-center font-mono">{typeof c.paper?.TC === "number" ? c.paper.TC.toFixed(3) : "N/A"}</td>
                <td className="p-3 text-center font-mono font-bold text-accent-secondary">
                  {typeof c.sfi?.sfi_top === "number" ? c.sfi.sfi_top.toFixed(3) : "N/A"}
                </td>
                <td className="p-3 text-center">
                  {/* "Not flagged" means the preregistered rule was not met; it is not a statement that the class is safe. */}
                  <Badge variant={c.sfi.flag ? "danger" : c.sfi.sfi_top === null || c.sfi.sfi_top === undefined ? "outline" : "info"}>
                    {c.sfi.flag ? "FLAGGED" : c.sfi.sfi_top === null || c.sfi.sfi_top === undefined ? "NOT EVALUATED" : "NOT FLAGGED"}
                  </Badge>
                </td>
              </tr>
            ))
          )}
          </tbody>
        </table>
      </CardContent>
    </Card>

    {/* Section 3 & 4: Baseline Metrics & Shortcut Candidates for Active Class */}
    {classData && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Baseline Metrics Card */}
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm">Section 3 · Reference Baseline Performance ({activeClass})</CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-lg border border-border bg-bg-elevated">
                <span className="text-txt-muted block text-[10px] uppercase font-bold">Baseline F1 (validation)</span>
                <strong className="text-lg text-txt-primary font-mono">
                  {fmtPct(classData.baseline.f1)}
                </strong>
              </div>
              <div className="p-2.5 rounded-lg border border-border bg-bg-elevated">
                <span className="text-txt-muted block text-[10px] uppercase font-bold">Recall (TPR)</span>
                <strong className="text-lg text-txt-primary font-mono">
                  {fmtPct(classData.baseline.tpr)}
                </strong>
              </div>
            </div>
            <p className="text-xs text-txt-muted leading-relaxed">
              <strong>What was observed:</strong> The Random Forest baseline achieves near-perfect test scores on IID splits.
            </p>
            <p className="text-xs text-txt-muted leading-relaxed">
              <strong>Why it matters:</strong> High test accuracy is often masking reliance on non-behavioral protocol shortcuts.
            </p>
          </CardContent>
        </Card>

        {/* Shortcut Candidates & Controllability */}
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm">Section 4 · Shortcut Candidate Rankings ({activeClass})</CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            {classData.sfi.top_features.slice(0, 3).map((feat: string, idx: number) => {
              const cat = classData.sfi.categories[idx] || "UNMAPPED";
              return (
                <div key={feat} className="p-2.5 rounded-lg border border-border bg-bg-elevated flex items-center justify-between text-xs">
                  <div className="space-y-0.5">
                    <span className="font-mono font-bold text-txt-primary">#{idx + 1} {feat}</span>
                    <span className="text-[11px] text-txt-muted block">
                      {cat === "A" ? "Category A (attacker-controllable / environment)" : cat === "B" ? "Category B (behavioural / semantic)" : cat === "C" ? "Category C (ambiguous: flow dynamics)" : cat === "D" ? "Category D (expected to differ legitimately)" : "Unmapped: category unknown, not treated as eligible or excluded"}
                    </span>
                  </div>
                  <Badge variant={`category${cat}` as any}>CAT {cat}</Badge>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    )}
  </div>
);
