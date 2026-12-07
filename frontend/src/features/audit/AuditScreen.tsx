import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Play, CheckCircle2, AlertTriangle, ArrowRight, Info } from "lucide-react";
import { Card, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { useAuditContext } from "@/stores/AuditContext";
import { api } from "@/api/client";
import { ClassAuditResult } from "@/types/api";
import { SmellsStep } from "./SmellsStep";
import { BaselineStep } from "./BaselineStep";
import { SfiStep } from "./SfiStep";
import { GgiStep } from "./GgiStep";
import { LogsStep } from "./LogsStep";
import { AuditSubStep } from "./shared";
import { useRequestGuard, isAbortError } from "@/hooks/useRequestGuard";



export const AuditScreen: React.FC = () => {
  const navigate = useNavigate();
  const {
    activeDatasetId,
    activeRunId,
    setActiveRunId,
    latestRunResult,
    setLatestRunResult,
    selectedClass,
    setSelectedClass,
    setActiveStage,
    auditConfig,
    viewMode,
  } = useAuditContext();

  const [currentStep, setCurrentStep] = useState<AuditSubStep>("4_HEURISTICS");
  const [auditRunning, setAuditRunning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const runIdRef = React.useRef<string | null>(null);
  const pollGuard = useRequestGuard();
  const resumeGuard = useRequestGuard();
  const logsGuard = useRequestGuard();
  const datasetRef = React.useRef<string | null>(activeDatasetId);
  datasetRef.current = activeDatasetId;
  const [cancelledNotice, setCancelledNotice] = useState<string | null>(null);

  // Leaving the screen stops *watching* the run (the guard aborts on unmount); the backend job continues and
  // History shows its state. Returning, or reloading the page, resumes watching an unfinished run (see below).

  const handleCancelAudit = async () => {
    if (!runIdRef.current) return;
    setCancelling(true);
    try {
      await api.cancelAudit(runIdRef.current);
    } catch (e: any) {
      setErrorMsg(e.message || "Could not cancel the audit");
      setCancelling(false);
    }
  };
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [logStageFilter, setLogStageFilter] = useState<string>("ALL");
  const [auditProgress, setAuditProgress] = useState<{
    status: "PENDING" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED" | "SKIPPED";
    step: number;
    total: number;
    percent: number;
    currentClass: string;
    elapsed: number;
  }>({ status: "PENDING", step: 0, total: 6, percent: 0, currentClass: "Initializing", elapsed: 0 });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showMathDetails, setShowMathDetails] = useState(false);
  const [showPublished, setShowPublished] = useState(false);
  const [publishedData, setPublishedData] = useState<Record<string, any> | null>(null);

  // Available classes in the current run result
  const availableClasses: ClassAuditResult[] = useMemo(() => {
    if (!latestRunResult || !latestRunResult.classes) return [];
    return latestRunResult.classes as unknown as ClassAuditResult[];
  }, [latestRunResult]);

  const activeClass = selectedClass || availableClasses[0]?.class || "";
  const classData = useMemo(() => {
    return availableClasses.find((c) => c.class === activeClass) || availableClasses[0];
  }, [availableClasses, activeClass]);

  // Load published EuroS&P values for comparison
  useEffect(() => {
    api.getPublishedValues()
      .then((res) => setPublishedData(res.benchmarks))
      .catch((err) => console.error("Failed to load published benchmark values:", err));
  }, []);

  // Fetch structured execution logs
  useEffect(() => {
    setAuditLogs([]);
    if (latestRunResult?.run_id) {
      const ticket = logsGuard();
      api.getAuditLogs(latestRunResult.run_id, ticket.signal)
        .then((rows) => { if (ticket.isCurrent()) setAuditLogs(rows); })
        .catch(() => {});
    }
  }, [latestRunResult?.run_id, currentStep]);

  /**
   * Watch one run until it reaches a terminal state. Polls sequentially (a slow reply can never overlap the next
   * poll), and only the newest watcher may publish: starting another run, switching dataset or leaving the screen
   * supersedes it. A run is published only if it is still the run the user is looking at, so a late COMPLETED for a
   * run that was replaced, or one whose dataset was switched away, is never shown. A CANCELLED run has no results.
   */
  const trackRun = async (runId: string, datasetId: string | null) => {
    const ticket = pollGuard();
    const stillWanted = () =>
      ticket.isCurrent() && runIdRef.current === runId && datasetRef.current === datasetId;
    setAuditRunning(true);
    try {
      while (stillWanted()) {
        const st = await api.getAuditStatus(runId, ticket.signal);
        if (!stillWanted()) return;
        setAuditProgress({
          status: st.status as any,
          step: st.current_step,
          total: st.total_steps,
          percent: st.progress_percent,
          currentClass: st.current_class || "Processing",
          elapsed: st.elapsed_seconds,
        });
        if (st.status === "COMPLETED") {
          const results = await api.getAuditResults(runId, ticket.signal);
          if (stillWanted() && results.run_id === runId) setLatestRunResult(results);
          break;
        }
        if (st.status === "FAILED") {
          setErrorMsg(st.error_message || "Audit execution failed");
          break;
        }
        if (st.status === "CANCELLED") {
          setCancelling(false);
          setCancelledNotice("Audit cancelled. No results were produced for this run; run it again to get a result.");
          break;
        }
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 700);
          ticket.signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
        });
      }
    } catch (err: any) {
      if (stillWanted() && !isAbortError(err)) setErrorMsg(err.message);
    } finally {
      if (ticket.isCurrent()) setAuditRunning(false);
    }
  };

  // Reload or return during execution: resume watching an unfinished run of the selected dataset.
  useEffect(() => {
    if (!activeDatasetId || auditRunning) return;
    const ticket = resumeGuard();
    api.listAudits(ticket.signal).then((list) => {
      if (!ticket.isCurrent()) return;
      const live = list.find((a) => a.dataset_id === activeDatasetId && (a.status === "RUNNING" || a.status === "QUEUED"));
      if (live && !runIdRef.current) {
        runIdRef.current = live.run_id;
        setActiveRunId(live.run_id);
        void trackRun(live.run_id, activeDatasetId);
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDatasetId]);

  // Switching dataset abandons the old watcher and its run identity.
  useEffect(() => {
    runIdRef.current = null;
    setAuditRunning(false);
    setCancelledNotice(null);
  }, [activeDatasetId]);

  const handleLaunchAudit = async () => {
    if (!activeDatasetId) return;
    setAuditRunning(true);
    setCancelling(false);
    setCancelledNotice(null);
    setErrorMsg(null);
    setAuditProgress({
      status: "RUNNING",
      step: 1,
      total: 6,
      percent: 5,
      currentClass: selectedClass || "Initializing",
      elapsed: 0,
    });

    try {
      const startRes = await api.startAudit({
        dataset_id: activeDatasetId,
        seed: auditConfig?.seed ?? 42,
        max_rows_per_class: auditConfig?.maxRows ?? 20000,
      });

      const runId = startRes.run_id;
      runIdRef.current = runId;
      setActiveRunId(runId);
      void trackRun(runId, activeDatasetId);
    } catch (err: any) {
      setAuditRunning(false);
      setErrorMsg(err.message || "Failed to start audit");
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Top Header & Stage Stepper */}
      <div className="border-b border-border pb-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-accent-primary/10 border border-accent-primary/30 text-accent-secondary uppercase font-bold">
                Stage 02 · Audit
              </span>
              <span className="text-xs text-txt-muted">Smell Analysis, Baseline & Shortcut Diagnostics</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-txt-primary mt-1">
              Scientific Audit & Diagnosis
            </h1>
          </div>

          {/* Sub-step Selector (Steps 4 - 7) */}
          <div className="flex items-center rounded-lg border border-border bg-bg-card p-1 text-xs overflow-x-auto">
            <button
              onClick={() => setCurrentStep("4_HEURISTICS")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all shrink-0 ${
                currentStep === "4_HEURISTICS"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 4 · Smells
            </button>
            <button
              onClick={() => setCurrentStep("5_BASELINE")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all shrink-0 ${
                currentStep === "5_BASELINE"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 5 · Baseline
            </button>
            <button
              onClick={() => setCurrentStep("6_SFI")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all shrink-0 ${
                currentStep === "6_SFI"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 6 · SFI
            </button>
            <button
              onClick={() => setCurrentStep("7_GGI")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all shrink-0 ${
                currentStep === "7_GGI"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 7 · GGI
            </button>
            <button
              onClick={() => setCurrentStep("8_LOGS")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all shrink-0 ${
                currentStep === "8_LOGS"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 8 · Audit Logs
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl border border-rose-800/80 bg-rose-950/40 text-rose-200 text-xs flex items-start gap-3">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Audit Error</p>
            <p className="leading-relaxed">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Audit Launch / Re-run Banner */}
      <Card className="border-accent-primary/40 bg-accent-primary/5">
        <CardContent className="p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-txt-primary flex items-center gap-2">
                <Play className="h-4 w-4 text-accent-secondary fill-current" />
                {latestRunResult ? "Scientific Audit Active" : "Run Scientific Audit on Dataset"}
              </h3>
              <p className="text-xs text-txt-muted">
                Stratified 60/20/20 evaluation, 5 heuristic smell calculations, and Monte Carlo null calibration (draw count is recorded per class in the SFI results).
              </p>
            </div>

            <Button
              variant={latestRunResult ? "secondary" : "primary"}
              size="md"
              className="gap-2 font-bold shrink-0"
              disabled={auditRunning || !activeDatasetId}
              isLoading={auditRunning}
              onClick={handleLaunchAudit}
            >
              <Play className="h-4 w-4 fill-current" />
              {auditRunning
                ? "AUDITING IN PROGRESS..."
                : latestRunResult
                ? "RE-RUN SCIENTIFIC AUDIT"
                : "RUN SCIENTIFIC AUDIT"}
            </Button>
          </div>

          {cancelledNotice && (
            <div role="status" data-testid="audit-cancelled" className="rounded-lg border border-status-warning/40 bg-status-warning/10 p-3 text-xs text-txt-primary">
              {cancelledNotice}
            </div>
          )}
          {auditRunning && (
            <div className="rounded-lg bg-bg-card p-4 border border-border space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-accent-primary/20 text-accent-secondary border border-accent-primary/40">
                    {auditProgress.status}
                  </span>
                  <span className="text-txt-primary font-bold">
                    Class: {auditProgress.currentClass}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-accent-secondary font-bold font-mono">{auditProgress.percent}%</span>
                  <Button variant="secondary" size="sm" data-testid="cancel-audit" disabled={cancelling} onClick={handleCancelAudit}>
                    {cancelling ? "Cancelling…" : "Cancel"}
                  </Button>
                </div>
              </div>
              <div className="w-full bg-bg-elevated rounded-full h-2 overflow-hidden">
                <div
                  className="bg-accent-primary h-2 rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(5, auditProgress.percent))}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-txt-muted font-mono">
                <span>Phase {auditProgress.step}/{auditProgress.total}</span>
                <span>{auditProgress.elapsed}s elapsed</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Target Attack Class Selector */}
      {availableClasses.length === 1 && (
        <p className="text-xs text-txt-muted">Attack class: <strong className="text-txt-primary">{availableClasses[0].class}</strong></p>
      )}
      {availableClasses.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto p-2.5 rounded-xl border border-border bg-bg-card scrollbar-thin">
          <span className="text-[11px] font-semibold text-txt-muted uppercase tracking-wider px-2 shrink-0">
            Target Attack Class:
          </span>
          {availableClasses.map((c) => {
            const isSelected = activeClass === c.class;
            return (
              <button
                key={c.class}
                onClick={() => setSelectedClass(c.class)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shrink-0 ${
                  isSelected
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
      )}

      {/* ========================================================================= */}
      {/* STEP 4 — FIVE DATASET SMELL HEURISTICS                                    */}
      {/* ========================================================================= */}
      {currentStep === "4_HEURISTICS" && classData && (
        <SmellsStep activeClass={activeClass} classData={classData} publishedData={publishedData} setCurrentStep={setCurrentStep} setShowPublished={setShowPublished} showPublished={showPublished} />
      )}

      {/* ========================================================================= */}
      {/* STEP 5 — BASELINE RANDOM FOREST MODEL                                     */}
      {/* ========================================================================= */}
      {currentStep === "5_BASELINE" && classData && (
        <BaselineStep auditConfig={auditConfig} classData={classData} setCurrentStep={setCurrentStep} />
      )}

      {/* ========================================================================= */}
      {/* STEP 6 — SHORTCUT FRAGILITY INDEX (SFI)                                   */}
      {/* ========================================================================= */}
      {currentStep === "6_SFI" && classData && (
        <SfiStep classData={classData} setCurrentStep={setCurrentStep} setShowMathDetails={setShowMathDetails} showMathDetails={showMathDetails} />
      )}

      {/* ========================================================================= */}
      {/* STEP 7 — GENERALISATION GAP INDEX (GGI)                                   */}
      {/* ========================================================================= */}
      {currentStep === "7_GGI" && classData && (
        <GgiStep classData={classData} navigate={navigate} setActiveStage={setActiveStage} setCurrentStep={setCurrentStep} />
      )}

      {/* ========================================================================= */}
      {/* SINGLE-CLASS DATASET MODE NOTICE (When no attack classes present)         */}
      {/* ========================================================================= */}
      {latestRunResult && (latestRunResult.is_single_class || availableClasses.length === 0) && currentStep !== "8_LOGS" && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-cyan-500/40 bg-cyan-950/20 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="info">SINGLE-CLASS BENCHMARK MODE</Badge>
                <h4 className="text-sm font-bold text-txt-primary">
                  "{latestRunResult.dataset?.benign_label || "BENIGN"}"-Only Traffic Profile
                </h4>
              </div>
              <span className="text-xs font-mono text-cyan-300">
                Run ID: {latestRunResult.run_id}
              </span>
            </div>

            <p className="text-xs text-txt-secondary leading-relaxed">
              This dataset contains only one class. Technical Data Quality (<code className="font-mono text-cyan-300">S_DQ</code>) profiling, missing/infinite value scans, duplicate row detection, and feature distributions are fully active. Supervised classification ML benchmarks, Shortcut Fragility Index (SFI), Generalization Gap Index (GGI), and attack heuristics (UGT, WL, HDF, PDD, TC) are marked <strong className="text-txt-primary">NOT APPLICABLE</strong> because there is no attack class to distinguish from benign traffic.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <Card className="p-4 space-y-3 bg-bg-card/70 border-border">
                <h5 className="text-xs font-bold text-txt-primary uppercase tracking-wider flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Evaluated Diagnostics (Available)
                </h5>
                <ul className="space-y-1.5 text-xs text-txt-secondary font-mono text-[11px]">
                  <li className="flex items-center justify-between">
                    <span>Missing Values & Null Counts:</span>
                    <Badge variant="success">EVALUATED</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>IEEE 754 Infinite (+/-Inf):</span>
                    <Badge variant="success">EVALUATED</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Duplicate Flow Vectors:</span>
                    <Badge variant="success">EVALUATED</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Zero-Variance Constants:</span>
                    <Badge variant="success">EVALUATED</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Feature Quartile Distributions:</span>
                    <Badge variant="success">EVALUATED</Badge>
                  </li>
                </ul>
              </Card>

              <Card className="p-4 space-y-3 bg-bg-card/70 border-border">
                <h5 className="text-xs font-bold text-txt-primary uppercase tracking-wider flex items-center gap-2">
                  <Info className="h-4 w-4 text-txt-muted" />
                  Attack Diagnostics (Not Applicable)
                </h5>
                <ul className="space-y-1.5 text-xs text-txt-secondary font-mono text-[11px]">
                  <li className="flex items-center justify-between">
                    <span>UGT Ephemeral Port Heuristic:</span>
                    <Badge variant="default">NOT APPLICABLE</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>WL Packet Length Repetition:</span>
                    <Badge variant="default">NOT APPLICABLE</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>HDF Feature Dominance:</span>
                    <Badge variant="default">NOT APPLICABLE</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Shortcut Fragility Index (SFI):</span>
                    <Badge variant="default">NOT APPLICABLE</Badge>
                  </li>
                  <li className="flex items-center justify-between">
                    <span>Supervised ML Classification:</span>
                    <Badge variant="default">NOT APPLICABLE</Badge>
                  </li>
                </ul>
              </Card>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setActiveStage("FINDINGS");
                  navigate("/findings");
                }}
              >
                VIEW FINDINGS & SCORES <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={() => setCurrentStep("8_LOGS")}
              >
                Inspect Audit Execution Logs
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 8 — STRUCTURED AUDIT EXECUTION LOGS & TRACEABILITY                    */}
      {/* ========================================================================= */}
      {currentStep === "8_LOGS" && (
        <LogsStep activeRunId={activeRunId} auditLogs={auditLogs} latestRunResult={latestRunResult} logStageFilter={logStageFilter} navigate={navigate} setActiveStage={setActiveStage} setCurrentStep={setCurrentStep} setLogStageFilter={setLogStageFilter} />
      )}
    </div>
  );
};
