import React, { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { FileCheck, ArrowRight, Wrench } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuditContext } from "@/stores/AuditContext";
import { ClassAuditResult } from "@/types/api";
import { api } from "@/api/client";
import { OverviewTab } from "./OverviewTab";
import { ClassDeepDiveTab } from "./ClassDeepDiveTab";
import { HeatmapsTab } from "./HeatmapsTab";
import { RecommendationsTab } from "./RecommendationsTab";
import { useRequestGuard, isAbortError } from "@/hooks/useRequestGuard";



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

  const scoresGuard = useRequestGuard();
  useEffect(() => {
    setScoresData(null); // never show another run's scores while this one loads
    if (!activeRunId) return;
    const ticket = scoresGuard();
    setLoadingScores(true);
    api
      .getDatasetScores(activeRunId, ticket.signal)
      .then((data) => { if (ticket.isCurrent()) setScoresData(data); })
      .catch((err) => {
        if (!isAbortError(err)) console.warn("Could not load dynamic dataset scores:", err);
      })
      .finally(() => { if (ticket.isCurrent()) setLoadingScores(false); });
  }, [activeRunId, scoresGuard]);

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
      {availableClasses.length === 1 ? (
        <p className="text-xs text-txt-muted">Attack class: <strong className="text-txt-primary">{availableClasses[0].class}</strong></p>
      ) : availableClasses.length > 1 ? (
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
        <OverviewTab activeClass={activeClass} activeDimensionTab={activeDimensionTab} availableClasses={availableClasses} classData={classData} degraded={degraded} flaggedCount={flaggedCount} latestRunResult={latestRunResult} run={run} scoresData={scoresData} setActiveDimensionTab={setActiveDimensionTab} setSelectedClass={setSelectedClass} setShowBreakdown={setShowBreakdown} sfiEvaluatedCount={sfiEvaluatedCount} showBreakdown={showBreakdown} />
      )}

      {/* TAB 2: CLASS DEEP-DIVE (SFI & GGI) */}
      {activeTab === "class_deepdive" && classData && (
        <ClassDeepDiveTab activeClass={activeClass} classData={classData} />
      )}

      {/* TAB 3: SCIENTIFIC HEATMAPS & MULTI-CLASS MATRIX */}
      {activeTab === "heatmaps" && (
        <HeatmapsTab activeClass={activeClass} availableClasses={availableClasses} classData={classData} latestRunResult={latestRunResult} setSelectedClass={setSelectedClass} />
      )}

      {/* TAB 4: RECOMMENDATIONS & NEXT ACTIONS */}
      {activeTab === "recommendations" && (
        <RecommendationsTab availableClasses={availableClasses} />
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
                <Wrench className="h-5 w-5 text-accent-secondary" />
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
