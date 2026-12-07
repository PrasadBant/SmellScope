import { ComparisonData } from "./shared";
import { ArrowRight } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";

interface LineageCardProps {
  lineage: ComparisonData["view_lineage"];
}

export const LineageCard: React.FC<LineageCardProps> = ({ lineage }) => (
<Card>
  <CardHeader>
    <CardTitle className="text-sm">View Lineage</CardTitle>
  </CardHeader>
  <CardContent>
    <div className="flex items-center gap-3 text-xs text-txt-muted font-mono">
      <span className="rounded bg-bg-elevated px-2 py-1 text-txt-secondary">{lineage.original_view_id}</span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
      <span className="rounded bg-accent-primary/10 border border-accent-primary/30 px-2 py-1 text-accent-secondary">
        {lineage.corrected_view_id}
      </span>
    </div>
    {lineage.excluded_features?.length > 0 && (
      <div className="mt-3">
        <p className="text-xs text-txt-muted mb-1.5">Excluded features:</p>
        <div className="flex flex-wrap gap-1.5">
          {lineage.excluded_features.map((f) => (
            <span key={f} className="rounded-md bg-bg-elevated border border-border px-2 py-0.5 text-[10px] font-mono text-txt-muted">
              {f}
            </span>
          ))}
        </div>
      </div>
    )}
  </CardContent>
</Card>
);
