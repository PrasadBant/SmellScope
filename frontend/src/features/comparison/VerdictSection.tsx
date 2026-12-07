import { ComparisonData } from "./shared";
import { ShieldCheck } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { cn } from "@/utils/cn";
import { VERDICT_STYLE } from "./shared";

interface VerdictSectionProps {
  verdict: NonNullable<ComparisonData["scientific_verdict"]>;
  reaudit: ComparisonData["reaudit"];
}

export const VerdictSection: React.FC<VerdictSectionProps> = ({ verdict, reaudit }) => (
  <Card className={cn("border", VERDICT_STYLE[verdict.verdict_type] || VERDICT_STYLE.NO_CHANGE)} data-testid="verdict-card">
    <CardHeader>
      <CardTitle className="text-sm flex items-center gap-2">
        <ShieldCheck className="h-4 w-4" />
        Measured outcome: {verdict.verdict_type.replace(/_/g, " ")}
      </CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 text-xs">
      <p className="text-sm text-txt-primary">{verdict.summary}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <p className="font-semibold text-emerald-300">Improved</p>
          <p className="text-txt-muted">{(verdict.scores_improved || []).join(", ") || "none"}</p>
        </div>
        <div>
          <p className="font-semibold text-red-300">Worsened</p>
          <p className="text-txt-muted">{(verdict.scores_worsened || []).join(", ") || "none"}</p>
        </div>
        <div>
          <p className="font-semibold text-txt-primary">Unchanged</p>
          <p className="text-txt-muted">{(verdict.scores_unchanged || []).join(", ") || "none"}</p>
        </div>
      </div>
      {verdict.problems_remaining.length > 0 && (
        <div>
          <p className="font-semibold text-txt-primary">Remaining limitations</p>
          <ul className="list-disc pl-5 text-txt-muted space-y-0.5">
            {verdict.problems_remaining.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-txt-muted">
        <span className="font-semibold">Does not show:</span> {verdict.what_this_does_not_prove}
      </p>
      {reaudit && (
        <p className="text-[11px] text-txt-muted">
          {reaudit.performed
            ? `Corrected-view scores come from a real re-audit (${reaudit.classes_audited} class(es), ${reaudit.runtime_seconds ?? "?"}s).`
            : "No re-audit was run; corrected-view scores have reduced evidence coverage."}
        </p>
      )}
    </CardContent>
  </Card>
);
