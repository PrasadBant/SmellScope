import { AuditLogEntry } from "@/types/api";
import { ArrowRight } from "lucide-react";
import { Card, CardHeader, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

interface LogsStepProps {
  activeRunId: any;
  auditLogs: AuditLogEntry[];
  latestRunResult: any;
  logStageFilter: any;
  navigate: (to: string) => void;
  setActiveStage: (stage: any) => void;
  setCurrentStep: any;
  setLogStageFilter: any;
}

export const LogsStep: React.FC<LogsStepProps> = ({ activeRunId, auditLogs, latestRunResult, logStageFilter, navigate, setActiveStage, setCurrentStep, setLogStageFilter }) => (
  <div className="space-y-6">
    <div className="p-4 rounded-xl border border-border bg-bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h3 className="text-base font-bold text-txt-primary">Audit Execution Logs & Traceability</h3>
        <p className="text-xs text-txt-muted mt-1 leading-relaxed">
          Chronological audit trial tracking ingestion, validation, partition splits, heuristic timings, and diagnostic results.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-txt-muted">Filter Stage:</span>
        <select
          value={logStageFilter}
          onChange={(e) => setLogStageFilter(e.target.value)}
          className="rounded border border-border bg-bg-elevated px-2.5 py-1 text-xs font-mono text-txt-primary focus:border-accent-primary focus:outline-none"
        >
          <option value="ALL">All Stages</option>
          <option value="INGESTION">INGESTION</option>
          <option value="VALIDATION">VALIDATION</option>
          <option value="SPLIT">SPLIT</option>
          <option value="CLASS_AUDIT">CLASS_AUDIT</option>
          <option value="COMPLETION">COMPLETION</option>
        </select>
      </div>
    </div>

    <Card className="overflow-hidden">
      <CardHeader className="py-3 px-4 border-b border-border bg-bg-elevated/40">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-txt-primary">
            Execution Log Entries ({auditLogs.filter((l) => logStageFilter === "ALL" || l.stage === logStageFilter).length})
          </span>
          <span className="font-mono text-txt-muted text-[11px]">
            Run ID: {latestRunResult?.run_id || activeRunId || "N/A"}
          </span>
        </div>
      </CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        {auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-txt-muted">
            No execution logs recorded yet. Launch a scientific audit to view the live execution trail.
          </div>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-bg-elevated/70 border-b border-border text-[11px] text-txt-muted uppercase font-bold">
              <tr>
                <th className="p-3">Timestamp (UTC)</th>
                <th className="p-3">Stage</th>
                <th className="p-3 text-center">Level</th>
                <th className="p-3">Operation / Message</th>
                <th className="p-3 text-right">Duration</th>
                <th className="p-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-[11px]">
              {auditLogs
                .filter((l) => logStageFilter === "ALL" || l.stage === logStageFilter)
                .map((log, idx) => (
                  <tr key={idx} className="hover:bg-bg-elevated/40 transition-colors">
                    <td className="p-3 text-txt-muted whitespace-nowrap">
                      {log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : "--"}
                    </td>
                    <td className="p-3 font-semibold text-accent-secondary">
                      {log.stage}
                    </td>
                    <td className="p-3 text-center">
                      <Badge
                        variant={
                          log.level === "ERROR"
                            ? "danger"
                            : log.level === "WARN"
                            ? "warning"
                            : "success"
                        }
                      >
                        {log.level}
                      </Badge>
                    </td>
                    <td className="p-3 text-txt-primary font-sans font-medium">
                      {log.operation}
                    </td>
                    <td className="p-3 text-right text-txt-muted whitespace-nowrap">
                      {log.duration_ms !== undefined ? `${log.duration_ms} ms` : "--"}
                    </td>
                    <td className="p-3 text-txt-secondary max-w-xs truncate text-[10px]">
                      {log.details ? JSON.stringify(log.details) : "--"}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>

    {/* Action Footer */}
    <div className="p-4 rounded-xl border border-border bg-bg-card flex items-center justify-between">
      <Button
        variant="outline"
        size="md"
        onClick={() => setCurrentStep("4_HEURISTICS")}
      >
        Back to Overview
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
