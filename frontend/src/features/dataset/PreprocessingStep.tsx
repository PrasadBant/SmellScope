import { DatasetMetadata, DatasetProfile } from "@/types/api";
import { ArrowRight, ShieldCheck, Check } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface PreprocessingStepProps {
  datasetMetadata: DatasetMetadata | null;
  profile?: DatasetProfile | null;
  navigate: (to: string) => void;
  setActiveStage: (stage: any) => void;
  setCurrentStep: any;
}

const n = (v: number | undefined | null) => (v === undefined || v === null ? "—" : v.toLocaleString());

export const PreprocessingStep: React.FC<PreprocessingStepProps> = ({ datasetMetadata, profile, navigate, setActiveStage, setCurrentStep }) => {
  const m = datasetMetadata;
  const raw = m?.n_rows_raw;
  const loaded = m?.n_rows_loaded;
  const unlabeled = m?.rows_dropped_missing_label ?? 0;
  const sampledOut = m?.rows_sampled_out ?? 0;
  const cap = m?.max_rows_per_class;
  const inf = profile?.infinite_value_summary;
  const nonNumeric = Object.values(inf?.non_numeric_cells_by_col ?? {}).reduce((a, b) => a + b, 0);
  const missing = profile?.missing_value_summary?.total_cells;
  return (
  <div className="space-y-6" data-testid="preprocessing-step">
    <div className="p-4 rounded-xl border border-border bg-bg-card">
      <h3 className="text-base font-bold text-txt-primary">Prepare Your Dataset</h3>
      <p className="text-xs text-txt-muted mt-1 leading-relaxed">
        Your file is never modified. SmellScope reads it, removes only rows that cannot be used, and learns any imputation or
        scaling from the training partition alone.
      </p>
    </div>

    {/* Row accounting: every raw row is either analysed or listed as removed with its reason */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">What happened to your rows</CardTitle>
      </CardHeader>
      <CardContent className="p-4">
        <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div data-testid="rows-raw"><dt className="uppercase font-bold text-txt-muted tracking-wider text-[10px]">Rows in file</dt><dd className="text-xl font-bold font-mono text-txt-primary">{n(raw)}</dd></div>
          <div data-testid="rows-unlabeled"><dt className="uppercase font-bold text-txt-muted tracking-wider text-[10px]">Removed: no label</dt><dd className="text-xl font-bold font-mono text-txt-primary">{n(unlabeled)}</dd></div>
          <div data-testid="rows-sampled"><dt className="uppercase font-bold text-txt-muted tracking-wider text-[10px]">Removed: per-class cap</dt><dd className="text-xl font-bold font-mono text-txt-primary">{n(sampledOut)}</dd><span className="text-[11px] text-txt-muted">{cap ? `seeded sample, at most ${cap.toLocaleString()} per class` : "no cap"}</span></div>
          <div data-testid="rows-analysed"><dt className="uppercase font-bold text-txt-muted tracking-wider text-[10px]">Rows analysed</dt><dd className="text-xl font-bold font-mono text-txt-primary">{n(loaded)}</dd><span className="text-[11px] text-txt-muted">{m?.columns.length ?? 0} feature columns</span></div>
        </dl>
        <p className="mt-3 text-[11px] text-txt-muted" data-testid="cells-note">
          {profile
            ? `Cells converted to missing: ${(inf?.total_cells ?? 0).toLocaleString()} infinite, ${nonNumeric.toLocaleString()} non-numeric. Missing cells in the file: ${(missing ?? 0).toLocaleString()}. Rows are kept; missing values are filled with training-partition medians when a model is fitted.`
            : "Cell-level health appears here after validation."}
        </p>
      </CardContent>
    </Card>

    {/* Sealed Boundaries & Preprocessing Protocol Card */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-status-success" />
          Sealed Preprocessing Boundaries & Split Protocol
        </CardTitle>
        <CardDescription>
          Learned preprocessing is fitted on training rows only, and no preprocessing statistic is learned from the locked test partition.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="font-bold text-txt-primary block">Training Partition (60%)</span>
            <p className="text-[11px] text-txt-muted leading-relaxed">
              Fit-only boundary. Median imputation, min-max scaling and category encoding are learned from these rows only.
            </p>
          </div>
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="font-bold text-txt-primary block">Validation Partition (20%)</span>
            <p className="text-[11px] text-txt-muted leading-relaxed">
              Used for development measurements and null calibration. Diagnostics read train and validation rows only.
            </p>
          </div>
          <div className="p-3 rounded-lg border border-status-success/40 bg-status-success/5 space-y-1">
            <span className="font-bold text-status-success block">Locked Test Partition (20%)</span>
            <p className="text-[11px] text-txt-muted leading-relaxed">
              Hashed and never read by diagnostics, fitting, recommendations or repairs. Only the explicit final evaluation scores it.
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
};
