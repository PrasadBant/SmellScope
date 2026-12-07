import { ClassAuditResult } from "@/types/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";

interface RecommendationsTabProps {
  availableClasses: ClassAuditResult[];
}

export const RecommendationsTab: React.FC<RecommendationsTabProps> = ({ availableClasses }) => (
  <Card>
    <CardHeader className="py-3 px-4">
      <CardTitle className="text-sm">Scientific Assessment & Recommendations</CardTitle>
    </CardHeader>
    <CardContent className="p-4 space-y-4 text-xs leading-relaxed text-txt-secondary">
      <div className="p-3.5 rounded-lg border border-border bg-bg-elevated space-y-2">
        <h5 className="font-bold text-txt-primary">Dataset Trust Assessment</h5>
        <p>
          {availableClasses.filter((c: any) => c.sfi?.flag).length > 0
            ? `${availableClasses.filter((c: any) => c.sfi?.flag).length} of ${availableClasses.length} evaluated classes met every condition of the preregistered shortcut rule. Review those classes first.`
            : `No evaluated class met every condition of the preregistered shortcut rule. This is not proof that no shortcut exists: high single-feature dominance (HDF) and the other smells are triage signals to inspect, and classes with few validation examples have limited power.`}
        </p>
      </div>

      <div className="p-3.5 rounded-lg border border-border bg-bg-elevated space-y-2">
        <h5 className="font-bold text-txt-primary">Recommended Academic Actions</h5>
        <ul className="list-disc list-inside space-y-1 text-txt-muted">
          <li>Report null-calibrated SFI and Generalisation Gap (GGI) alongside standard F1 metrics.</li>
          <li>Treat Category A features (e.g. Destination Port, initial window bytes) with caution as standalone discriminators.</li>
          <li>Where capture provenance is available, evaluate with grouped splits across capture days or subnets.</li>
        </ul>
      </div>
    </CardContent>
  </Card>
);
