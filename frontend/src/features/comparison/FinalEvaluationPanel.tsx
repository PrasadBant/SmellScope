import React, { useCallback, useEffect, useState } from "react";
import { Lock, RefreshCw } from "lucide-react";
import { api } from "@/api/client";
import { useRequestGuard, isAbortError } from "@/hooks/useRequestGuard";
import { Button } from "@/components/ui/Button";
import { fmtPct, fmtSignedPoints } from "@/utils/format";

const METRICS: { key: string; label: string }[] = [
  { key: "acc", label: "Accuracy" },
  { key: "f1", label: "Macro F1" },
  { key: "precision", label: "Precision" },
  { key: "tpr", label: "Recall (TPR)" },
  { key: "fpr", label: "False-positive rate" },
];

const pct = (v: unknown) => fmtPct(v as number | null | undefined, 2);
const signed = (v: unknown) => fmtSignedPoints(v as number | null | undefined);

const STATUS_TEXT: Record<string, string> = {
  FINALIZED: "Finalized",
  RUNNING: "Running",
  INTERRUPTED: "Interrupted: run again to resume",
  FAILED: "Failed: run again to resume",
};

/**
 * The only place the locked test partition is evaluated. Everything else in the workstation is measured
 * on validation data, so this panel states plainly what the action does and records every use.
 */
