import { DatasetMetadata, DatasetItem } from "@/types/api";
import { Upload, CheckCircle2, ArrowRight, Database, Copy, Check } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface UploadStepProps {
  benignLabel: string;
  copiedHash: boolean;
  datasetMetadata: DatasetMetadata | null;
  datasetsList: DatasetItem[];
  handleCopyHash: (hash: string) => void;
  handleFileUpload: (file: File) => void | Promise<void>;
  labelCol: string;
  runValidation: (id: string, labelCol: string, benignLabel: string) => void | Promise<void>;
  selectedId: string;
  setCurrentStep: (s: any) => void;
  setSelectedId: (id: string) => void;
  uploadSuccessMsg: string | null;
  uploading: boolean;
}

export const UploadStep: React.FC<UploadStepProps> = ({ benignLabel, copiedHash, datasetMetadata, datasetsList, handleCopyHash, handleFileUpload, labelCol, runValidation, selectedId, setCurrentStep, setSelectedId, uploadSuccessMsg, uploading }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card">
      <h3 className="text-base font-bold text-txt-primary">Upload Your Dataset</h3>
      <p className="text-xs text-txt-muted mt-1 leading-relaxed">
        Select a cybersecurity benchmark dataset or upload your own CSV file. SmellScope will inspect it before starting the audit.
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {/* Option A: Select Bundled Benchmark */}
      <Card>
        <CardHeader className="py-3 px-4 flex-wrap gap-x-4 gap-y-1">
          <CardTitle className="text-xs uppercase tracking-wider text-txt-muted flex items-center gap-2">
            <Database className="h-4 w-4 text-accent-secondary" />
            Option A · Select Benchmark Sample
          </CardTitle>
          <CardDescription>
            Pre-calibrated benchmark slices from standard cybersecurity evaluation corpora.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <div>
            <label className="text-xs font-semibold text-txt-muted block mb-1.5">
              Choose Standard Benchmark:
            </label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full rounded-lg border border-border bg-bg-elevated px-3 py-2 text-xs font-mono text-txt-primary focus:border-accent-primary focus:outline-none"
            >
              <option value="">None — Do not select a benchmark dataset</option>
              <option value="cic2017_sample_planted">
                CIC-IDS-2017 Sample (Planted PortScan Shortcut) (cic-ids-2017)
              </option>
              {datasetsList
                .filter((d) => d.dataset_id !== "cic2017_sample_planted")
                .map((d) => (
                  <option key={d.dataset_id} value={d.dataset_id}>
                    {d.name} ({d.dataset_id})
                  </option>
                ))}
            </select>
          </div>

          {!selectedId && (
            <div className="p-3 rounded-lg border border-dashed border-border text-center text-xs text-txt-muted">
              No benchmark dataset selected. Select a benchmark above or upload your custom CSV/Parquet file in Option B.
            </div>
          )}

          {selectedId && datasetMetadata && (
            <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-txt-muted">Source Basename:</span>
                <span className="text-txt-primary font-semibold">{datasetMetadata.source_basename}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-txt-muted">Loaded Rows:</span>
                <span className="text-txt-primary font-bold">{datasetMetadata.n_rows_loaded.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-txt-muted">Total Features:</span>
                <span className="text-txt-primary">{datasetMetadata.columns.length} columns</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-border/60">
                <span className="text-txt-muted">SHA-256 Fingerprint:</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-accent-secondary font-mono">
                    {datasetMetadata.sha256.substring(0, 12)}...
                  </span>
                  <button
                    onClick={() => handleCopyHash(datasetMetadata.sha256)}
                    className="p-1 hover:text-white text-txt-muted transition-colors"
                    title="Copy SHA-256 Hash"
                  >
                    {copiedHash ? <Check className="h-3 w-3 text-status-success" /> : <Copy className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Option B: Upload Custom File */}
      <Card>
        <CardHeader className="py-3 px-4 flex-wrap gap-x-4 gap-y-1">
          <CardTitle className="text-xs uppercase tracking-wider text-txt-muted flex items-center gap-2">
            <Upload className="h-4 w-4 text-accent-secondary" />
            Option B · Upload Custom Supported File
          </CardTitle>
          <CardDescription>
            Supports raw network flow CSV or Parquet files. Processed strictly on your local machine.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <label className="flex flex-col items-center justify-center border-2 border-dashed border-border hover:border-accent-primary/60 rounded-xl p-6 cursor-pointer bg-bg-elevated/40 hover:bg-bg-elevated/80 transition-all text-center">
            <Upload className="h-8 w-8 text-accent-secondary mb-2" />
            <span className="text-xs font-semibold text-txt-primary">
              {uploading ? "Uploading & Fingerprinting..." : "Drop file here or click to browse"}
            </span>
            <span className="text-[11px] text-txt-muted mt-1">
              Accepts .csv or .parquet files
            </span>
            <input
              type="file"
              accept=".csv,.parquet"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileUpload(e.target.files[0]);
                }
              }}
            />
          </label>

          {uploadSuccessMsg && (
            <div className="p-3 rounded-lg border border-emerald-800/80 bg-emerald-950/40 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{uploadSuccessMsg}</span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <div className="text-xs text-txt-muted">
        Active Dataset:{" "}
        {selectedId ? (
          <strong className="text-txt-primary font-mono">{selectedId}</strong>
        ) : (
          <span className="text-amber-400 font-mono">None selected</span>
        )}
      </div>
      <Button
        variant="primary"
        size="md"
        className="gap-2 font-bold"
        disabled={!selectedId || !datasetMetadata}
        onClick={() => {
          if (datasetMetadata && selectedId) {
            runValidation(selectedId, labelCol, benignLabel);
          }
          setCurrentStep("2_VALIDATION");
        }}
      >
        CONTINUE TO VALIDATION <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  </div>
);
