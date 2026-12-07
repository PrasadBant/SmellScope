import { DQ_METRICS } from "./shared";
import { ComparisonData } from "./shared";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { DeltaChip } from "./shared";

interface DataQualityCardProps {
  dq: ComparisonData["data_quality"];
}

export const DataQualityCard: React.FC<DataQualityCardProps> = ({ dq }) => (
<Card>
  <CardHeader>
    <CardTitle className="text-sm">Data Quality</CardTitle>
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
          {DQ_METRICS.map(({ key, label, good }) => (
            <tr key={key}>
              <td className="py-2 text-xs text-txt-secondary">{label}</td>
              <td className="py-2 text-right font-mono text-xs text-txt-muted">
                {(dq.before[key] ?? "—").toLocaleString?.() ?? dq.before[key] ?? "—"}
              </td>
              <td className="py-2 text-right font-mono text-xs text-txt-muted">
                {(dq.after[key] ?? "—").toLocaleString?.() ?? dq.after[key] ?? "—"}
              </td>
              <td className="py-2 text-right">
                <DeltaChip delta={dq.delta[key]} unit="count" good={good} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </CardContent>
</Card>
);