export const FinalEvaluationPanel: React.FC<{ runId: string }> = ({ runId }) => {
  const [protocols, setProtocols] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsNewProtocol, setNeedsNewProtocol] = useState(false);

  const guard = useRequestGuard();
  const refresh = useCallback(async () => {
    const ticket = guard();
    try {
      const res = await api.getFinalEvaluations(runId, ticket.signal);
      if (ticket.isCurrent()) setProtocols(res.protocols ?? []);
    } catch (e: any) {
      if (ticket.isCurrent() && !isAbortError(e)) setError(e.message);
    } finally {
      if (ticket.isCurrent()) setLoaded(true);
    }
  }, [runId, guard]);

  useEffect(() => {
    setProtocols([]);
    setLoaded(false);
    setNeedsNewProtocol(false);
    setError(null);
    void refresh();
  }, [refresh]);

  const run = async (opts: { new_protocol?: boolean; replicate?: boolean } = {}) => {
    setBusy(true);
    setError(null);
    try {
      await api.runFinalEvaluation(runId, opts);
      setNeedsNewProtocol(false);
      await refresh();
    } catch (e: any) {
      if (e.code === "E_PROTOCOL_FINALIZED") setNeedsNewProtocol(true);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const finalized = protocols.filter((p) => p.status === "FINALIZED");
  const latest = protocols[protocols.length - 1];

  return (
    <section data-testid="final-evaluation" className="surface-card p-4 space-y-3" aria-labelledby="final-eval-title">
      <div className="flex items-start gap-3">
        <Lock className="h-4 w-4 mt-0.5 text-accent-secondary shrink-0" />
        <div className="space-y-1">
          <h2 id="final-eval-title" className="text-sm font-semibold text-txt-primary">
            Final evaluation on the locked test set
          </h2>
          <p className="text-xs text-txt-muted leading-relaxed">
            Everything above was measured on the validation partition. This step scores the original and the improved
            training data once on the sealed test partition. Use it to report your result, not to choose between options:
            changing the configuration afterwards starts a new protocol, and every protocol is recorded and reported.
          </p>
        </div>
      </div>

      {!loaded ? (
        <p className="text-xs text-txt-muted" role="status">Loading…</p>
      ) : (
        <>
          {protocols.length === 0 && (
            <Button variant="primary" size="sm" data-testid="final-eval-run" disabled={busy} isLoading={busy} onClick={() => run()}>
              Run final evaluation
            </Button>
          )}

          {error && (
            <div role="alert" data-testid="final-eval-error" className="rounded-lg border border-status-warning/40 bg-status-warning/10 p-3 text-xs text-txt-primary space-y-2">
              <p>{error}</p>
              {needsNewProtocol && (
                <Button variant="secondary" size="sm" data-testid="final-eval-new-protocol" disabled={busy} onClick={() => run({ new_protocol: true })}>
                  Start a new protocol
                </Button>
              )}
            </div>
          )}

          {protocols.map((p) => (
            <article key={p.protocol_id} data-testid={`protocol-${p.protocol_id}`} className="rounded-lg border border-border bg-bg-elevated p-3 space-y-2">
              <header className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-txt-primary">
                  Protocol {p.protocol_id}
                  <span className="ml-2 font-normal text-txt-muted">
                    {p.spec.remediated_view_id ? `original vs ${p.spec.remediated_view_id}` : "original data only"}
                  </span>
                </span>
                <span data-testid="protocol-status" className="font-mono text-txt-secondary">{STATUS_TEXT[p.status] ?? p.status}</span>
              </header>

              {p.results && (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-txt-muted">
                      <th className="py-1 font-medium">Metric (locked test)</th>
                      <th className="py-1 font-medium">Original</th>
                      {p.spec.remediated_view_id && <th className="py-1 font-medium">Improved</th>}
                      {p.spec.remediated_view_id && <th className="py-1 font-medium">Change</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {METRICS.map((m) => (
                      <tr key={m.key} className="border-t border-border">
                        <td className="py-1 text-txt-secondary">{m.label}</td>
                        <td className="py-1 font-mono">{pct(p.results.before?.[m.key])}</td>
                        {p.spec.remediated_view_id && <td className="py-1 font-mono">{pct(p.results.after?.[m.key])}</td>}
                        {p.spec.remediated_view_id && <td className="py-1 font-mono">{signed(p.results.delta?.[m.key])}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {p.prior_finalized_protocols > 0 && (
                <p className="text-[11px] text-status-warning">
                  This test partition had already been used by {p.prior_finalized_protocols} earlier protocol(s) when this one started. Report all of them.
                </p>
              )}
              {(p.replications?.length ?? 0) > 0 && (
                <p className="text-[11px] text-txt-muted">
                  Reproducibility checks: {p.replications.filter((r: any) => r.reproduced).length} of {p.replications.length} reproduced identical results.
                </p>
              )}

              <details className="text-[11px] text-txt-muted">
                <summary className="cursor-pointer text-txt-secondary">Record (what was evaluated)</summary>
                <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 font-mono">
                  <dt>Dataset</dt><dd className="break-all">{p.spec.dataset_id} · {String(p.spec.dataset_sha256).slice(0, 16)}…</dd>
                  <dt>Partitions</dt><dd>{p.spec.partition_sizes.train} / {p.spec.partition_sizes.val} / {p.spec.partition_sizes.test} (train / val / test)</dd>
                  <dt>Split hash</dt><dd className="break-all">{String(p.spec.split_hash).slice(0, 24)}…</dd>
                  <dt>Test fingerprint</dt><dd className="break-all">{String(p.spec.test_fingerprint).slice(0, 24)}…</dd>
                  <dt>Audit</dt><dd className="break-all">{p.spec.audit_run_id} · config {p.spec.audit_config_hash}</dd>
                  <dt>Methodology</dt><dd>{p.spec.methodology_version} · policy {p.spec.partition_policy}</dd>
                  <dt>Training view</dt><dd className="break-all">{String(p.spec.original_view_hash).slice(0, 16)}… → {p.spec.remediated_view_hash ? `${String(p.spec.remediated_view_hash).slice(0, 16)}…` : "none"}</dd>
                  <dt>Model</dt><dd>{p.spec.model.algorithm} {JSON.stringify(p.spec.model.params)} · seed {p.spec.seed}</dd>
                  <dt>Evaluated</dt><dd>{p.finished_at ?? p.started_at}</dd>
                </dl>
              </details>
            </article>
          ))}

          {protocols.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {latest?.status !== "FINALIZED" ? (
                <Button variant="primary" size="sm" data-testid="final-eval-run" disabled={busy} isLoading={busy} onClick={() => run()}>
                  Resume final evaluation
                </Button>
              ) : (
                <>
                  <Button variant="secondary" size="sm" data-testid="final-eval-replicate" disabled={busy} onClick={() => run({ replicate: true })}>
                    <RefreshCw className="h-3.5 w-3.5 mr-1" /> Verify reproducibility
                  </Button>
                  <Button variant="ghost" size="sm" data-testid="final-eval-rerun" disabled={busy} onClick={() => run()}>
                    Evaluate the current configuration
                  </Button>
                </>
              )}
              <span className="self-center text-[11px] text-txt-muted">
                {finalized.length} finalized protocol(s) on this test partition
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
};
