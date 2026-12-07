import { DatasetMetadata } from "@/types/api";
import { ArrowRight, ShieldCheck, Check } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface PreprocessingStepProps {
  datasetMetadata: DatasetMetadata | null;
  navigate: (to: string) => void;
  setActiveStage: (stage: any) => void;
  setCurrentStep: any;
}

export const PreprocessingStep: React.FC<PreprocessingStepProps> = ({ datasetMetadata, navigate, setActiveStage, setCurrentStep }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card">
      <h3 className="text-base font-bold text-txt-primary">Prepare Your Dataset</h3>
      <p className="text-xs text-txt-muted mt-1 leading-relaxed">
        SmellScope prepares the data for analysis while preserving its original records and protecting the evaluation process.
      </p>
    </div>

    {/* Preprocessing Summary Grid */}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">Original Raw Rows</span>
        <p className="text-xl font-bold font-mono text-txt-primary">
          {datasetMetadata?.n_rows_raw?.toLocaleString() || datasetMetadata?.n_rows_loaded?.toLocaleString() || "0"}
        </p>
        <span className="text-[11px] text-txt-muted">Loaded from source file</span>
      </Card>

      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">Retained Rows</span>
        <p className="text-xl font-bold font-mono text-status-success">
          {datasetMetadata?.n_rows_loaded?.toLocaleString() || "0"}
        </p>
        <span className="text-[11px] text-txt-muted">Valid for 60/20/20 partitioning</span>
      </Card>

      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">Rows Without a Label</span>
        <p className="text-xl font-bold font-mono text-txt-muted">
          {datasetMetadata?.dropped_inf_nan || 0}
        </p>
        <span className="text-[11px] text-txt-muted">Excluded (no class label)</span>
      </Card>

      <Card className="p-4 space-y-1">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">Feature Count</span>
        <p className="text-xl font-bold font-mono text-accent-secondary">
          {datasetMetadata?.columns.length || 0}
        </p>
        <span className="text-[11px] text-txt-muted">Numeric continuous dimensions</span>
      </Card>
    </div>

    {/* Sealed Boundaries & Preprocessing Protocol Card */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-status-success" />
          Sealed Preprocessing Boundaries & Split Protocol
        </CardTitle>
        <CardDescription>
          Learned preprocessing transformations are fit strictly on the training partition to prevent data leakage.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="font-bold text-txt-primary block">Training Partition (60%)</span>
            <p className="text-[11px] text-txt-muted leading-relaxed">
              Fit-only boundary. All standard scalers, quantile transforms, and median imputations are learned exclusively on this split.
            </p>
          </div>
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="font-bold text-txt-primary block">Validation Partition (20%)</span>
            <p className="text-[11px] text-txt-muted leading-relaxed">
              Used for hyperparameter verification and Monte Carlo null calibration without compromising test isolation.
            </p>
          </div>
          <div className="p-3 rounded-lg border border-status-success/40 bg-status-success/5 space-y-1">
            <span className="font-bold text-status-success block">Locked Test Partition (20%)</span>
            <p className="text-[11px] text-txt-muted leading-relaxed">
              Strictly isolated and cryptographically fingerprinted. Never accessed during fitting, threshold search, or exploratory remediation.
            </p>
          </div>
        </div>

        {/* Class Distribution Breakdown */}
        <div className="pt-2">
          <h5 className="text-xs font-bold text-txt-primary uppercase tracking-wider mb-2">
            Preprocessed Class Distribution
          </h5>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {Object.entries(datasetMetadata?.class_counts || {}).map(([cls, count]) => {
              const total = datasetMetadata?.n_rows_loaded || 1;
              const pct = ((count / total) * 100).toFixed(1);
              const isBenign = cls === datasetMetadata?.benign_label;
              return (
                <div key={cls} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-txt-primary">{cls}</span>
                    <span className="font-mono text-txt-muted">
                      {count.toLocaleString()} flows ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-bg-elevated rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isBenign ? "bg-accent-secondary" : "bg-accent-primary"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <Button
        variant="outline"
        size="md"
        onClick={() => setCurrentStep("2_VALIDATION")}
      >
        Back to Health Check
      </Button>
      <Button
        variant="primary"
        size="md"
        className="gap-2 font-bold"
        onClick={() => {
          setActiveStage("AUDIT");
          navigate("/audit");
        }}
      >
        CONTINUE TO AUDIT <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  </div>
);
