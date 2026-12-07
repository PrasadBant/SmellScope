import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Upload, AlertTriangle, RefreshCw, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuditContext } from "@/stores/AuditContext";
import { api } from "@/api/client";
import { DatasetItem, DatasetProfile } from "@/types/api";
import { UploadStep } from "./UploadStep";
import { ValidationStep } from "./ValidationStep";
import { PreprocessingStep } from "./PreprocessingStep";
import { DatasetSubStep } from "./shared";
import { useRequestGuard, isAbortError } from "@/hooks/useRequestGuard";



export const DatasetScreen: React.FC = () => {
  const navigate = useNavigate();
  const {
    activeDatasetId,
    setActiveDatasetId,
    setActiveStage,
    datasetMetadata,
    setDatasetMetadata,
    datasetPreview,
    setDatasetPreview,
    datasetValidation,
    setDatasetValidation,
    auditConfig,
    setAuditConfig,
    viewMode,
  } = useAuditContext();

  const [currentStep, setCurrentStep] = useState<DatasetSubStep>("1_UPLOAD");
  const [datasetsList, setDatasetsList] = useState<DatasetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<DatasetProfile | null>(null);
  const nonNumericCells = Object.values(profile?.infinite_value_summary.non_numeric_cells_by_col ?? {}).reduce((a, b) => a + b, 0);
  const [uploading, setUploading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCategory, setErrorCategory] = useState<"LOAD_ERROR" | "PARAM_ERROR" | "SERVER_ERROR" | null>(null);
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  // Form parameters
  const [selectedId, setSelectedId] = useState<string>(activeDatasetId || "");
  const [labelCol, setLabelCol] = useState<string>(auditConfig?.labelCol || "Label");
  const [benignLabel, setBenignLabel] = useState<string>(auditConfig?.benignLabel || "BENIGN");
  const [seed, setSeed] = useState<number>(auditConfig?.seed ?? 42);
  const [maxRows, setMaxRows] = useState<number>(auditConfig?.maxRows ?? 20000);

  // Sync parameters with global auditConfig
  useEffect(() => {
    setAuditConfig({
      seed: Number.isInteger(seed) && seed >= 0 ? seed : 42,
      labelCol,
      benignLabel,
      maxRows,
    });
  }, [seed, labelCol, benignLabel, maxRows, setAuditConfig]);

  // Load available datasets on mount
  useEffect(() => {
    loadDatasetsList();
  }, []);

  // When selectedId changes, load details or clear
  useEffect(() => {
    if (selectedId) {
      setActiveDatasetId(selectedId);
      loadDatasetDetails(selectedId);
    } else {
      setActiveDatasetId(null);
      setDatasetMetadata(null);
      setDatasetPreview(null);
      setDatasetValidation(null);
    }
    setProfile(null);
  }, [selectedId]);

  const detailsGuard = useRequestGuard();
  const validationGuard = useRequestGuard();

  const loadDatasetsList = async () => {
    try {
      const list = await api.listDatasets();
      setDatasetsList(list);
    } catch (err: any) {
      console.error("Failed to list datasets:", err);
    }
  };

  const loadDatasetDetails = async (id: string) => {
    const ticket = detailsGuard();
    validationGuard(); // a validation still running for the previously selected dataset is now obsolete
    setValidating(false);
    setLoading(true);
    setErrorMsg(null);
    setErrorCategory(null);
    setDatasetMetadata(null);
    setDatasetPreview(null);
    setDatasetValidation(null);
    try {
      const meta = await api.getDatasetMetadata(id, ticket.signal);
      if (!ticket.isCurrent()) return;
      setDatasetMetadata(meta);
      const targetLabel = meta.label_col || labelCol;
      const targetBenign = meta.benign_label || benignLabel;
      if (meta.label_col) setLabelCol(meta.label_col);
      if (meta.benign_label) setBenignLabel(meta.benign_label);

      const prev = await api.getDatasetPreview(id, 25, ticket.signal);
      if (!ticket.isCurrent()) return;
      setDatasetPreview(prev);

      // Auto-validate standard benchmark samples
      if (meta.status === "validated" || (meta.label_col && meta.benign_label)) {
        runValidation(id, targetLabel, targetBenign);
      }
    } catch (err: any) {
      if (!ticket.isCurrent() || isAbortError(err)) return;
      setErrorCategory("LOAD_ERROR");
      setErrorMsg(err.message || "Failed to load dataset details");
    } finally {
      if (ticket.isCurrent()) setLoading(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setErrorMsg(null);
    setErrorCategory(null);
    setUploadSuccessMsg(null);
    try {
      const res = await api.uploadDataset(file, labelCol, benignLabel);
      await loadDatasetsList();
      setSelectedId(res.dataset_id);
      setActiveDatasetId(res.dataset_id);
      setUploadSuccessMsg(`Dataset uploaded successfully. Generated ID: ${res.dataset_id}`);
    } catch (err: any) {
      setErrorCategory("LOAD_ERROR");
      setErrorMsg(err.message || "File upload failed");
    } finally {
      setUploading(false);
    }
  };

  const runValidation = async (id: string, lbl: string, bng: string) => {
    if (!id) return;
    const ticket = validationGuard();
    setValidating(true);
    setErrorMsg(null);
    setErrorCategory(null);

    // Validate integer seed
    const effectiveSeed = Number.isInteger(seed) && seed >= 0 ? seed : 42;
    if (isNaN(seed) || seed < 0) {
      setErrorCategory("PARAM_ERROR");
      setErrorMsg("Random seed must be a non-negative integer (e.g. 42).");
      setValidating(false);
      return;
    }

    try {
      const valRes = await api.validateDataset(id, {
        label_col: lbl,
        benign_label: bng,
        seed: effectiveSeed,
        max_rows_per_class: maxRows,
      }, ticket.signal);
      if (!ticket.isCurrent()) return;
      setDatasetValidation(valRes);
      setProfile(null);
      if (valRes.valid) {
        api.getDatasetProfile(id, ticket.signal)
          .then((pr) => { if (ticket.isCurrent()) setProfile(pr); })
          .catch(() => { if (ticket.isCurrent()) setProfile(null); });
      }
      if (!valRes.valid) {
        setErrorCategory("PARAM_ERROR");
        setErrorMsg(
          valRes.warnings && valRes.warnings.length > 0
            ? valRes.warnings.join("; ")
            : "Validation parameters mismatch: verify that ground-truth column and benign class exist in schema."
        );
      }
    } catch (err: any) {
      if (!ticket.isCurrent() || isAbortError(err)) return;
      setErrorCategory("SERVER_ERROR");
      setErrorMsg(err.message || "Validation request failed");
      setDatasetValidation({
        valid: false,
        schema_id: "error",
        unique_classes: [],
        class_counts: {},
        column_roles: { dst_port: null, timestamp: null, group: null },
        warnings: [err.message || "Failed to validate dataset schema"],
      });
    } finally {
      if (ticket.isCurrent()) setValidating(false);
    }
  };

  const handleCopyHash = (hash: string) => {
    navigator.clipboard.writeText(hash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Top Workflow Stepper within Dataset Stage */}
      <div className="border-b border-border pb-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-accent-primary/10 border border-accent-primary/30 text-accent-secondary uppercase font-bold">
                Stage 01 · Dataset
              </span>
              <span className="text-xs text-txt-muted">Ingestion, Health Check & Preprocessing</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-txt-primary mt-1">
              Dataset Ingestion & Preparation
            </h1>
          </div>

          {/* Sub-step Selector */}
          <div className="flex items-center rounded-lg border border-border bg-bg-card p-1 text-xs">
            <button
              onClick={() => setCurrentStep("1_UPLOAD")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                currentStep === "1_UPLOAD"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 1 · Upload
            </button>
            <button
              onClick={() => setCurrentStep("2_VALIDATION")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                currentStep === "2_VALIDATION"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 2 · Health Check
            </button>
            <button
              onClick={() => setCurrentStep("3_PREPROCESSING")}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                currentStep === "3_PREPROCESSING"
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-txt-muted hover:text-txt-primary"
              }`}
            >
              Step 3 · Preprocessing
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-start gap-3 ${
            errorCategory === "PARAM_ERROR"
              ? "border-amber-800/80 bg-amber-950/40 text-amber-200"
              : "border-rose-800/80 bg-rose-950/40 text-rose-200"
          }`}
        >
          <AlertTriangle
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              errorCategory === "PARAM_ERROR" ? "text-amber-400" : "text-rose-400"
            }`}
          />
          <div className="space-y-2 flex-1">
            <div>
              <p className="font-bold text-sm">
                {errorCategory === "PARAM_ERROR"
                  ? "Validation Parameter Notice"
                  : errorCategory === "LOAD_ERROR"
                  ? "Dataset Loading Notice"
                  : "Validation Check Notice"}
              </p>
              <p className="leading-relaxed font-mono mt-0.5">{errorMsg}</p>
            </div>

            {/* Retry button for loading / network errors */}
            {errorCategory === "LOAD_ERROR" && (
              <div className="pt-2 flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-7 gap-1.5 bg-bg-card border-border text-txt-primary hover:bg-bg-elevated"
                  onClick={() => {
                    setErrorMsg(null);
                    setErrorCategory(null);
                    loadDatasetsList();
                    if (selectedId) {
                      loadDatasetDetails(selectedId);
                    }
                  }}
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry Connection
                </Button>
              </div>
            )}

            {/* Specialized educational guidance when single-class dataset is detected */}
            {errorMsg.includes("at least 2 distinct classes") && (
              <div className="pt-2 border-t border-amber-700/50 space-y-2 text-xs text-amber-200/90 font-sans">
                <div className="p-2.5 rounded-lg bg-amber-900/30 border border-amber-600/40 space-y-1">
                  <p className="font-semibold text-amber-100">
                    Why does SmellScope require at least 2 distinct classes?
                  </p>
                  <p className="leading-relaxed text-[11px] text-amber-200/80">
                    SmellScope is an intrusion detection benchmark auditor. Auditing dataset smells, decision boundaries, classification accuracy, False Positive Rates, and shortcut heuristics (UGT, SFI, GGI) requires both a benign baseline class and at least one target attack class.
                  </p>
                </div>

                <div className="p-2.5 rounded-lg bg-bg-card/60 border border-border space-y-1 text-txt-secondary text-[11px]">
                  <p className="font-semibold text-txt-primary">
                    Notice for CIC-IDS-2017 (<code className="font-mono text-accent-secondary">monday.csv</code>):
                  </p>
                  <p className="leading-relaxed">
                    In the CIC-IDS-2017 benchmark suite, Monday was captured as the <strong>benign baseline day only</strong> (all 371,624 flows are labeled <code className="font-mono text-txt-primary">BENIGN</code>, with 0 attacks). Attacks were introduced on other days:
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-txt-muted ml-1 font-mono text-[10px]">
                    <li><strong className="text-txt-primary">friday.csv:</strong> PortScan, DDoS, Botnet</li>
                    <li><strong className="text-txt-primary">wednesday.csv:</strong> DoS (Slowloris, GoldenEye, Hulk), Heartbleed</li>
                    <li><strong className="text-txt-primary">tuesday.csv:</strong> FTP-Patator, SSH-Patator</li>
                    <li><strong className="text-txt-primary">cic2017_sample_planted:</strong> Pre-loaded balanced sample with PortScan & Benign</li>
                  </ul>
                </div>

                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  <Button
                    variant="primary"
                    size="sm"
                    className="text-xs h-7 gap-1.5 font-bold"
                    onClick={() => {
                      setSelectedId("cic2017_sample_planted");
                      setActiveDatasetId("cic2017_sample_planted");
                      setCurrentStep("1_UPLOAD");
                    }}
                  >
                    Select Pre-Loaded Benchmark Sample (CIC-IDS-2017)
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-7 gap-1.5 bg-bg-card border-border text-txt-primary hover:bg-bg-elevated"
                    onClick={() => setCurrentStep("1_UPLOAD")}
                  >
                    Upload Another Capture Day
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 1 — UPLOAD DATASET                                                    */}
      {/* ========================================================================= */}
      {currentStep === "1_UPLOAD" && (
        <UploadStep benignLabel={benignLabel} copiedHash={copiedHash} datasetMetadata={datasetMetadata} datasetsList={datasetsList} handleCopyHash={handleCopyHash} handleFileUpload={handleFileUpload} labelCol={labelCol} runValidation={runValidation} selectedId={selectedId} setCurrentStep={setCurrentStep} setSelectedId={setSelectedId} uploadSuccessMsg={uploadSuccessMsg} uploading={uploading} />
      )}

      {/* ========================================================================= */}
      {/* STEP 2 — DATASET VALIDATION (Check Dataset Health)                          */}
      {/* ========================================================================= */}
      {currentStep === "2_VALIDATION" && (
        <ValidationStep benignLabel={benignLabel} datasetMetadata={datasetMetadata} datasetPreview={datasetPreview} datasetValidation={datasetValidation} labelCol={labelCol} nonNumericCells={nonNumericCells} profile={profile} runValidation={runValidation} seed={seed} selectedId={selectedId} setBenignLabel={setBenignLabel} setCurrentStep={setCurrentStep} setLabelCol={setLabelCol} setSeed={setSeed} validating={validating} />
      )}

      {/* ========================================================================= */}
      {/* STEP 3 — DATA PREPROCESSING (Prepare Your Dataset)                         */}
      {/* ========================================================================= */}
      {currentStep === "3_PREPROCESSING" && (
        <PreprocessingStep datasetMetadata={datasetMetadata} profile={profile} navigate={navigate} setActiveStage={setActiveStage} setCurrentStep={setCurrentStep} />
      )}
    </div>
  );
};
