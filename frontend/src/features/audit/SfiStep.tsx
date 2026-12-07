import { ClassAuditResult } from "@/types/api";
import { Activity, AlertTriangle, ArrowRight, TrendingDown, Layers, ChevronDown, ChevronUp, Sliders, HelpCircle, Info } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { MetricCard } from "@/components/ui/MetricCard";
import { SfiDecayPlot } from "@/features/diagnostics/SfiDecayPlot";
import { FlagChecklist } from "./shared";

interface SfiStepProps {
  classData: ClassAuditResult;
  setCurrentStep: any;
  setShowMathDetails: any;
  showMathDetails: any;
}

export const SfiStep: React.FC<SfiStepProps> = ({ classData, setCurrentStep, setShowMathDetails, showMathDetails }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card">
      <h3 className="text-base font-bold text-txt-primary">Investigate Shortcut Sensitivity</h3>
      <p className="text-xs text-txt-muted mt-1 leading-relaxed">
        SmellScope investigates how sensitive the model is to changes in selected features.
      </p>
    </div>

    {/* NA Reason Alert if SFI was not applicable */}
    {(classData.na_reasons?.["sfi"] || classData.na_reasons?.["sfi.recall_baseline"]) && (
      <div className="p-4 rounded-xl border border-amber-800/80 bg-amber-950/30 text-amber-200 text-xs flex items-start gap-3">
        <Info className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">SFI Evaluation Notice (Not Applicable)</p>
          <p className="leading-relaxed">
            {classData.na_reasons["sfi"] || classData.na_reasons["sfi.recall_baseline"]}
          </p>
        </div>
      </div>
    )}

    {/* SFI Zero-finding State vs Flagged State Banner */}
    {!classData.sfi.flag && !(classData.na_reasons?.["sfi"] || classData.na_reasons?.["sfi.recall_baseline"]) && (
      <div role="status" className="p-4 rounded-xl border border-border bg-bg-elevated text-txt-secondary text-xs flex items-start gap-3">
        <Info className="h-4 w-4 shrink-0 text-accent-secondary mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-txt-primary">Not flagged under the preregistered rule</p>
          <p className="leading-relaxed">
            {classData.sfi.z !== null && classData.sfi.z !== undefined
              ? `Perturbation did not produce excess fragility beyond the Monte Carlo null (z = ${classData.sfi.z.toFixed(2)}, threshold 2.0).`
              : "The fragility test could not be compared with the null distribution."}{" "}
            This is not proof that no shortcut exists: with few validation examples for a class the test has limited power, so check the conditions below and the HDF score before trusting the class.
          </p>
        </div>
      </div>
    )}

    {classData.sfi.flag && (
      <div className="p-4 rounded-xl border border-rose-800/80 bg-rose-950/30 text-rose-200 text-xs flex items-start gap-3">
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">Significant Shortcut Sensitivity Detected</p>
          <p className="leading-relaxed">
            Model demonstrates excessive recall collapse upon perturbing feature "{classData.sfi.top_features[0]}" (z = {classData.sfi.z !== null ? classData.sfi.z.toFixed(2) : "N/A"} &ge; 2.0). This indicates severe predictive dependency on a dataset-specific artifact.
          </p>
        </div>
      </div>
    )}

    {/* Why this class is or is not flagged: the preregistered rule, with the measured values */}
    <FlagChecklist sfi={classData.sfi} />

    {/* Summary KPIs */}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <MetricCard
        title="Shortcut Fragility Index (SFI)"
        value={classData.sfi.sfi_top !== null ? classData.sfi.sfi_top.toFixed(3) : "N/A"}
        subtitle={classData.sfi.flag ? "Suspicion criteria triggered" : "Within null bounds"}
        evidenceType="measured"
        icon={<TrendingDown className="h-4 w-4 text-status-warning" />}
      />
      <MetricCard
        title="Null Mean Fragility"
        value={classData.sfi.sfi_null_mean !== null ? classData.sfi.sfi_null_mean.toFixed(3) : "N/A"}
        subtitle={`z-score: ${classData.sfi.z !== null ? classData.sfi.z.toFixed(2) : "N/A"} (${classData.sfi.n_null_draws ?? "?"} null draws)`}
        evidenceType="measured"
        icon={<Layers className="h-4 w-4 text-accent-secondary" />}
      />
      <MetricCard
        title="Excess Fragility"
        value={classData.sfi.flag_conditions?.excess_fragility ? "DETECTED" : "NORMAL"}
        subtitle={classData.sfi.flag_conditions?.excess_fragility ? "Model collapses on perturbation" : "Gradual graceful degradation"}
        evidenceType="measured"
        icon={<Activity className="h-4 w-4 text-accent-primary" />}
      />
      <MetricCard
        title="Top Candidate Feature"
        value={classData.sfi.top_features[0] || "None"}
        subtitle={`Controllability Category ${classData.sfi.categories[0] || "N/A"}`}
        evidenceType="measured"
        icon={<Sliders className="h-4 w-4 text-emerald-400" />}
      />
    </div>

    {/* Evaluated Shortcut Candidates Table */}
    {classData.sfi.top_features.length > 0 && (
      <Card>
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-sm">Evaluated Shortcut Feature Candidates & Statistical Evidence</CardTitle>
          <CardDescription>
            Features are ranked by permutation importance on the training partition and the fragility test is evaluated on the validation partition. The locked test set is not used.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-bg-elevated/70 border-b border-border text-[11px] text-txt-muted uppercase font-bold">
              <tr>
                <th className="p-3">Candidate Feature</th>
                <th className="p-3">Controllability Category</th>
                <th className="p-3 text-center">Observed SFI</th>
                <th className="p-3 text-center">Null Mean (μ_null)</th>
                <th className="p-3 text-center">z-Score</th>
                <th className="p-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono">
              {classData.sfi.top_features.map((feat, idx) => {
                const cat = classData.sfi.categories[idx] || "UNMAPPED";
                const isTop = idx === 0;
                return (
                  <tr key={feat} className={isTop ? "bg-accent-primary/5" : ""}>
                    <td className="p-3 font-semibold text-txt-primary flex items-center gap-2">
                      <span>{feat}</span>
                      {isTop && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent-primary/20 text-accent-secondary border border-accent-primary/40 font-bold">
                          Top Candidate
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-txt-secondary">
                      Category {cat}
                    </td>
                    <td className="p-3 text-center text-txt-primary font-bold">
                      {isTop && classData.sfi.sfi_top !== null ? classData.sfi.sfi_top.toFixed(3) : "—"}
                    </td>
                    <td className="p-3 text-center text-txt-muted">
                      {classData.sfi.sfi_null_mean !== null ? classData.sfi.sfi_null_mean.toFixed(3) : "—"}
                    </td>
                    <td className="p-3 text-center text-txt-secondary font-bold">
                      {isTop && classData.sfi.z !== null ? classData.sfi.z.toFixed(2) : "—"}
                    </td>
                    <td className="p-3 text-center">
                      {isTop && classData.sfi.flag ? (
                        <Badge variant="danger">FLAGGED</Badge>
                      ) : (
                        <Badge variant="success">SAFE</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    )}

    {/* SFI Decay Curve & Interactive Plotly Chart */}
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-sm">
          SFI Decay Curve vs Monte Carlo Null Distribution
        </CardTitle>
        <CardDescription>
          Comparing model recall collapse under perturbation of candidate feature (
          <strong className="text-txt-primary">{classData.sfi.top_features[0] || "Candidate"}</strong>
          ) against 100 random feature draws.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4 space-y-4">
        {classData.sfi.fragility_curve.delta.length > 0 ? (
          <SfiDecayPlot
            deltas={classData.sfi.fragility_curve.delta}
            recallTop={classData.sfi.fragility_curve.recall_top}
            recallNullMean={classData.sfi.fragility_curve.recall_null_mean}
            topFeatureName={classData.sfi.top_features[0] || "Candidate"}
          />
        ) : (
          <div className="py-12 text-center text-xs text-txt-muted">
            No decay curve data available for this class.
          </div>
        )}

        {/* Expandable Mathematical Details */}
        <div className="pt-2 border-t border-border">
          <button
            onClick={() => setShowMathDetails(!showMathDetails)}
            className="flex items-center justify-between w-full text-xs font-semibold text-txt-muted hover:text-txt-primary py-1"
          >
            <span className="flex items-center gap-1.5">
              <HelpCircle className="h-3.5 w-3.5 text-accent-secondary" />
              Expandable Mathematical Details & Scientific Interpretation
            </span>
            {showMathDetails ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showMathDetails && (
            <div className="pt-3 text-xs text-txt-muted space-y-2 leading-relaxed bg-bg-elevated/40 p-3 rounded-lg mt-2">
              <p>
                <strong>Mathematical Formulation:</strong> Fragility Area = ∫₀¹ [Recall(M, D) - Recall(M, D̃_j(δ))] dδ, evaluated over perturbation levels δ ∈ [0, 1].
              </p>
              <p>
                <strong>Null Distribution:</strong> 100 random feature subsets drawn with replacement from the non-shortcut feature pool to establish empirical null mean (μ_null) and standard deviation (σ_null).
              </p>
              <p>
                <strong>Scientific Caveat:</strong> Feature sensitivity indicates high predictive reliance under tested conditions, but does not provide standalone causal proof of artificial data contamination without domain protocol validation.
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <Button
        variant="outline"
        size="md"
        onClick={() => setCurrentStep("5_BASELINE")}
      >
        Back to Baseline
      </Button>
      <Button
        variant="primary"
        size="md"
        className="gap-2 font-bold"
        onClick={() => setCurrentStep("7_GGI")}
      >
        CONTINUE TO GENERALISATION ANALYSIS <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  </div>
);
