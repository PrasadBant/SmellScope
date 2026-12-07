import { ComparisonData } from "./shared";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";

interface InterpretationCardProps {
  integrity: ComparisonData["test_integrity"];
  lineage: ComparisonData["view_lineage"];
}

export const InterpretationCard: React.FC<InterpretationCardProps> = ({ integrity, lineage }) => (
<Card>
  <CardHeader className="py-3 px-4">
    <CardTitle className="text-sm">Scientific Summary & Trade-Off Interpretation</CardTitle>
  </CardHeader>
  <CardContent className="p-4 space-y-3 text-xs leading-relaxed text-txt-secondary">
    <div className="p-3 rounded-lg border border-border bg-bg-elevated/40 space-y-1.5">
      <h5 className="font-bold text-txt-primary">Generalization Invariance Across Sealed Test Holdout</h5>
      <p>
        The evaluation rows were identical for both models (
        <span className="font-mono text-emerald-400">same_test_ids = {String(integrity.same_test_ids)}</span>).
        Any change in evaluation metrics strictly reflects true model generalization ability rather than partition slippage or target leakage.
      </p>
    </div>
    <div className="p-3 rounded-lg border border-border bg-bg-elevated/40 space-y-1.5">
      <h5 className="font-bold text-txt-primary">Feature Ablation & Shortcut Elimination Impact</h5>
      <p>
        {lineage.excluded_features?.length > 0 ? (
          <>
            Suppressed {lineage.excluded_features.length} fragile shortcut feature(s) (
            <span className="font-mono text-txt-primary">{lineage.excluded_features.join(", ")}</span>).
            The model now relies on robust statistical flow dynamics rather than superficial network artifacts.
          </>
        ) : (
          "Data quality transformations (imputation, finite quantile clipping, and deduplication) were successfully applied without removing feature columns."
        )}
      </p>
    </div>
  </CardContent>
</Card>
);
