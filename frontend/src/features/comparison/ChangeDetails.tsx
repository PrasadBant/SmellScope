import { ComparisonData } from "./shared";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";

interface ChangeDetailsProps {
  rowDiff: NonNullable<ComparisonData["row_diff"]>;
  featureDiff: NonNullable<ComparisonData["feature_diff"]>;
  transformations: NonNullable<ComparisonData["applied_transformations"]>;
}

export const ChangeDetails: React.FC<ChangeDetailsProps> = ({ rowDiff, featureDiff, transformations }) => (
  <Card data-testid="exact-changes-card">
    <CardHeader>
      <CardTitle className="text-sm">Exact changes (original → corrected view)</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 text-xs">
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Training rows", `${rowDiff.original_rows} → ${rowDiff.retained_rows}`],
          ["Rows removed", String(rowDiff.removed_rows)],
          ["Features", `${featureDiff.original_count} → ${featureDiff.improved_count}`],
          ["Features transformed", String(featureDiff.features_transformed.length)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-border p-3">
            <p className="text-txt-muted">{k}</p>
            <p className="text-base font-bold text-txt-primary">{v}</p>
          </div>
        ))}
      </div>
      {featureDiff.features_excluded.length > 0 && (
        <p className="text-txt-muted">
          <span className="font-semibold text-txt-primary">Removed features:</span> {featureDiff.features_excluded.join(", ")}
        </p>
      )}
      {transformations.map((t, i) => (
        <div key={i} className="rounded-lg border border-border p-3 space-y-1">
          <p className="font-semibold text-txt-primary">{t.name}</p>
          <p className="text-txt-muted">{t.action}</p>
          <p className="text-txt-muted"><span className="font-semibold">Why:</span> {t.reason}</p>
          <p className="text-amber-300/80"><span className="font-semibold">Possible downside:</span> {t.negative_side_effect}</p>
        </div>
      ))}
    </CardContent>
  </Card>
);
