import { Loader2, Download, ShieldCheck, Save, FileArchive, Database, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { api } from "@/api/client";

interface ModelRegistryDialogProps {
  compatibilityResult: any;
  handleDeleteModel: any;
  handleVerifyCompatibility: any;
  loadingModels: any;
  savedModelsList: any[];
  setShowRegistryDialog: any;
  verifyingModelId: any;
}

export const ModelRegistryDialog: React.FC<ModelRegistryDialogProps> = ({ compatibilityResult, handleDeleteModel, handleVerifyCompatibility, loadingModels, savedModelsList, setShowRegistryDialog, verifyingModelId }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
    <div className="w-full max-w-3xl rounded-xl border border-border bg-bg-card p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
      <div className="flex items-center justify-between border-b border-border/80 pb-3">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-accent-secondary" />
          <div>
            <h3 className="text-sm font-bold text-txt-primary">Persisted Models Registry</h3>
            <p className="text-[11px] text-txt-muted">
              Inspect, download, verify schema compatibility, or export bundles for saved models.
            </p>
          </div>
        </div>
        <button
          onClick={() => setShowRegistryDialog(false)}
          className="text-txt-muted hover:text-txt-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 pr-1">
        {loadingModels ? (
          <div className="flex items-center justify-center py-12 text-txt-muted text-xs gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-accent-secondary" />
            <span>Loading models...</span>
          </div>
        ) : savedModelsList.length === 0 ? (
          <div className="text-center py-12 text-txt-muted text-xs space-y-2">
            <p>No trained models registered yet.</p>
            <p className="text-[11px]">Save a model from the comparison screen to populate this registry.</p>
          </div>
        ) : (
          savedModelsList.map((m) => {
            const comp = compatibilityResult[m.model_id];
            const isVerifying = verifyingModelId === m.model_id;

            return (
              <div
                key={m.model_id}
                className="p-3.5 rounded-lg border border-border bg-bg-elevated/40 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs font-bold text-txt-primary font-mono">{m.model_name}</h4>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-bg-card border border-border text-txt-muted">
                        {m.model_id}
                      </span>
                    </div>
                    <p className="text-[11px] text-txt-muted mt-0.5">
                      Created: {new Date(m.created_at).toLocaleString()} · Algorithm: {m.algorithm} · Features: {m.schema?.feature_count || 0}
                    </p>
                  </div>
                  <button
                    onClick={() => handleDeleteModel(m.model_id)}
                    title="Delete model"
                    className="text-txt-muted hover:text-rose-400 p-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {comp && (
                  <div
                    className={`p-2 rounded text-[11px] border font-mono ${
                      comp.compatible
                        ? "bg-emerald-950/40 text-emerald-300 border-emerald-700/60"
                        : "bg-rose-950/40 text-rose-300 border-rose-700/60"
                    }`}
                  >
                    {comp.message}
                  </div>
                )}

                <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-border/40">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-[11px] h-7"
                    onClick={() => window.open(api.getModelBundleUrl(m.model_id), "_blank")}
                  >
                    <FileArchive className="h-3 w-3" />
                    Bundle (.zip)
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-[11px] h-7"
                    onClick={() => window.open(api.getModelDownloadUrl(m.model_id), "_blank")}
                  >
                    <Download className="h-3 w-3" />
                    Model (.joblib)
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-[11px] h-7"
                    onClick={() => handleVerifyCompatibility(m.model_id)}
                    disabled={isVerifying}
                  >
                    {isVerifying ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3 w-3" />
                    )}
                    Verify Compatibility
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="flex justify-end pt-2 border-t border-border/80">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowRegistryDialog(false)}
        >
          Close
        </Button>
      </div>
    </div>
  </div>
);
