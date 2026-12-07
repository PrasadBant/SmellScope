import { ClassAuditResult } from "@/types/api";
import { getHeuristicColor } from "./shared";
import { ArrowRight } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { METRIC_EXPLANATIONS, HeuristicKey } from "@/utils/explanations";
import { fmtNum, fmtPct } from "@/utils/format";

interface SmellsStepProps {
  activeClass: string;
  classData: ClassAuditResult;
  publishedData: any;
  setCurrentStep: any;
  setShowPublished: any;
  showPublished: any;
}

export const SmellsStep: React.FC<SmellsStepProps> = ({ activeClass, classData, publishedData, setCurrentStep, setShowPublished, showPublished }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div>
        <h3 className="text-base font-bold text-txt-primary">Check Dataset Design Smells</h3>
        <p className="text-xs text-txt-muted mt-1 leading-relaxed">
          These five research-based checks investigate possible weaknesses in benchmark dataset design.
        </p>
      </div>
      <Button
        variant={showPublished ? "cyan" : "outline"}
        size="sm"
        onClick={() => setShowPublished(!showPublished)}
        className="text-xs shrink-0"
      >
        {showPublished ? "Literature Comparison [ON]" : "Compare Published"}
      </Button>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
      {(["UGT", "WL", "HDF", "PDD", "TC"] as HeuristicKey[]).map((h) => {
        const info = METRIC_EXPLANATIONS[h];
        const val = classData.paper[h];
        const isHighRisk = val !== null && val >= info.threshold;
        const colorClass = getHeuristicColor(val, h);

        return (
          <Card key={h} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-accent-secondary text-sm">{h}</span>
              <Badge variant={isHighRisk ? "danger" : "success"}>
                {isHighRisk ? "HIGH RISK" : "SAFE"}
              </Badge>
            </div>

            <div>
              <h5 className="font-semibold text-txt-primary text-xs leading-snug">{info.fullName}</h5>
              <p className="text-[11px] text-txt-muted leading-relaxed line-clamp-2 mt-0.5">
                {info.simpleDescription}
              </p>
            </div>

            <div className="pt-2 border-t border-border/80 flex items-baseline justify-between">
              <span className="text-[10px] text-txt-muted font-mono uppercase">Score</span>
              <span className="text-lg font-bold font-mono text-txt-primary">
                {fmtNum(val, 3)}
              </span>
            </div>

            <div className="text-[10px] text-txt-muted flex justify-between">
              <span>Provenance:</span>
              <span className="font-mono text-txt-secondary">[measured]</span>
            </div>

            {showPublished && publishedData && (
              <div className="pt-1.5 border-t border-border/60 text-[10px] text-accent-secondary font-mono flex justify-between">
                <span>EuroS&P 2024:</span>
                <span>
                  {publishedData["cic-ids-2017"]?.classes?.[activeClass.toLowerCase()]?.[h]?.toFixed(3) || "Ref"}
                </span>
              </div>
            )}
          </Card>
        );
      })}
    </div>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <span className="text-xs text-txt-muted">
        Evaluated Class: <strong className="text-txt-primary font-mono">{activeClass}</strong> (N={classData.n} flows)
      </span>
      <Button
        variant="primary"
        size="md"
        className="gap-2 font-bold"
        onClick={() => setCurrentStep("5_BASELINE")}
      >
        CONTINUE TO BASELINE EVALUATION <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  </div>
);
