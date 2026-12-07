import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { BarChart2, Lock, ArrowRight, Loader2, Download, CheckCircle2, Wrench, Save, Database } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FinalEvaluationPanel } from "./FinalEvaluationPanel";
import { EmptyState } from "@/components/ui/EmptyState";
import { useAuditContext } from "@/stores/AuditContext";
import { api } from "@/api/client";
import { cn } from "@/utils/cn";
import { ScoresComparison } from "./ScoresComparison";
import { VerdictSection } from "./VerdictSection";
import { ChangeDetails } from "./ChangeDetails";
import { DataQualityCard } from "./DataQualityCard";
import { ModelPerformanceCard } from "./ModelPerformanceCard";
import { LineageCard } from "./LineageCard";
import { ModelExportCard } from "./ModelExportCard";
import { InterpretationCard } from "./InterpretationCard";
import { SaveModelDialog } from "./SaveModelDialog";
import { ModelRegistryDialog } from "./ModelRegistryDialog";
import { ComparisonData } from "./shared";
import { useRequestGuard, isAbortError } from "@/hooks/useRequestGuard";



export const ComparisonScreen: React.FC = () => {
  const navigate = useNavigate();
  const { activeRunId, activeDatasetId, isHydrating, latestRunResult } = useAuditContext();

  const [data, setData] = useState<ComparisonData | null>(null);
  const [loading, setLoading] = useState(false);
  const [notAvailable, setNotAvailable] = useState(false);

  // Model Persistence & Registry States (Phase 13)
  const [savingModel, setSavingModel] = useState(false);
  const [savedModelInfo, setSavedModelInfo] = useState<any | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [modelNameInput, setModelNameInput] = useState("");
  const [modelNotesInput, setModelNotesInput] = useState("");
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [showRegistryDialog, setShowRegistryDialog] = useState(false);
  const [savedModelsList, setSavedModelsList] = useState<any[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [compatibilityResult, setCompatibilityResult] = useState<Record<string, any>>({});
  const [verifyingModelId, setVerifyingModelId] = useState<string | null>(null);

  const fetchModels = async () => {
    setLoadingModels(true);
    try {
      const list = await api.listModels();
      setSavedModelsList(list);
    } catch (e) {
      console.warn("Could not list models:", e);
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSaveModel = async () => {
    if (!activeRunId) return;
    setSavingModel(true);
    setSaveError(null);
    try {
      const saved = await api.saveModel(
        activeRunId,
        modelNameInput.trim() || `RandomForest-${activeRunId.slice(-6)}`,
        modelNotesInput.trim() || undefined
      );
      setSavedModelInfo(saved);
      setShowSaveDialog(false);
      fetchModels();
    } catch (err: any) {
      setSaveError(err.message || "Failed to save trained model");
    } finally {
      setSavingModel(false);
    }
  };

  const handleVerifyCompatibility = async (modelId: string) => {
    setVerifyingModelId(modelId);
    try {
      const comp = await api.verifyModelCompatibility(modelId, activeDatasetId || undefined);
      setCompatibilityResult((prev) => ({ ...prev, [modelId]: comp }));
    } catch (e: any) {
      setCompatibilityResult((prev) => ({
        ...prev,
        [modelId]: { compatible: false, message: e.message || "Verification failed" },
      }));
    } finally {
      setVerifyingModelId(null);
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    try {
      await api.deleteModel(modelId);
      if (savedModelInfo?.model_id === modelId) {
        setSavedModelInfo(null);
      }
      fetchModels();
    } catch (e: any) {
      alert("Failed to delete model: " + e.message);
    }
  };

  const compareGuard = useRequestGuard();
  useEffect(() => {
    if (isHydrating && !latestRunResult) return;
    setData(null); // a different run or view must never show the previous comparison
    if (!activeRunId) return;
    const ticket = compareGuard();
    setLoading(true);
    setNotAvailable(false);
    api
      .getDatasetComparison(activeRunId, undefined, ticket.signal)
      .then((res) => { if (ticket.isCurrent()) setData(res as ComparisonData); })
      .catch((e: any) => {
        if (!ticket.isCurrent() || isAbortError(e)) return;
        if (e.message?.includes("404") || e.message?.includes("not found") || e.message?.includes("No corrected")) {
          setNotAvailable(true);
        }
      })
      .finally(() => { if (ticket.isCurrent()) setLoading(false); });
  }, [activeRunId, isHydrating, latestRunResult, compareGuard]);

  if (isHydrating && !latestRunResult) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-accent-secondary" />
      </div>
    );
  }

  if (!activeRunId) {
    return (
      <EmptyState
        icon={BarChart2}
        title="No Audit Active"
        description="Complete an audit and apply repairs to see the before/after dataset comparison."
      >
        <Button variant="primary" onClick={() => navigate("/audit")}>
          Go to Audit <ArrowRight className="h-3.5 w-3.5 ml-1" />
        </Button>
      </EmptyState>
    );
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-3 text-txt-muted">
        <Loader2 className="h-6 w-6 animate-spin text-accent-secondary" />
        <span className="text-sm">Computing comparison…</span>
      </div>
    );
  }

  // With no repair in force (never applied, or rolled back) original and "corrected" are the same data:
  // showing zero-change tables and a Download button that has nothing to download would mislead.
  const noActiveRepair = !!data && (data.applied_transformations?.length ?? 0) === 0;

  if (notAvailable || !data || noActiveRepair) {
    return (
      <div className="space-y-6 max-w-6xl mx-auto">
        <EmptyState
          icon={BarChart2}
          title="No Repair Applied"
          description="Apply repair recommendations in the Improvement Centre to compare the original and the corrected dataset. You can still run the final evaluation on the original data below."
        >
          <Button variant="primary" onClick={() => navigate("/improvement")}>
            <Wrench className="h-3.5 w-3.5 mr-1" />
            Go to Improvement Centre
          </Button>
        </EmptyState>
        {/* Without any repair the original data can still be evaluated once for reporting. */}
        <FinalEvaluationPanel runId={activeRunId} />
      </div>
    );
  }

  const dq = data.data_quality;
  const ml = data.ml_benchmark;
  const integrity = data.test_integrity;
  const lineage = data.view_lineage;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BarChart2 className="h-5 w-5 text-accent-secondary" />
            <h1 className="text-lg font-bold text-txt-primary">Dataset Comparison & Model Deployment</h1>
          </div>
          <p className="text-sm text-txt-muted">
            Original vs Corrected: data quality, ML benchmark on the validation partition, and reusable model export. The locked test set is used only in the final evaluation below.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => {
              fetchModels();
              setShowRegistryDialog(true);
            }}
          >
            <Database className="h-3.5 w-3.5" />
            Saved Models Registry
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs text-accent-secondary border-accent-primary/40 bg-accent-primary/10"
            onClick={() => setShowSaveDialog(true)}
          >
            <Save className="h-3.5 w-3.5" />
            Save Trained Model
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="gap-2 text-xs"
            onClick={() => window.open(api.getDownloadUrl(activeRunId), "_blank")}
          >
            <Download className="h-3.5 w-3.5" />
            Download Dataset
          </Button>
        </div>
      </div>

      {/* Locked Test Set Banner */}
      <div
        className={cn(
          "rounded-xl border p-4 flex items-center gap-3",
          integrity.same_test_ids ? "border-emerald-500/40 bg-emerald-500/10" : "border-red-500/40 bg-red-500/10"
        )}
        data-testid="test-integrity-banner"
      >
        <Lock className={cn("h-5 w-5 shrink-0", integrity.same_test_ids ? "text-emerald-400" : "text-red-400")} />
        <div className="flex-1">
          <p className={cn("text-sm font-bold", integrity.same_test_ids ? "text-emerald-300" : "text-red-300")}>
            {!integrity.same_test_ids
              ? "⚠ Evaluation rows differ: comparison is not valid"
              : integrity.evaluation_partition === "test"
              ? "🔒 Locked test set verified"
              : "Development comparison on the validation partition"}
          </p>
          <p className="text-xs text-txt-muted mt-0.5">
            same_test_ids = {String(integrity.same_test_ids)} ·{" "}
            {integrity.test_sample_count.toLocaleString()} {integrity.evaluation_partition === "test" ? "locked test" : "validation"} rows, identical for both models ·{" "}
            split_hash: <span className="font-mono">{integrity.split_hash?.slice(0, 12)}…</span>
          </p>
        </div>
        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
      </div>

      {/* Scientific Trust & Quality Scores Comparison */}
      {data.scores && (
        <ScoresComparison scores={data.scores} />
      )}

      {/* Evidence-based verdict & exact changes */}
      {data.scientific_verdict && (
        <VerdictSection verdict={data.scientific_verdict} reaudit={data.reaudit} />
      )}

      {data.row_diff && data.feature_diff && (
        <ChangeDetails rowDiff={data.row_diff} featureDiff={data.feature_diff} transformations={data.applied_transformations || []} />
      )}

      {/* Data Quality Comparison */}
        <DataQualityCard dq={dq} />

      {/* ML Performance Comparison */}
        <ModelPerformanceCard ml={ml} />

      {/* View Lineage */}
        <LineageCard lineage={lineage} />

      {/* Reusable Model Persistence & Export Bundle (Phase 13) */}
        <ModelExportCard fetchModels={fetchModels} savedModelInfo={savedModelInfo} setShowRegistryDialog={setShowRegistryDialog} setShowSaveDialog={setShowSaveDialog} />

      <FinalEvaluationPanel runId={activeRunId} />

      {/* Section E: Evidence-Based Final Interpretation */}
        <InterpretationCard integrity={integrity} lineage={lineage} />

      {/* Download CTA */}
      <div className="rounded-xl border border-accent-primary/30 bg-accent-primary/5 p-5 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-txt-primary">Corrected Dataset Ready</h3>
          <p className="text-xs text-txt-muted mt-0.5">
            Download the repaired CSV with verified test-set integrity.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => navigate("/reports")}
          >
            Continue to Reports <ArrowRight className="h-4 w-4" />
          </Button>
          <Button
            variant="primary"
            className="gap-2"
            onClick={() => window.open(api.getDownloadUrl(activeRunId), "_blank")}
          >
            <Download className="h-4 w-4" />
            Download Corrected Dataset
          </Button>
        </div>
      </div>

      {/* Save Model Modal Dialog */}
      {showSaveDialog && (
        <SaveModelDialog activeRunId={activeRunId} data={data} handleSaveModel={handleSaveModel} modelNameInput={modelNameInput} modelNotesInput={modelNotesInput} saveError={saveError} savingModel={savingModel} setModelNameInput={setModelNameInput} setModelNotesInput={setModelNotesInput} setShowSaveDialog={setShowSaveDialog} />
      )}

      {/* Saved Models Registry Modal Dialog */}
      {showRegistryDialog && (
        <ModelRegistryDialog compatibilityResult={compatibilityResult} handleDeleteModel={handleDeleteModel} handleVerifyCompatibility={handleVerifyCompatibility} loadingModels={loadingModels} savedModelsList={savedModelsList} setShowRegistryDialog={setShowRegistryDialog} verifyingModelId={verifyingModelId} />
      )}
    </div>
  );
};
