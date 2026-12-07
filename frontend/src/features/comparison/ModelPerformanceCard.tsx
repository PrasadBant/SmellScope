import { ML_METRICS } from "./shared";
import { ComparisonData } from "./shared";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { DeltaChip, pct } from "./shared";

interface ModelPerformanceCardProps {
  ml: ComparisonData["ml_benchmark"];
}

export const ModelPerformanceCard: React.FC<ModelPerformanceCardProps> = ({ ml }) => (
<Card>
  <CardHeader>
    <CardTitle className="text-sm">ML Performance: validation partition (development)</CardTitle>
  </CardHeader>
  <CardContent>
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className="pb-2 text-left text-xs font-semibold text-txt-muted">Metric</th>
            <th className="pb-2 text-right text-xs font-semibold text-txt-muted">Before</th>
            <th className="pb-2 text-right text-xs font-semibold text-txt-muted">After</th>
            <th className="pb-2 text-right text-xs font-semibold text-txt-muted">Delta</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {ML_METRICS.map(({ key, label }) => {
            const before = ml.before?.[key];
            const after = ml.after?.[key];
            const delta = ml.delta?.[key];
            return (
              <tr key={key}>
                <td className="py-2 text-xs text-txt-secondary">{label}</td>
                <td className="py-2 text-right font-mono text-xs text-txt-muted">{pct(before)}</td>
                <td className="py-2 text-right font-mono text-xs text-txt-muted">{pct(after)}</td>
                <td className="py-2 text-right">
                  <DeltaChip delta={typeof delta === "number" ? delta : null} unit="pp" good="up" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    {ml.train_sizes && (
      <div className="mt-3 pt-3 border-t border-border/50 flex gap-6 text-xs text-txt-muted">
        <span>
          Original train:{" "}
          <strong className="text-txt-secondary">{ml.train_sizes.original?.toLocaleString() ?? "—"}</strong>
        </span>
        <span>
          Corrected train:{" "}
          <strong className="text-txt-secondary">{ml.train_sizes.remediated?.toLocaleString() ?? "—"}</strong>
        </span>
      </div>
    )}
  </CardContent>
</Card>
);
