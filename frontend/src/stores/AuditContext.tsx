import React, { createContext, useContext, useState, useEffect } from "react";
import { DatasetItem, RunResult, AuditStatus, DatasetMetadata, DatasetPreview, DatasetValidateResponse } from "@/types/api";
import { api } from "@/api/client";

export type WorkflowStage =
  | "HOME"
  | "DATASET"
  | "AUDIT"
  | "FINDINGS"
  | "IMPROVEMENT"
  | "COMPARISON"
  | "REMEDIATION"
  | "REPORTS"
  // Legacy aliases for backward-compatibility
  | "INGEST"
  | "OVERVIEW"
  | "MATRIX"
  | "DIAGNOSE"
  | "REMEDIATE"
  | "VERIFY";

export interface AuditConfig {
  seed: number;
  labelCol: string;
  benignLabel: string;
  maxRows: number;
}

interface AuditContextType {
  activeDatasetId: string | null;
  setActiveDatasetId: (id: string | null) => void;
  activeRunId: string | null;
  setActiveRunId: (id: string | null) => void;
  selectedClass: string | null;
  setSelectedClass: (cls: string | null) => void;
  activeStage: WorkflowStage;
  setActiveStage: (stage: WorkflowStage) => void;
  latestRunResult: RunResult | null;
  setLatestRunResult: (res: RunResult | null) => void;
  activeStatus: AuditStatus | null;
  setActiveStatus: (st: AuditStatus | null) => void;

  // Dataset Stage Caching & Validation
  datasetMetadata: DatasetMetadata | null;
  setDatasetMetadata: (meta: DatasetMetadata | null) => void;
  datasetPreview: DatasetPreview | null;
  setDatasetPreview: (prev: DatasetPreview | null) => void;
  datasetValidation: DatasetValidateResponse | null;
  setDatasetValidation: (val: DatasetValidateResponse | null) => void;

  // Validation & Audit Parameters
  auditConfig: AuditConfig;
  setAuditConfig: React.Dispatch<React.SetStateAction<AuditConfig>>;

  // Remediation Workflow Status (Decoupled & Optional)
  remediationSkipped: boolean;
  setRemediationSkipped: (skipped: boolean) => void;

  // User experience preferences
  viewMode: "basic" | "advanced";
  setViewMode: (mode: "basic" | "advanced") => void;
  onboardingDismissed: boolean;
  setOnboardingDismissed: (dismissed: boolean) => void;
  resetAuditState: () => void;
  isHydrating: boolean;
}

const AuditContext = createContext<AuditContextType | undefined>(undefined);

