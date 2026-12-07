import { ClassAuditResult } from "@/types/api";
import { ArrowRight, Info } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface GgiStepProps {
  classData: ClassAuditResult;
  navigate: (to: string) => void;
  setActiveStage: (stage: any) => void;
  setCurrentStep: any;
}

export const GgiStep: React.FC<GgiStepProps> = ({ classData, navigate, setActiveStage, setCurrentStep }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card">
      <h3 className="text-base font-bold text-txt-primary">Test Model Generalisation</h3>
      <p className="text-xs text-txt-muted mt-1 leading-relaxed">
        SmellScope examines whether performance remains consistent under the supported evaluation conditions.
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <Card className="p-4 space-y-2">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">
          Random IID Split F1
        </span>
        <p className="text-2xl font-bold font-mono text-txt-primary">
          {classData.ggi.f1_random !== null ? `${(classData.ggi.f1_random * 100).toFixed(1)}%` : "N/A"}
        </p>
        <span className="text-[11px] text-txt-muted leading-relaxed block">
          Standard stratified test split where attack instances are randomly mixed.
        </span>
      </Card>

      <Card className="p-4 space-y-2">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">
          Grouped / Subtype Split F1
        </span>
        <p className="text-2xl font-bold font-mono text-accent-secondary">
          {classData.ggi.f1_grouped !== null ? `${(classData.ggi.f1_grouped * 100).toFixed(1)}%` : "N/A"}
        </p>
        <span className="text-[11px] text-txt-muted leading-relaxed block">
          {classData.ggi.grouping === "provenance" ? "Evaluation on held-out capture groups (provenance column)." : "Evaluation on held-out clusters of the attack class: a proxy for variants, not true capture provenance."}
        </span>
      </Card>

      <Card className="p-4 space-y-2">
        <span className="text-[10px] uppercase font-bold text-txt-muted tracking-wider">
          Generalisation Gap Index (GGI)
        </span>
        <p className="text-2xl font-bold font-mono text-status-warning">
          {classData.ggi.gap !== null ? classData.ggi.gap.toFixed(3) : "N/A"}
        </p>
        <span className="text-[11px] text-txt-muted leading-relaxed block">
          Gap = F1 random − F1 grouped. Negative means no loss on unseen groups.
        </span>
      </Card>
    </div>

    {/* GGI Interpretation Card */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">GGI Generalisation Evaluation & Provenance</CardTitle>
      </CardHeader>
      <CardContent className="p-4 space-y-3">
        <div className="p-3.5 rounded-lg border border-border bg-bg-elevated flex items-start gap-3">
          <Info className="h-4 w-4 text-accent-secondary shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-semibold text-txt-primary">Interpretation & Scientific Benchmark Meaning</p>
            <p className="text-txt-muted leading-relaxed">
              {classData.ggi.gap === null || classData.ggi.gap === undefined
                ? `Not evaluated: ${classData.na_reasons?.["ggi.gap"] ?? classData.na_reasons?.["ggi.f1_grouped"] ?? "no grouping was available for this class."}`
                : classData.ggi.gap < 0.1
                ? "Gap below the 0.10 triage level: no strong evidence that performance depends on group membership."
                : "Gap at or above the 0.10 triage level: performance falls on groups the model did not see. Inspect which groups drive the drop."}
              {classData.ggi.grouping !== "provenance" && classData.ggi.gap != null
                ? " Groups here are clusters of the attack class, so this reflects internal variation, not generalisation across capture environments."
                : ""}
            </p>
          </div>
        </div>

        <div className="flex justify-between items-center text-xs text-txt-muted font-mono pt-1">
          <span>Evidence Provenance: [measured]</span>
          <span>Grouping: {classData.ggi.grouping === "provenance" ? "capture provenance" : "attack-class clusters (proxy)"}{classData.ggi.n_groups ? ` · ${classData.ggi.n_groups} groups` : ""}</span>
        </div>
      </CardContent>
    </Card>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <Button
        variant="outline"
        size="md"
        onClick={() => setCurrentStep("6_SFI")}
      >
        Back to SFI
      </Button>
      <Button
        variant="primary"
        size="md"
        className="gap-2 font-bold"
        onClick={() => {
          setActiveStage("FINDINGS");
          navigate("/findings");
        }}
      >
        VIEW AUDIT FINDINGS <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  </div>
);
