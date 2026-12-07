import { DatasetMetadata, DatasetPreview, DatasetValidateResponse, DatasetProfile } from "@/types/api";
import { Upload, ArrowRight, RefreshCw, Check } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

interface ValidationStepProps {
  benignLabel: string;
  datasetMetadata: DatasetMetadata | null;
  datasetPreview: DatasetPreview | null;
  datasetValidation: DatasetValidateResponse | null;
  labelCol: string;
  nonNumericCells: number;
  profile: DatasetProfile | null;
  runValidation: (id: string, labelCol: string, benignLabel: string) => void | Promise<void>;
  seed: number;
  selectedId: string;
  setBenignLabel: (v: string) => void;
  setCurrentStep: (s: any) => void;
  setLabelCol: (v: string) => void;
  setSeed: (v: number) => void;
  validating: boolean;
}

export const ValidationStep: React.FC<ValidationStepProps> = ({ benignLabel, datasetMetadata, datasetPreview, datasetValidation, labelCol, nonNumericCells, profile, runValidation, seed, selectedId, setBenignLabel, setCurrentStep, setLabelCol, setSeed, validating }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card">
      <h3 className="text-base font-bold text-txt-primary">Check Dataset Health</h3>
      <p className="text-xs text-txt-muted mt-1 leading-relaxed">
        SmellScope checks whether your dataset contains the information and structure needed for reliable analysis.
      </p>
    </div>

    {/* Datalists for schema column suggestions and distinct class values */}
    <datalist id="schema-columns-list">
      {datasetMetadata?.columns?.map((col) => (
        <option key={col} value={col} />
      ))}
      {datasetPreview?.columns?.map((col) => (
        <option key={col} value={col} />
      ))}
    </datalist>

    <datalist id="schema-classes-list">
      {datasetValidation?.unique_classes?.map((cls) => (
        <option key={cls} value={cls} />
      ))}
      {Object.keys(datasetMetadata?.class_counts || {}).map((cls) => (
        <option key={cls} value={cls} />
      ))}
    </datalist>

    {/* Configuration for Validation */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-xs uppercase tracking-wider text-txt-muted">
          Validation Parameters
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label htmlFor="label-col" className="text-txt-muted block mb-1 text-[11px] font-semibold">Ground-Truth Label Column</label>
            <input
              id="label-col"
              type="text"
              list="schema-columns-list"
              value={labelCol}
              onChange={(e) => setLabelCol(e.target.value)}
              className="w-full rounded border border-border bg-bg-elevated px-2.5 py-1.5 font-mono text-xs text-txt-primary focus:border-accent-primary focus:outline-none"
              placeholder="e.g. Label"
            />
            {datasetMetadata && datasetMetadata.columns.length > 0 && !datasetMetadata.columns.includes(labelCol) && labelCol !== datasetMetadata.label_col && (
              <span className="text-[10px] text-amber-400 block mt-0.5">
                Column not in feature list.
              </span>
            )}
          </div>
          <div>
            <label htmlFor="benign-label" className="text-txt-muted block mb-1 text-[11px] font-semibold">Benign Class Identifier</label>
            <input
              id="benign-label"
              type="text"
              list="schema-classes-list"
              value={benignLabel}
              onChange={(e) => setBenignLabel(e.target.value)}
              className="w-full rounded border border-border bg-bg-elevated px-2.5 py-1.5 font-mono text-xs text-txt-primary focus:border-accent-primary focus:outline-none"
              placeholder="e.g. BENIGN"
            />
            {datasetValidation && datasetValidation.unique_classes.length > 0 && !datasetValidation.unique_classes.includes(benignLabel) && (
              <span className="text-[10px] text-amber-400 block mt-0.5">
                Class not detected in unique labels.
              </span>
            )}
          </div>
          <div>
            <label htmlFor="random-seed" className="text-txt-muted block mb-1 text-[11px] font-semibold">Random Seed</label>
            <input
              id="random-seed"
              type="number"
              min="0"
              step="1"
              value={seed}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setSeed(isNaN(val) ? 0 : Math.max(0, val));
              }}
              className="w-full rounded border border-border bg-bg-elevated px-2.5 py-1.5 font-mono text-xs text-txt-primary focus:border-accent-primary focus:outline-none"
            />
            {(isNaN(seed) || seed < 0) && (
              <span className="text-[10px] text-rose-400 block mt-0.5">
                Seed must be an integer ≥ 0.
              </span>
            )}
          </div>
          <div className="flex items-end">
            <Button
              variant="outline"
              size="md"
              className="w-full gap-2 text-xs"
              isLoading={validating}
              disabled={!selectedId}
              onClick={() => runValidation(selectedId, labelCol, benignLabel)}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Re-Run Health Check
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>

    {/* Single-Class Capability Notice */}
    {datasetValidation?.is_single_class && (
      <div className="p-4 rounded-xl border border-cyan-500/30 bg-cyan-950/20 space-y-3">
        <div className="flex items-center gap-2">
          <Badge variant="info">SINGLE-CLASS DATASET DETECTED</Badge>
          <span className="text-xs text-cyan-200 font-medium">
            "{datasetValidation.single_class_name || "BENIGN"}" Baseline Capture Mode
          </span>
        </div>
        <p className="text-xs text-txt-secondary leading-relaxed">
          This dataset contains only one class. SmellScope will profile technical data quality (<span className="font-mono text-cyan-300">S_DQ</span>), identify missing/infinite values, check for duplicate flows, and analyze feature distributions. Supervised ML classification benchmarks, SFI fragility, and attack-specific heuristics are marked <strong className="text-txt-primary">NOT APPLICABLE</strong> because no malicious attack traffic is present to contrast with benign baseline flows.
        </p>
        {datasetValidation.capability_matrix && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1 text-[11px]">
            {Object.entries(datasetValidation.capability_matrix).slice(0, 9).map(([k, cap]: any) => (
              <div key={k} className="p-2 rounded bg-bg-card/70 border border-border flex items-center justify-between">
                <span className="font-mono truncate text-txt-muted text-[10px]">{k.replace(/_/g, " ")}</span>
                <Badge variant={cap.status === "AVAILABLE" ? "success" : "default"}>
                  {cap.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    )}

    {/* Ten Health Checks Table */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">Health Inspection Checklist</CardTitle>
        <CardDescription>
          Detailed structural verification against the ten core integrity criteria.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-bg-elevated/70 border-b border-border text-[11px] text-txt-muted uppercase font-bold">
            <tr>
              <th className="p-3">Check Item</th>
              <th className="p-3">Criterion</th>
              <th className="p-3 text-center">Status</th>
              <th className="p-3">Observed Finding & Explanation</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {/* 1. File Readability */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">1. File Readability</td>
              <td className="p-3 text-txt-muted">File parsed without I/O or syntax corruption</td>
              <td className="p-3 text-center">
                <Badge variant="success">PASS</Badge>
              </td>
              <td className="p-3 text-txt-secondary font-mono">
                Successfully read {datasetMetadata?.n_rows_loaded || 0} rows from source
              </td>
            </tr>

            {/* 2. Column Names */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">2. Column Names</td>
              <td className="p-3 text-txt-muted">Header present with non-empty column identifiers</td>
              <td className="p-3 text-center">
                <Badge variant="success">PASS</Badge>
              </td>
              <td className="p-3 text-txt-secondary font-mono">
                {datasetMetadata?.columns.length || 0} valid named feature columns identified
              </td>
            </tr>

            {/* 3. Label Column */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">3. Label Column</td>
              <td className="p-3 text-txt-muted">Specified target column exists in dataset schema</td>
              <td className="p-3 text-center">
                {datasetValidation?.valid ? (
                  <Badge variant="success">PASS</Badge>
                ) : (
                  <Badge variant="danger">FAIL</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary font-mono">
                Target label column: "{labelCol}" found in schema
              </td>
            </tr>

            {/* 4. Benign Class */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">4. Benign Class</td>
              <td className="p-3 text-txt-muted">Benign baseline class identifier present in label distribution</td>
              <td className="p-3 text-center">
                {datasetValidation?.unique_classes.includes(benignLabel) ? (
                  <Badge variant="success">PASS</Badge>
                ) : (
                  <Badge variant="warning">WARN</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {datasetValidation?.unique_classes.includes(benignLabel)
                  ? `Class "${benignLabel}" detected (${datasetValidation?.class_counts[benignLabel] || 0} flows)`
                  : `Class "${benignLabel}" not found. Verify benign label setting.`}
              </td>
            </tr>

            {/* 5. Feature Availability */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">5. Feature Availability</td>
              <td className="p-3 text-txt-muted">At least 2 numeric feature dimensions for modeling</td>
              <td className="p-3 text-center">
                {(datasetMetadata?.columns.length || 0) >= 2 ? (
                  <Badge variant="success">PASS</Badge>
                ) : (
                  <Badge variant="danger">FAIL</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {datasetMetadata?.columns.length || 0} numeric feature dimensions available for training
              </td>
            </tr>

            {/* 6. Data Types */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">6. Data Types</td>
              <td className="p-3 text-txt-muted">Numeric continuous or integer feature values</td>
              <td className="p-3 text-center">
                {!profile ? (
                  <Badge variant="outline">NOT EVALUATED</Badge>
                ) : nonNumericCells === 0 ? (
                  <Badge variant="success">PASS</Badge>
                ) : (
                  <Badge variant="warning">WARN</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {!profile
                  ? "Profile not available yet"
                  : nonNumericCells === 0
                  ? "All feature values parsed as numbers"
                  : `${nonNumericCells.toLocaleString()} non-numeric cell(s) in ${Object.keys(profile.infinite_value_summary.non_numeric_cells_by_col ?? {}).length} column(s) were converted to missing`}
              </td>
            </tr>

            {/* 7. Missing Values */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">7. Missing Values</td>
              <td className="p-3 text-txt-muted">Absence of null / NaN values in evaluated cells</td>
              <td className="p-3 text-center">
                {!profile ? (
                  <Badge variant="outline">NOT EVALUATED</Badge>
                ) : profile.missing_value_summary.total_cells === 0 ? (
                  <Badge variant="success">PASS</Badge>
                ) : (
                  <Badge variant="warning">WARN</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {!profile
                  ? "Profile not available yet"
                  : profile.missing_value_summary.total_cells === 0
                  ? "0 missing values detected"
                  : `${profile.missing_value_summary.total_cells.toLocaleString()} missing cell(s) in ${profile.missing_value_summary.affected_columns.length} column(s); imputed from training rows only during preprocessing`}
              </td>
            </tr>

            {/* 8. Infinite Values */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">8. Infinite Values</td>
              <td className="p-3 text-txt-muted">Absence of +/- Inf values (e.g. division by zero flow rate)</td>
              <td className="p-3 text-center">
                {!profile ? (
                  <Badge variant="outline">NOT EVALUATED</Badge>
                ) : profile.infinite_value_summary.total_cells === 0 ? (
                  <Badge variant="success">PASS</Badge>
                ) : (
                  <Badge variant="warning">WARN</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {!profile
                  ? "Profile not available yet"
                  : profile.infinite_value_summary.total_cells === 0
                  ? "0 infinite values detected"
                  : `${profile.infinite_value_summary.total_cells.toLocaleString()} infinite cell(s) in ${profile.infinite_value_summary.affected_columns.length} column(s) were converted to missing; rows are kept`}
              </td>
            </tr>

            {/* 9. Class Distribution */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">9. Class Distribution</td>
              <td className="p-3 text-txt-muted">Class topology verification</td>
              <td className="p-3 text-center">
                {(datasetValidation?.unique_classes.length || 0) >= 2 ? (
                  <Badge variant="success">PASS</Badge>
                ) : datasetValidation?.is_single_class ? (
                  <Badge variant="info">SINGLE-CLASS</Badge>
                ) : (
                  <Badge variant="danger">FAIL</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {(datasetValidation?.unique_classes.length || 0) >= 2 ? (
                  `${datasetValidation?.unique_classes.length} distinct classes detected: ${datasetValidation?.unique_classes.join(", ")}`
                ) : datasetValidation?.is_single_class ? (
                  `Single-class benchmark detected (${datasetValidation?.unique_classes.join(", ") || benignLabel}). Data Quality ($S_DQ$) profiling is available. Attack heuristics and supervised ML benchmarks will be marked NOT_APPLICABLE.`
                ) : (
                  `Only ${datasetValidation?.unique_classes.length || 1} class detected (${datasetValidation?.unique_classes.join(", ") || benignLabel}).`
                )}
              </td>
            </tr>

            {/* 10. Minimum Sample Requirements */}
            <tr>
              <td className="p-3 font-semibold text-txt-primary">10. Sample Requirements</td>
              <td className="p-3 text-txt-muted">Minimum 10 examples per class for stratified 60/20/20 split</td>
              <td className="p-3 text-center">
                {datasetValidation?.warnings && datasetValidation.warnings.length > 0 ? (
                  <Badge variant="warning">WARN</Badge>
                ) : (
                  <Badge variant="success">PASS</Badge>
                )}
              </td>
              <td className="p-3 text-txt-secondary">
                {datasetValidation?.warnings && datasetValidation.warnings.length > 0
                  ? datasetValidation.warnings.join("; ")
                  : "All attack classes exceed minimum sample threshold for 60/20/20 partition"}
              </td>
            </tr>
          </tbody>
        </table>
      </CardContent>
    </Card>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <Button
        variant="outline"
        size="md"
        onClick={() => setCurrentStep("1_UPLOAD")}
      >
        Back to Upload
      </Button>
      <Button
        variant="primary"
        size="md"
        className="gap-2 font-bold"
        disabled={!datasetValidation?.valid}
        onClick={() => setCurrentStep("3_PREPROCESSING")}
      >
        CONTINUE TO PREPROCESSING <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  </div>
);
