import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Database, Microscope, Wrench, ShieldCheck, Activity } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuditContext, WorkflowStage } from "@/stores/AuditContext";
import { api } from "@/api/client";
import { AuditStatus } from "@/types/api";
import { cn } from "@/utils/cn";

type Tone = "done" | "todo" | "attention" | "running";

interface Row {
  key: string;
  icon: React.ReactNode;
  label: string;
  tone: Tone;
  headline: string;
  detail?: string;
  to: string;
  action: string;
}

const STAGE_FOR: Record<string, WorkflowStage> = {
  "/dataset": "DATASET", "/audit": "AUDIT", "/findings": "FINDINGS", "/improvement": "IMPROVEMENT",
  "/remediation": "REMEDIATION", "/comparison": "COMPARISON", "/reports": "REPORTS",
};

const TONE_DOT: Record<Tone, string> = {
  done: "bg-status-success",
  todo: "bg-txt-muted",
  attention: "bg-status-warning",
  running: "bg-accent-primary animate-pulse",
};

/**
 * Overview: where the work stands and the one thing to do next. Every line is derived from the
 * backend's own state (audit result, repair views, recorded final evaluations); nothing is invented.
 */
export const HomeScreen: React.FC = () => {
  const navigate = useNavigate();
  const { activeDatasetId, activeRunId, setActiveRunId, setActiveStage, latestRunResult, setLatestRunResult } = useAuditContext();
  const [audits, setAudits] = useState<AuditStatus[]>([]);
  const [repairApplied, setRepairApplied] = useState<boolean | null>(null);
  const [finalCount, setFinalCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const list = await api.listAudits();
        if (!live) return;
        setAudits(list);
        const target = activeRunId || list.find((a) => a.status === "COMPLETED")?.run_id || null;
        if (target && !activeRunId) setActiveRunId(target);
        if (target) {
          const [res, views, finals] = await Promise.allSettled([
            api.getAuditResults(target),
            api.getRemediationViews(target),
            api.getFinalEvaluations(target),
          ]);
          if (!live) return;
          if (res.status === "fulfilled") setLatestRunResult(res.value);
          setRepairApplied(views.status === "fulfilled" ? (views.value.views?.length ?? 0) > 1 : null);
          setFinalCount(finals.status === "fulfilled" ? (finals.value.finalized_count ?? 0) : null);
        }
      } catch (err) {
        console.error("Failed to load overview state", err);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [activeRunId]);

  const go = (to: string, stage: WorkflowStage) => {
    setActiveStage(stage);
    navigate(to);
  };

  const running = audits.find((a) => a.status === "RUNNING" || a.status === "QUEUED");
  const result = activeRunId ? latestRunResult : null;
  const classes = (result?.classes ?? []) as any[];
  const evaluated = classes.filter((c) => c.sfi && c.sfi.sfi_top !== null && c.sfi.sfi_top !== undefined);
  const flagged = classes.filter((c) => c.sfi?.flag);

  const datasetRow: Row = result
    ? {
        key: "dataset", icon: <Database className="h-4 w-4" />, label: "Dataset", tone: "done",
        headline: result.dataset.name,
        detail: `${result.dataset.n_rows_loaded.toLocaleString()} rows analysed, ${classes.length} attack class${classes.length === 1 ? "" : "es"}`,
        to: "/dataset", action: "Change",
      }
    : activeDatasetId
    ? { key: "dataset", icon: <Database className="h-4 w-4" />, label: "Dataset", tone: "done", headline: activeDatasetId, detail: "Selected, not audited yet", to: "/dataset", action: "Review" }
    : { key: "dataset", icon: <Database className="h-4 w-4" />, label: "Dataset", tone: "todo", headline: "No dataset selected", detail: "Upload a CSV or Parquet file, or use a bundled benchmark.", to: "/dataset", action: "Choose" };

  const auditRow: Row = running
    ? { key: "audit", icon: <Activity className="h-4 w-4" />, label: "Audit", tone: "running", headline: `Running (${Math.round(running.progress_percent)}%)`, detail: running.current_class ? `Class ${running.current_class}` : undefined, to: "/audit", action: "Watch" }
    : result
    ? { key: "audit", icon: <Activity className="h-4 w-4" />, label: "Audit", tone: "done", headline: "Completed", detail: `Run ${result.run_id}`, to: "/audit", action: "Open" }
    : { key: "audit", icon: <Activity className="h-4 w-4" />, label: "Audit", tone: "todo", headline: "Not run", detail: "The audit measures five dataset smells, shortcut fragility and a generalisation gap.", to: "/audit", action: "Start" };

  const findingsRow: Row = result
    ? flagged.length > 0
      ? { key: "findings", icon: <Microscope className="h-4 w-4" />, label: "Findings", tone: "attention", headline: `${flagged.length} of ${evaluated.length} evaluated classes flagged`, detail: `Met every condition of the preregistered shortcut rule: ${flagged.map((c) => c.class).join(", ")}`, to: "/findings", action: "Review" }
      : { key: "findings", icon: <Microscope className="h-4 w-4" />, label: "Findings", tone: "done", headline: evaluated.length ? `No class flagged (${evaluated.length} evaluated)` : "Shortcut test not evaluated", detail: "Not flagged is not proof of a clean dataset: check the smell scores and sample sizes.", to: "/findings", action: "Review" }
    : { key: "findings", icon: <Microscope className="h-4 w-4" />, label: "Findings", tone: "todo", headline: "Available after an audit", to: "/findings", action: "Open" };

  const improvementRow: Row = !result
    ? { key: "improvement", icon: <Wrench className="h-4 w-4" />, label: "Improvement", tone: "todo", headline: "Available after an audit", to: "/improvement", action: "Open" }
    : repairApplied
    ? { key: "improvement", icon: <Wrench className="h-4 w-4" />, label: "Improvement", tone: "done", headline: "A repair is applied", detail: "The original dataset is unchanged; the repair is a reversible training view.", to: "/remediation", action: "Manage" }
    : { key: "improvement", icon: <Wrench className="h-4 w-4" />, label: "Improvement", tone: "todo", headline: "No repair applied", detail: "Recommendations are derived from the measured findings.", to: "/improvement", action: "Review" };

  const verificationRow: Row = !result
    ? { key: "verification", icon: <ShieldCheck className="h-4 w-4" />, label: "Verification", tone: "todo", headline: "Available after an audit", to: "/comparison", action: "Open" }
    : finalCount
    ? { key: "verification", icon: <ShieldCheck className="h-4 w-4" />, label: "Verification", tone: "done", headline: `Final evaluation recorded (${finalCount})`, detail: "The locked test set was scored; results are listed with each protocol.", to: "/comparison", action: "Open" }
    : { key: "verification", icon: <ShieldCheck className="h-4 w-4" />, label: "Verification", tone: "todo", headline: repairApplied ? "Not verified yet" : "Final evaluation not performed", detail: repairApplied ? "Compare the original and repaired data on validation, then run the final evaluation once." : "The locked test set has not been read.", to: "/comparison", action: repairApplied ? "Verify" : "Open" };

  const rows = [datasetRow, auditRow, findingsRow, improvementRow, verificationRow];

  const next = (() => {
    if (running) return { label: "Watch the running audit", to: "/audit", why: "An audit is in progress." };
    if (!result && !activeDatasetId) return { label: "Choose a dataset", to: "/dataset", why: "Everything starts from a dataset." };
    if (!result) return { label: "Run the audit", to: "/audit", why: "The dataset has not been audited." };
    if (repairApplied && !finalCount) return { label: "Verify the improvement", to: "/comparison", why: "A repair is applied but not yet verified." };
    if (!repairApplied) return { label: "Review findings", to: "/findings", why: "Read the evidence, then decide whether to repair." };
    return { label: "Generate the report", to: "/reports", why: "The work is verified; record it." };
  })();

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-10">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-txt-primary">Overview</h1>
        <p className="text-sm text-txt-secondary">
          Is this NIDS benchmark dataset trustworthy? SmellScope looks for design problems and shortcuts that inflate model results.
        </p>
      </header>

      <section className="surface-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" aria-label="Next action">
        <div>
          <p className="text-[11px] uppercase tracking-wider font-semibold text-txt-muted">Next</p>
          <p className="text-sm text-txt-secondary">{next.why}</p>
        </div>
        <Button variant="primary" size="md" className="gap-2 font-semibold" onClick={() => go(next.to, STAGE_FOR[next.to] ?? "HOME")} data-testid="next-action">
          {next.label} <ArrowRight className="h-4 w-4" />
        </Button>
      </section>

      <section className="surface-card divide-y divide-border" aria-label="Status" aria-busy={loading}>
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-3 p-3.5" data-testid={`status-${r.key}`}>
            <span className="text-txt-muted shrink-0" aria-hidden>{r.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className={cn("h-2 w-2 rounded-full shrink-0", TONE_DOT[r.tone])} aria-hidden />
                <span className="text-[11px] uppercase tracking-wider font-semibold text-txt-muted">{r.label}</span>
              </div>
              <p className="text-sm font-semibold text-txt-primary truncate" title={r.headline}>{r.headline}</p>
              {r.detail && <p className="text-xs text-txt-muted">{r.detail}</p>}
            </div>
            <Button variant="outline" size="sm" onClick={() => go(r.to, STAGE_FOR[r.to] ?? "HOME")}>
              {r.action}
            </Button>
          </div>
        ))}
      </section>
    </div>
  );
};
