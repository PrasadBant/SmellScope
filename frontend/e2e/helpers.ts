import { expect, APIRequestContext } from "@playwright/test";

export const API = "/api/v1";
export const APPROVAL = { approved: true, warning_ack: true, approved_at: "e2e" };

/** Deterministic pseudo-random generator so datasets are identical on every run. */
export function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Small two-class dataset with exact duplicate rows. `attackLabel` may be hostile text (escaping tests). */
export function buildCsv(opts: { attackLabel?: string; seed?: number; duplicates?: number } = {}): string {
  const { attackLabel = "DDoS", seed = 5, duplicates = 25 } = opts;
  const rnd = lcg(seed);
  const rows: string[] = [];
  const mk = (label: string, off: number) =>
    [Math.floor(rnd() * 59999) + 1, (rnd() * 1e5 + off).toFixed(3), Math.floor(rnd() * 499) + 1, (rnd() * 1e4).toFixed(3), label].join(",");
  for (let i = 0; i < 400; i++) rows.push(mk("BENIGN", 0));
  for (let i = 0; i < 120; i++) rows.push(mk(attackLabel, 2e5));
  for (let i = 0; i < duplicates; i++) rows.push(rows[420]);
  return ["Destination Port,Flow Duration,Total Fwd Packets,Flow Bytes/s,Label", ...rows].join("\n");
}

export async function waitForAudit(request: APIRequestContext, runId: string, tries = 240) {
  for (let i = 0; i < tries; i++) {
    const st = await (await request.get(`${API}/audits/${runId}`)).json();
    if (st.status === "COMPLETED") return st;
    if (st.status === "FAILED" || st.status === "CANCELLED") throw new Error(`audit ${st.status}: ${st.error_message}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("audit did not finish");
}

/** Upload a CSV into the isolated test server, validate it and run a real audit. */
export async function uploadAndAudit(request: APIRequestContext, csv: string, name: string, seed = 42) {
  const up = await request.post(`${API}/datasets/upload`, {
    multipart: { file: { name: `${name}_${Date.now()}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv) } },
  });
  expect(up.ok(), await up.text()).toBeTruthy();
  const datasetId = (await up.json()).dataset_id as string;
  const val = await request.post(`${API}/datasets/${datasetId}/validate`, { data: { label_col: "Label", benign_label: "BENIGN" } });
  expect(val.ok(), await val.text()).toBeTruthy();
  const start = await request.post(`${API}/audits`, { data: { dataset_id: datasetId, seed } });
  const runId = (await start.json()).run_id as string;
  await waitForAudit(request, runId);
  return { datasetId, runId };
}

/** Apply the deduplication recommendation through the real preview -> apply API. */
export async function applyDeduplication(request: APIRequestContext, runId: string) {
  const recs = (await (await request.get(`${API}/audits/${runId}/recommendations`)).json()).recommendations as any[];
  const dup = recs.find((r) => r.action_type === "DEDUPLICATE_TRAIN");
  expect(dup, "dataset must contain duplicates").toBeTruthy();
  const preview = await (await request.post(`${API}/audits/${runId}/repair-plan/preview`, { data: { selected_recs: [dup] } })).json();
  const applied = await request.post(`${API}/audits/${runId}/repair-plan/apply`, { data: { preview_id: preview.preview_id, approval: APPROVAL } });
  expect(applied.ok(), await applied.text()).toBeTruthy();
  return preview;
}

export function activate(runId: string, datasetId: string) {
  return { runId, datasetId };
}
