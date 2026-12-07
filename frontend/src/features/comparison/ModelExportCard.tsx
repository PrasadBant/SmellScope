import { Download, Save, PackageCheck, FileArchive, Database } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { api } from "@/api/client";

interface ModelExportCardProps {
  fetchModels: any;
  savedModelInfo: any;
  setShowRegistryDialog: any;
  setShowSaveDialog: any;
}

export const ModelExportCard: React.FC<ModelExportCardProps> = ({ fetchModels, savedModelInfo, setShowRegistryDialog, setShowSaveDialog }) => (
<Card className="border-accent-primary/40 bg-gradient-to-b from-accent-primary/10 to-transparent">
  <CardHeader className="py-3 px-4">
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <PackageCheck className="h-5 w-5 text-accent-secondary" />
        <div>
          <CardTitle className="text-sm font-bold text-txt-primary">
            Trained Model & Reusable Training Bundle
          </CardTitle>
          <p className="text-xs text-txt-muted mt-0.5">
            Phase 13: Export reproducible model artifact, fitted preprocessor, and 11-file self-contained bundle.
          </p>
        </div>
      </div>
      {savedModelInfo && (
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-status-success/20 text-status-success border border-status-success/40 font-bold">
          MODEL PERSISTED
        </span>
      )}
    </div>
  </CardHeader>
  <CardContent className="p-4 space-y-4">
    {savedModelInfo ? (
      <div className="space-y-3">
        <div className="p-3.5 rounded-lg border border-border bg-bg-card grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
          <div>
            <span className="text-[10px] text-txt-muted block uppercase">Model Version ID</span>
            <strong className="text-accent-secondary text-xs">{savedModelInfo.model_id}</strong>
          </div>
          <div>
            <span className="text-[10px] text-txt-muted block uppercase">Model Name</span>
            <strong className="text-txt-primary text-xs">{savedModelInfo.model_name}</strong>
          </div>
          <div>
            <span className="text-[10px] text-txt-muted block uppercase">Algorithm</span>
            <strong className="text-txt-primary text-xs">{savedModelInfo.algorithm}</strong>
          </div>
          <div className="md:col-span-3 pt-2 border-t border-border/50 text-[11px] text-txt-muted flex flex-wrap gap-4">
            <span>
              Model SHA-256:{" "}
              <code className="text-txt-secondary">{savedModelInfo.model_sha256?.slice(0, 16)}…</code>
            </span>
            <span>
              Preprocessor SHA-256:{" "}
              <code className="text-txt-secondary">{savedModelInfo.preprocessor_sha256?.slice(0, 16)}…</code>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            variant="primary"
            size="sm"
            className="gap-2 text-xs"
            onClick={() => window.open(api.getModelBundleUrl(savedModelInfo.model_id), "_blank")}
          >
            <FileArchive className="h-4 w-4" />
            Download Reusable Bundle (.zip)
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 text-xs"
            onClick={() => window.open(api.getModelDownloadUrl(savedModelInfo.model_id), "_blank")}
          >
            <Download className="h-3.5 w-3.5" />
            Download Model (.joblib)
          </Button>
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
            View All Saved Models
          </Button>
        </div>
      </div>
    ) : (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3 rounded-lg border border-border bg-bg-card">
        <div className="space-y-1">
          <h4 className="text-xs font-bold text-txt-primary">Save Model to Registry</h4>
          <p className="text-[11px] text-txt-muted">
            Persist the model trained on the improved dataset view along with its strict preprocessing pipeline, locked test set, split manifests, and reproducibility checksums.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          className="gap-1.5 text-xs shrink-0"
          onClick={() => setShowSaveDialog(true)}
        >
          <Save className="h-3.5 w-3.5" />
          Save Model to Registry
        </Button>
      </div>
    )}
  </CardContent>
</Card>
);
