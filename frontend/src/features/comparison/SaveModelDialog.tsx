import { ComparisonData } from "./shared";
import { Loader2, Save, X, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface SaveModelDialogProps {
  data: ComparisonData;
  activeRunId: string | null;
  handleSaveModel: any;
  modelNameInput: any;
  modelNotesInput: any;
  saveError: any;
  savingModel: any;
  setModelNameInput: any;
  setModelNotesInput: any;
  setShowSaveDialog: any;
}

export const SaveModelDialog: React.FC<SaveModelDialogProps> = ({ data, activeRunId, handleSaveModel, modelNameInput, modelNotesInput, saveError, savingModel, setModelNameInput, setModelNotesInput, setShowSaveDialog }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
    <div className="w-full max-w-md rounded-xl border border-border bg-bg-card p-5 shadow-2xl space-y-4">
      <div className="flex items-center justify-between border-b border-border/80 pb-3">
        <div className="flex items-center gap-2">
          <Save className="h-5 w-5 text-accent-secondary" />
          <h3 className="text-sm font-bold text-txt-primary">Save Model to Versioned Registry</h3>
        </div>
        <button
          onClick={() => setShowSaveDialog(false)}
          className="text-txt-muted hover:text-txt-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {saveError && (
        <div className="p-3 rounded-lg border border-rose-500/50 bg-rose-950/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{saveError}</span>
        </div>
      )}

      <div className="space-y-3 text-xs">
        <div>
          <label className="block text-[11px] font-semibold text-txt-muted uppercase mb-1">
            Model Version Name
          </label>
          <input
            type="text"
            value={modelNameInput}
            onChange={(e) => setModelNameInput(e.target.value)}
            placeholder={`e.g. RandomForest-${(activeRunId ?? "").slice(-6)}`}
            className="w-full px-3 py-2 rounded-lg border border-border bg-bg-elevated text-txt-primary placeholder:text-txt-muted text-xs focus:outline-none focus:border-accent-primary"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-txt-muted uppercase mb-1">
            Research Notes (Optional)
          </label>
          <textarea
            value={modelNotesInput}
            onChange={(e) => setModelNotesInput(e.target.value)}
            rows={3}
            placeholder="e.g. Retrained after destination port ablation; evaluated on locked test set."
            className="w-full px-3 py-2 rounded-lg border border-border bg-bg-elevated text-txt-primary placeholder:text-txt-muted text-xs focus:outline-none focus:border-accent-primary resize-none"
          />
        </div>

        <div className="p-2.5 rounded-lg border border-border/80 bg-bg-elevated/40 text-[11px] text-txt-muted">
          Saving will bundle the model artifact, preprocessing pipeline, locked test set, split manifest, and cryptographic provenance into a versioned entry in <code className="text-accent-secondary">data/models/</code>.
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/80">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowSaveDialog(false)}
          disabled={savingModel}
        >
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          className="gap-2"
          onClick={handleSaveModel}
          disabled={savingModel}
        >
          {savingModel && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {savingModel ? "Saving Model…" : "Save Model"}
        </Button>
      </div>
    </div>
  </div>
);