export const AuditProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeDatasetId, _setActiveDatasetId] = useState<string | null>(() => {
    return localStorage.getItem("smellscope_active_dataset") || null;
  });
  const [activeRunId, setActiveRunId] = useState<string | null>(() => {
    return localStorage.getItem("smellscope_active_run") || null;
  });
  const [selectedClass, setSelectedClass] = useState<string | null>(() => {
    return localStorage.getItem("smellscope_selected_class") || null;
  });
  const [activeStage, setActiveStage] = useState<WorkflowStage>("HOME");
  const [latestRunResult, setLatestRunResult] = useState<RunResult | null>(null);
  const [activeStatus, setActiveStatus] = useState<AuditStatus | null>(null);
  const [isHydrating, setIsHydrating] = useState<boolean>(true);

  // Dataset Stage State
  const [datasetMetadata, setDatasetMetadata] = useState<DatasetMetadata | null>(null);
  const [datasetPreview, setDatasetPreview] = useState<DatasetPreview | null>(null);
  const [datasetValidation, setDatasetValidation] = useState<DatasetValidateResponse | null>(null);

  // Validation & Audit Parameters
  const [auditConfig, setAuditConfig] = useState<AuditConfig>(() => ({
    seed: 42,
    labelCol: "Label",
    benignLabel: "BENIGN",
    maxRows: 20000,
  }));

  // Remediation State
  const [remediationSkipped, setRemediationSkipped] = useState<boolean>(false);

  const [viewMode, setViewMode] = useState<"basic" | "advanced">(() => {
    return (localStorage.getItem("smellscope_view_mode") as "basic" | "advanced") || "basic";
  });

  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    return localStorage.getItem("smellscope_onboarding_dismissed") === "true";
  });

  // When dataset changes, invalidate stale audit results and downstream states
  // Incremented whenever the user changes dataset or resets the audit, so a slow hydration started earlier
  // cannot overwrite the newer selection when its response finally arrives.
  const selectionEpoch = React.useRef(0);
  const setActiveDatasetId = (id: string | null) => {
    if (id !== activeDatasetId) {
      selectionEpoch.current += 1;
      setLatestRunResult(null);
      setActiveRunId(null);
      setActiveStatus(null);
      setDatasetMetadata(null);
      setDatasetPreview(null);
      setDatasetValidation(null);
      setRemediationSkipped(false);
    }
    _setActiveDatasetId(id);
  };

  const resetAuditState = () => {
    selectionEpoch.current += 1;
    setLatestRunResult(null);
    setActiveRunId(null);
    setActiveStatus(null);
    setRemediationSkipped(false);
    localStorage.removeItem("smellscope_active_run");
  };

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem("smellscope_active_dataset", activeDatasetId);
    } else {
      localStorage.removeItem("smellscope_active_dataset");
    }
  }, [activeDatasetId]);

  useEffect(() => {
    if (activeRunId) localStorage.setItem("smellscope_active_run", activeRunId);
    else localStorage.removeItem("smellscope_active_run");
  }, [activeRunId]);

  useEffect(() => {
    if (selectedClass) localStorage.setItem("smellscope_selected_class", selectedClass);
  }, [selectedClass]);

  useEffect(() => {
    localStorage.setItem("smellscope_view_mode", viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem("smellscope_onboarding_dismissed", String(onboardingDismissed));
  }, [onboardingDismissed]);

  // Global hydration of completed audit records on initial application load
  useEffect(() => {
    let cancelled = false;
    const epochAtStart = selectionEpoch.current;
    const hydrateActiveRun = async () => {
      try {
        let runIdToLoad = activeRunId;
        let datasetIdOfRun: string | null = null;
        if (!runIdToLoad) {
          const list: AuditStatus[] = await api.listAudits();
          const completed = list.find((a: AuditStatus) => a.status === "COMPLETED");
          if (completed) {
            runIdToLoad = completed.run_id;
            datasetIdOfRun = completed.dataset_id;
          }
        }
        if (runIdToLoad && !latestRunResult) {
          const res = await api.getAuditResults(runIdToLoad);
          if (!cancelled && selectionEpoch.current === epochAtStart) {
            setActiveRunId(runIdToLoad);
            setLatestRunResult(res);
            // Keep the sidebar/context truthful: a restored run belongs to a known dataset.
            if (datasetIdOfRun && !activeDatasetId) _setActiveDatasetId(datasetIdOfRun);
          }
        }
      } catch (err) {
        // Ignore background hydration failures
      } finally {
        if (!cancelled) {
          setIsHydrating(false);
        }
      }
    };
    hydrateActiveRun();
    return () => {
      cancelled = true;
    };
  }, []);

  // The selection is only meaningful if that class exists in the current result; otherwise the first
  // audited class applies. Screens therefore never label results with a class the run does not contain.
  const runClasses: string[] = (latestRunResult?.classes ?? []).map((c: any) => c.class);
  const effectiveSelectedClass = selectedClass && runClasses.includes(selectedClass) ? selectedClass : runClasses[0] ?? null;

  return (
    <AuditContext.Provider
      value={{
        activeDatasetId,
        setActiveDatasetId,
        activeRunId,
        setActiveRunId,
        selectedClass: effectiveSelectedClass,
        setSelectedClass,
        activeStage,
        setActiveStage,
        latestRunResult,
        setLatestRunResult,
        activeStatus,
        setActiveStatus,
        datasetMetadata,
        setDatasetMetadata,
        datasetPreview,
        setDatasetPreview,
        datasetValidation,
        setDatasetValidation,
        auditConfig,
        setAuditConfig,
        remediationSkipped,
        setRemediationSkipped,
        viewMode,
        setViewMode,
        onboardingDismissed,
        setOnboardingDismissed,
        resetAuditState,
        isHydrating,
      }}
    >
      {children}
    </AuditContext.Provider>
  );
};

export const useAuditContext = () => {
  const context = useContext(AuditContext);
  if (!context) {
    throw new Error("useAuditContext must be used within an AuditProvider");
  }
  return context;
};
