import { ClassAuditResult } from "@/types/api";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { SfiDecayPlot } from "@/features/diagnostics/SfiDecayPlot";
import { fmtNum, fmtPct } from "@/utils/format";

interface ClassDeepDiveTabProps {
  activeClass: string;
  classData: ClassAuditResult;
}

export const ClassDeepDiveTab: React.FC<ClassDeepDiveTabProps> = ({ activeClass, classData }) => (
  <div className="space-y-6">
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">Shortcut Fragility Index Decay Curve ({activeClass})</CardTitle>
        <CardDescription>
          Empirical recall collapse under progressive feature ablation compared to the Monte Carlo null reference envelope.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4 space-y-4">
        <SfiDecayPlot
          deltas={classData.sfi.fragility_curve.delta}
          recallTop={classData.sfi.fragility_curve.recall_top}
          recallNullMean={classData.sfi.fragility_curve.recall_null_mean}
          topFeatureName={classData.sfi.top_features[0] || "Candidate"}
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-2">
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="text-[10px] text-txt-muted font-bold uppercase block">What Was Observed</span>
            <p className="text-txt-secondary leading-relaxed">
              SFI = {fmtNum(classData.sfi.sfi_top, 3)} vs Null Mean = {fmtNum(classData.sfi.sfi_null_mean, 3)}.
            </p>
          </div>
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="text-[10px] text-txt-muted font-bold uppercase block">Why It Matters</span>
            <p className="text-txt-secondary leading-relaxed">
              Z-score = {fmtNum(classData.sfi.z, 2)}. Excess fragility is only meaningful relative to the Monte Carlo null; it is one condition of the flag, not a verdict.
            </p>
          </div>
          <div className="p-3 rounded-lg border border-border bg-bg-elevated space-y-1">
            <span className="text-[10px] text-txt-muted font-bold uppercase block">What to Investigate Next</span>
            <p className="text-txt-secondary leading-relaxed">
              Test whether suppressing this feature via R1 Feature Ablation affects classification accuracy.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>
);
