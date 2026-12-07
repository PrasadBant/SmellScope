import React, { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ShieldAlert,
  Activity,
  FileCheck,
  TrendingDown,
  TrendingUp,
  Layers,
  AlertTriangle,
  ArrowRight,
  Sliders,
  CheckCircle2,
  FileText,
  HelpCircle,
  BarChart3,
  Search,
  Wrench,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldCheck,
  Lock,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { MetricCard } from "@/components/ui/MetricCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { SfiDecayPlot } from "@/features/diagnostics/SfiDecayPlot";
import { useAuditContext } from "@/stores/AuditContext";
import { METRIC_EXPLANATIONS, HeuristicKey } from "@/utils/explanations";
import { ClassAuditResult } from "@/types/api";
import { api } from "@/api/client";

interface ScoreDimension {
  key: "data_quality" | "nids_suitability" | "shortcut_risk" | "evaluation_reliability";
  title: string;
  hint: string;
  inverted?: boolean;
}

const SCORE_DIMENSIONS: ScoreDimension[] = [
  { key: "data_quality", title: "Data Quality", hint: "Higher = cleaner" },
  { key: "nids_suitability", title: "NIDS Suitability", hint: "Higher = more suitable" },
  { key: "shortcut_risk", title: "Shortcut & Leakage Risk", hint: "Higher = greater risk", inverted: true },
  { key: "evaluation_reliability", title: "Evaluation Reliability", hint: "Higher = more reliable" },
];

/** One scorecard. A dimension with no computed score is shown as "Not evaluated", never as a made-up number. */
const ScoreCard: React.FC<{ dim: ScoreDimension; data?: any }> = ({ dim, data }) => {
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

export const FindingsScreen: React.FC = () => {
  const navigate = useNavigate();
  const {
    activeRunId,
    latestRunResult,
    selectedClass,
    setSelectedClass,
    setActiveStage,
    setRemediationSkipped,
    viewMode,
    setViewMode,
    isHydrating,
  } = useAuditContext();

  const [activeTab, setActiveTab] = useState<"overview" | "class_deepdive" | "heatmaps" | "recommendations">("overview");
  const [scoresData, setScoresData] = useState<any | null>(null);
  const [loadingScores, setLoadingScores] = useState<boolean>(false);
  const [showBreakdown, setShowBreakdown] = useState<boolean>(false);
  const [activeDimensionTab, setActiveDimensionTab] = useState<
    "data_quality" | "nids_suitability" | "shortcut_risk" | "evaluation_reliability"
  >("data_quality");

  useEffect(() => {
    if (!activeRunId) return;
    setLoadingScores(true);
    api
      .getDatasetScores(activeRunId)
      .then((data) => setScoresData(data))
      .catch((err) => {
        console.warn("Could not load dynamic dataset scores:", err);
      })
      .finally(() => setLoadingScores(false));
  }, [activeRunId]);

  const availableClasses: ClassAuditResult[] = useMemo(() => {
    if (!latestRunResult || !latestRunResult.classes) return [];
    return latestRunResult.classes as unknown as ClassAuditResult[];
  }, [latestRunResult]);

  const activeClass = selectedClass || availableClasses[0]?.class || "";
  const classData = useMemo(() => {
    return availableClasses.find((c) => c.class === activeClass) || availableClasses[0];
  }, [availableClasses, activeClass]);

  if (isHydrating && !latestRunResult) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-primary border-t-transparent" />
        <p className="text-xs text-txt-muted font-mono">Loading audit findings...</p>
      </div>
    );
  }

  if (!latestRunResult) {
    return (
      <EmptyState
        title="No Audit Findings Available"
        description="Please select or upload a dataset and run the scientific audit to generate complete findings."
        actionLabel="Go to Dataset Setup"
        onAction={() => {
          setActiveStage("DATASET");
          navigate("/dataset");
        }}
      />
    );
  }

  // Count flagged shortcut classes
  const flaggedCount = availableClasses.filter((c) => c.sfi.flag).length;
  // A class counts as "evaluated" for shortcut suspicion only if SFI produced a value (not N/A).
  const sfiEvaluatedCount = availableClasses.filter((c) => c.sfi && c.sfi.sfi_top !== null && c.sfi.sfi_top !== undefined).length;
  const run = latestRunResult;
  const degraded = (run?.degradations?.length ?? 0) + (run?.errors?.length ?? 0);

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Top Header */}
      <div className="border-b border-border pb-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-accent-primary/10 border border-accent-primary/30 text-accent-secondary uppercase font-bold">
                Stage 03 · Findings
              </span>
              <span className="text-xs text-txt-muted">Complete Audit Results Workspace</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-txt-primary mt-1">
              Your Dataset Audit Results
            </h1>
          </div>

          {/* View Mode & Tabs */}
          <div className="flex items-center gap-3">
            <div className="flex rounded-lg border border-border bg-bg-card p-1 text-xs">
              <button
                onClick={() => setActiveTab("overview")}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                  activeTab === "overview" ? "bg-accent-primary text-white shadow-sm" : "text-txt-muted hover:text-txt-primary"
                }`}
              >
                1. Comprehensive Results
              </button>
              <button
                onClick={() => setActiveTab("class_deepdive")}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                  activeTab === "class_deepdive" ? "bg-accent-primary text-white shadow-sm" : "text-txt-muted hover:text-txt-primary"
                }`}
              >
                2. Class Deep-Dive
              </button>
              <button
                onClick={() => setActiveTab("heatmaps")}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                  activeTab === "heatmaps" ? "bg-accent-primary text-white shadow-sm" : "text-txt-muted hover:text-txt-primary"
                }`}
              >
                3. Scientific Heatmaps
              </button>
              <button
                onClick={() => setActiveTab("recommendations")}
                className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                  activeTab === "recommendations" ? "bg-accent-primary text-white shadow-sm" : "text-txt-muted hover:text-txt-primary"
                }`}
              >
                4. Recommendations
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Target Attack Class Bar */}
      {availableClasses.length > 0 ? (
        <div className="flex items-center gap-2 overflow-x-auto p-2.5 rounded-xl border border-border bg-bg-card scrollbar-thin">
          <span className="text-[11px] font-semibold text-txt-muted uppercase tracking-wider px-2 shrink-0">
            Target Class:
          </span>
          {availableClasses.map((c) => {
            const isSelected = activeClass === c.class;
            return (
              <button
                key={c.class}
                onClick={() => setSelectedClass(c.class)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shrink-0 ${isSelected
                  ? "bg-accent-primary text-white shadow-sm border border-accent-primary/40 font-bold"
                  : "bg-bg-elevated/70 text-txt-secondary border border-border hover:bg-bg-elevated hover:text-txt-primary"
                  }`}
              >
                <span>{c.class}</span>
                {c.sfi.flag && <span className="h-2 w-2 rounded-full bg-status-block shrink-0" />}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="p-3 rounded-xl border border-cyan-500/30 bg-cyan-950/20 text-xs font-mono text-cyan-200 flex items-center justify-between">
          <span>Active Class: {latestRunResult?.dataset?.benign_label || "BENIGN"} (Single-Class Dataset)</span>
          <Badge variant="info">Data Quality Mode</Badge>
        </div>
      )}

      {/* TAB 1: COMPREHENSIVE AUDIT RESULTS (Organized Sections 1 - 6) */}
      {activeTab === "overview" && (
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
                      {scoresData.overall_score.toFixed(1)}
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
                          <td className="p-2.5 text-right text-txt-muted">{row.weight?.toFixed(2)}</td>
                          <td className="p-2.5 text-right font-bold text-accent-secondary">+{row.contribution?.toFixed(2)}</td>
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
                {run?.dataset ? (degraded > 0 ? `${degraded} warning(s) or degradation(s) recorded in this run` : "No errors or degradations recorded in this run") : "Not evaluated"}
              </span>
            </Card>

            <Card className="p-4 space-y-1">
              <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">2. Evaluated Classes</span>
              <p className="text-xl font-bold font-mono text-txt-primary">{availableClasses.length} Classes</p>
              <span className="text-[11px] text-txt-muted">Multi-class stratified audit</span>
            </Card>

            <Card className="p-4 space-y-1">
              <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">3. Shortcut Suspects</span>
              <p className={`text-xl font-bold font-mono ${sfiEvaluatedCount === 0 ? "text-txt-muted" : flaggedCount > 0 ? "text-status-block" : "text-status-success"}`}>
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
                        <Badge variant={c.sfi.flag ? "danger" : "success"}>
                          {c.sfi.flag ? "FLAGGED" : "CLEAN"}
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
                        {classData.baseline.f1 !== null ? `${(classData.baseline.f1 * 100).toFixed(1)}%` : "N/A"}
                      </strong>
                    </div>
                    <div className="p-2.5 rounded-lg border border-border bg-bg-elevated">
                      <span className="text-txt-muted block text-[10px] uppercase font-bold">Recall (TPR)</span>
                      <strong className="text-lg text-txt-primary font-mono">
                        {classData.baseline.tpr !== null ? `${(classData.baseline.tpr * 100).toFixed(1)}%` : "N/A"}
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
      )}

      {/* TAB 2: CLASS DEEP-DIVE (SFI & GGI) */}
      {activeTab === "class_deepdive" && classData && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="py-3 px-4">
              <CardTitle className="text-sm">Shortcut Fragility Index Decay Curve ({activeClass})</CardTitle>
              <CardDescription>
                Empirical recall collapse under progressive feature ablation compared to the Monte Carlo null reference envelope.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 space-y-4">
              <SfiDecayPlot
                deltas={classData.sfi.fragility_curve.delta}
                recallTop={classData.sfi.fragility_curve.recall_top}
                recallNullMean={classData.sfi.fragility_curve.recall_null_mean}
                topFeatureName={classData.sfi.top_features[0] || "Candidate"}
              />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2">
                <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
                  <span className="text-[10px] text-txt-muted font-bold uppercase block">What Was Observed</span>
                  <p className="text-txt-secondary leading-relaxed">
                    SFI = {classData.sfi.sfi_top !== null ? classData.sfi.sfi_top.toFixed(3) : "N/A"} vs Null Mean = {classData.sfi.sfi_null_mean !== null ? classData.sfi.sfi_null_mean.toFixed(3) : "N/A"}.
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
                  <span className="text-[10px] text-txt-muted font-bold uppercase block">Why It Matters</span>
                  <p className="text-txt-secondary leading-relaxed">
                    Z-score = {classData.sfi.z !== null ? classData.sfi.z.toFixed(2) : "N/A"}. Excess fragility is only meaningful relative to the Monte Carlo null; it is one condition of the flag, not a verdict.
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
                  <span className="text-[10px] text-txt-muted font-bold uppercase block">What to Investigate Next</span>
                  <p className="text-txt-secondary leading-relaxed">
                    Test whether suppressing this feature via R1 Feature Ablation affects classification accuracy.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: SCIENTIFIC HEATMAPS & MULTI-CLASS MATRIX */}
      {activeTab === "heatmaps" && (
        <div className="space-y-6">
          {/* Heatmap 1: Per-Class Smell Heatmap Matrix */}
          <Card>
            <CardHeader className="py-3 px-4">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-txt-primary">
                    Per-Class Smell Severity Heatmap
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Cross-heuristic comparison across all attack classes. Color intensity reflects heuristic severity.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 text-[10px] font-mono">
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded bg-emerald-500/20 border border-emerald-500/60" /> Normal
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded bg-amber-500/20 border border-amber-500/60" /> Warning
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded bg-rose-500/20 border border-rose-500/60" /> Critical Smell
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-bg-elevated/60 text-txt-muted text-[11px] font-mono border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3">Attack Class</th>
                    <th className="py-2.5 px-2 text-center">N</th>
                    <th className="py-2.5 px-2 text-center">UGT (Port)</th>
                    <th className="py-2.5 px-2 text-center">WL (Leakage)</th>
                    <th className="py-2.5 px-2 text-center">HDF (Dominance)</th>
                    <th className="py-2.5 px-2 text-center">PDD (Dup)</th>
                    <th className="py-2.5 px-2 text-center">TC (Order)</th>
                    <th className="py-2.5 px-2 text-center">SFI Flag</th>
                    <th className="py-2.5 px-2 text-center">ΔSFI</th>
                    <th className="py-2.5 px-2 text-center">GGI Gap</th>
                    <th className="py-2.5 px-2 text-center">LOR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono">
                  {availableClasses.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-8 px-4 text-center text-txt-muted text-xs font-sans">
                        Per-class smell matrix is <strong className="text-txt-primary">NOT APPLICABLE</strong> for single-class datasets ({latestRunResult?.dataset?.benign_label || "BENIGN"}-only).
                      </td>
                    </tr>
                  ) : (
                    availableClasses.map((c) => {
                    const ugt = c.paper?.UGT;
                    const wl = c.paper?.WL;
                    const hdf = c.paper?.HDF;
                    const pdd = c.paper?.PDD;
                    const tc = c.paper?.TC;
                    const sfiFlag = c.sfi?.flag;
                    const sfiDelta = c.sfi?.delta;
                    const ggiGap = c.ggi?.gap;
                    const lor = c.ggi?.lor;

                    const getCellClass = (val: number | null | undefined, warnThresh: number, critThresh: number, invert = false) => {
                      if (val === null || val === undefined) return "text-txt-muted bg-transparent";
                      if (invert) {
                        if (val <= critThresh) return "bg-rose-950/40 text-rose-300 font-bold";
                        if (val <= warnThresh) return "bg-amber-950/30 text-amber-300";
                        return "bg-emerald-950/30 text-emerald-300";
                      }
                      if (val >= critThresh) return "bg-rose-950/40 text-rose-300 font-bold";
                      if (val >= warnThresh) return "bg-amber-950/30 text-amber-300";
                      return "bg-emerald-950/30 text-emerald-300";
                    };

                    return (
                      <tr
                        key={c.class}
                        onClick={() => setSelectedClass(c.class)}
                        className={`hover:bg-bg-elevated/50 cursor-pointer transition-colors ${
                          activeClass === c.class ? "bg-accent-primary/10" : ""
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-txt-primary flex items-center gap-1.5 font-sans">
                          {c.class}
                          {sfiFlag && <span className="h-2 w-2 rounded-full bg-status-block shrink-0" />}
                        </td>
                        <td className="py-2.5 px-2 text-center text-txt-muted">{c.n}</td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(ugt, 0.4, 0.8)}`}>
                          {ugt !== null && ugt !== undefined ? ugt.toFixed(2) : "—"}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(wl, 0.4, 0.8)}`}>
                          {wl !== null && wl !== undefined ? wl.toFixed(2) : "—"}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(hdf, 0.5, 0.8)}`}>
                          {hdf !== null && hdf !== undefined ? hdf.toFixed(2) : "—"}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(pdd, 0.5, 0.85)}`}>
                          {pdd !== null && pdd !== undefined ? pdd.toFixed(2) : "—"}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(tc, 0.3, 0.6)}`}>
                          {tc !== null && tc !== undefined ? tc.toFixed(2) : "—"}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          {sfiFlag ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-950/80 text-rose-300 border border-rose-700/60 font-bold">
                              FLAGGED
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-950/60 text-emerald-300 border border-emerald-700/60">
                              PASS
                            </span>
                          )}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(sfiDelta, 0.2, 0.4)}`}>
                          {sfiDelta !== null && sfiDelta !== undefined ? sfiDelta.toFixed(3) : "—"}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(ggiGap, 0.1, 0.25)}`}>
                          {ggiGap !== null && ggiGap !== undefined ? ggiGap.toFixed(3) : "—"}
                        </td>
                        <td className={`py-2.5 px-2 text-center ${getCellClass(lor, 1.5, 3.0)}`}>
                          {lor !== null && lor !== undefined ? lor.toFixed(2) : "—"}
                        </td>
                      </tr>
                    );
                  })
                )}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Heatmap 2: Feature Taxonomy & Shortcut Susceptibility */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm">Top Features & Taxonomy Category</CardTitle>
                <CardDescription>
                  Evaluated for class: <strong className="text-txt-primary">{activeClass}</strong>
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-3">
                {classData?.sfi?.top_features && classData.sfi.top_features.length > 0 ? (
                  <div className="space-y-2">
                    {classData.sfi.top_features.map((feat, idx) => {
                      const cat = classData.sfi.categories ? classData.sfi.categories[idx] : "UNMAPPED";
                      const catColor =
                        cat === "A"
                          ? "bg-rose-950/60 text-rose-300 border-rose-700/60"
                          : cat === "B"
                          ? "bg-amber-950/60 text-amber-300 border-amber-700/60"
                          : cat === "C"
                          ? "bg-blue-950/60 text-cyan-300 border-cyan-800/60"
                          : "bg-emerald-950/60 text-emerald-300 border-emerald-700/60";

                      const catLabel =
                        cat === "A"
                          ? "Cat A (Attacker-controllable)"
                          : cat === "B"
                          ? "Cat B (Behavioural)"
                          : cat === "C"
                          ? "Cat C (Ambiguous)"
                          : cat === "D"
                          ? "Cat D (Legitimate difference)"
                          : "Unmapped (unknown)";

                      return (
                        <div
                          key={feat}
                          className="p-2.5 rounded-lg border border-border bg-bg-elevated/40 flex items-center justify-between text-xs"
                        >
                          <div className="space-y-0.5">
                            <span className="font-mono font-semibold text-txt-primary block">{feat}</span>
                            <span className="text-[10px] text-txt-muted">Rank #{idx + 1} predictive feature</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${catColor}`}>
                            {catLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-6 text-txt-muted text-xs">
                    No individual feature taxonomy anomalies detected for this class.
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Heatmap 3: Shortcut Fragility Decay Curves */}
            <Card>
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm">Shortcut Fragility Decay Response</CardTitle>
                <CardDescription>
                  Empirical recall degradation under incremental feature perturbation ($\delta \in [0.1, 1.0]$)
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-3">
                {classData?.sfi?.fragility_curve?.delta?.length > 0 ? (
                  <SfiDecayPlot
                    deltas={classData.sfi.fragility_curve.delta}
                    recallTop={classData.sfi.fragility_curve.recall_top}
                    recallNullMean={classData.sfi.fragility_curve.recall_null_mean}
                    topFeatureName={classData.sfi.top_features?.[0] || "Top Feature"}
                  />
                ) : (
                  <div className="text-center py-8 text-txt-muted text-xs">
                    Fragility curve data not applicable or not generated for this class.
                  </div>
                )}
                <div className="p-2.5 rounded-lg border border-border bg-bg-elevated/40 text-[11px] text-txt-muted leading-relaxed">
                  A recall curve that falls well below the Monte Carlo null reference suggests reliance on the perturbed feature. It is evidence to inspect, not proof of a shortcut.
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 4: RECOMMENDATIONS & NEXT ACTIONS */}
      {activeTab === "recommendations" && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm">Scientific Assessment & Recommendations</CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4 text-xs leading-relaxed text-txt-secondary">
            <div className="p-3.5 rounded-lg border border-border bg-bg-elevated space-y-2">
              <h5 className="font-bold text-txt-primary">Dataset Trust Assessment</h5>
              <p>
                {availableClasses.filter((c: any) => c.sfi?.flag).length > 0
                  ? `${availableClasses.filter((c: any) => c.sfi?.flag).length} of ${availableClasses.length} evaluated classes met every condition of the preregistered shortcut rule. Review those classes first.`
                  : `No evaluated class met every condition of the preregistered shortcut rule. This is not proof that no shortcut exists: high single-feature dominance (HDF) and the other smells are triage signals to inspect, and classes with few validation examples have limited power.`}
              </p>
            </div>

            <div className="p-3.5 rounded-lg border border-border bg-bg-elevated space-y-2">
              <h5 className="font-bold text-txt-primary">Recommended Academic Actions</h5>
              <ul className="list-disc list-inside space-y-1 text-txt-muted">
                <li>Report null-calibrated SFI and Generalisation Gap (GGI) alongside standard F1 metrics.</li>
                <li>Treat Category A features (e.g. Destination Port, initial window bytes) with caution as standalone discriminators.</li>
                <li>Where capture provenance is available, evaluate with grouped splits across capture days or subnets.</li>
              </ul>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ========================================================================= */}
      {/* NEXT ACTIONS AT STEP 8: IMPROVE OR GENERATE REPORT                        */}
      {/* ========================================================================= */}
      <div className="p-5 rounded-xl border border-border bg-bg-card space-y-4">
        <div>
          <h4 className="text-sm font-bold text-txt-primary">Next Steps: Dataset Actions</h4>
          <p className="text-xs text-txt-muted mt-1 leading-relaxed">
            Review your findings above, then proceed to the Dataset Improvement Centre to inspect prioritized, actionable repair plans, or generate the offline audit report directly.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* Choice 1: Improve My Dataset */}
          <div className="p-5 rounded-xl border border-accent-primary/50 bg-accent-primary/5 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-accent-primary" />
                <h5 className="font-bold text-sm text-txt-primary">Improve My Dataset</h5>
                <span className="text-accent-secondary text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-accent-primary/10 border border-accent-primary/30">
                  Recommended
                </span>
              </div>
              <p className="text-xs text-txt-muted leading-relaxed">
                Open the Dataset Improvement Centre to inspect intelligent repair recommendations, preview safety constraints with the Remediation Safety Monitor (RSM), apply approved corrections, and compare before/after performance on the validation partition.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              className="gap-2 font-bold w-full"
              onClick={() => {
                navigate("/improvement");
              }}
            >
              <Wrench className="h-4 w-4" />
              Improve My Dataset <ArrowRight className="h-4 w-4" />
            </Button>
          </div>

          {/* Choice 2: Generate Final Report */}
          <div className="p-5 rounded-xl border border-border bg-bg-elevated flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <FileCheck className="h-5 w-5 text-accent-secondary" />
                <h5 className="font-bold text-sm text-txt-primary">Generate Final Audit Report</h5>
              </div>
              <p className="text-xs text-txt-muted leading-relaxed">
                Record the original benchmark findings without modifying the dataset. Generates a self-contained offline HTML report with the split hash and the measured diagnostics.
              </p>
            </div>
            <Button
              variant="secondary"
              size="md"
              className="gap-2 font-bold w-full"
              onClick={() => {
                setRemediationSkipped(true);
                setActiveStage("REPORTS");
                navigate("/reports");
              }}
            >
              <FileCheck className="h-4 w-4" />
              Generate Final Report <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
