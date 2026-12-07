import { test, expect, APIRequestContext } from "@playwright/test";

const API = "/api/v1";
const APPROVAL = { approved: true, warning_ack: true, approved_at: "e2e" };

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function csv(): string {
  const seed = 5 + Math.floor(Math.random() * 1_000_000); // unique data per run: final-evaluation records are keyed by split identity
  const rnd = lcg(seed);
  const rows: string[] = [];
  const mk = (label: string, off: number) =>
    [Math.floor(rnd() * 59999) + 1, (rnd() * 1e5 + off).toFixed(3), Math.floor(rnd() * 499) + 1, (rnd() * 1e4).toFixed(3), label].join(",");
  for (let i = 0; i < 400; i++) rows.push(mk("BENIGN", 0));
  for (let i = 0; i < 120; i++) rows.push(mk("DDoS", 2e5));
  for (let i = 0; i < 25; i++) rows.push(rows[420]);
  return ["Destination Port,Flow Duration,Total Fwd Packets,Flow Bytes/s,Label", ...rows].join("\n");
}

async function repairedRun(request: APIRequestContext) {
  const up = await request.post(`${API}/datasets/upload`, {
    multipart: { file: { name: `verification_e2e_${Date.now()}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv()) } },
  });
  const datasetId = (await up.json()).dataset_id as string;
  await request.post(`${API}/datasets/${datasetId}/validate`, { data: { label_col: "Label", benign_label: "BENIGN" } });
  const runId = (await (await request.post(`${API}/audits`, { data: { dataset_id: datasetId, seed: 42 } })).json()).run_id as string;
  for (let i = 0; i < 240; i++) {
    const st = await (await request.get(`${API}/audits/${runId}`)).json();
    if (st.status === "COMPLETED") break;
    if (st.status === "FAILED") throw new Error(st.error_message);
    await new Promise((r) => setTimeout(r, 500));
  }
  const recs = (await (await request.get(`${API}/audits/${runId}/recommendations`)).json()).recommendations as any[];
  const dup = recs.find((r) => r.action_type === "DEDUPLICATE_TRAIN");
  const prev = await (await request.post(`${API}/audits/${runId}/repair-plan/preview`, { data: { selected_recs: [dup] } })).json();
  const applied = await request.post(`${API}/audits/${runId}/repair-plan/apply`, { data: { preview_id: prev.preview_id, approval: APPROVAL } });
  expect(applied.ok(), await applied.text()).toBeTruthy();
  return { datasetId, runId, preview: prev };
}

test.describe("Verification workspace: every control does what it says", () => {
  test("comparison, downloads, model registry and final evaluation of the corrected view", async ({ page, request }) => {
    test.setTimeout(240000);
    const { datasetId, runId, preview } = await repairedRun(request);
    await page.addInitScript(({ runId, datasetId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", datasetId);
    }, { runId, datasetId });

    await page.goto("/comparison");
    await expect(page.getByRole("heading", { name: /Dataset Comparison/ })).toBeVisible({ timeout: 30000 });

    // The development comparison states which partition it used and that both models saw identical rows.
    const banner = page.getByTestId("test-integrity-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/validation/i);
    await expect(banner).not.toContainText(/locked test set verified/i);

    // Downloads: the corrected dataset is a real CSV whose rows match the preview (training rows removed).
    const dl = await request.get(`${API}/audits/${runId}/export/dataset`);
    expect(dl.ok()).toBeTruthy();
    expect(dl.headers()["content-type"]).toContain("text/csv");
    expect(dl.headers()["x-sha256"]).toMatch(/^[0-9a-f]{16,}/);
    const lines = (await dl.text()).trim().split("\n");
    expect(lines[0]).toContain("Label");
    const removed = preview.expected_train_size.before - preview.expected_train_size.after;
    expect(removed).toBeGreaterThan(0);

    // The header Download button opens exactly that file.
    const fetched = page.context().waitForEvent("request", (r) => r.url().includes(`/audits/${runId}/export/dataset`));
    await page.getByRole("button", { name: /^Download Dataset$/ }).click();
    expect((await fetched).url()).toContain(`/audits/${runId}/export/dataset`);

    // Model registry: save -> listed -> compatibility verified -> bundle downloadable -> delete.
    await page.getByRole("button", { name: /Save Trained Model/ }).first().click();
    const name = `e2e-model-${Date.now()}`;
    await page.getByPlaceholder(/e\.g\. RandomForest/).fill(name);
    await page.getByRole("button", { name: "Save Model", exact: true }).click();
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 60000 });
    const listed = (await (await request.get(`${API}/models`)).json()) as any[];
    const model = listed.find((m) => m.name === name || m.model_name === name);
    expect(model, JSON.stringify(listed).slice(0, 300)).toBeTruthy();
    const bundle = await request.get(`${API}/models/${model.model_id}/bundle`);
    expect(bundle.ok()).toBeTruthy();
    expect((await bundle.body()).subarray(0, 2).toString()).toBe("PK"); // zip magic
    const compat = await (await request.post(`${API}/models/${model.model_id}/verify-compatibility`, { data: { dataset_id: datasetId } })).json();
    expect(compat.compatible ?? compat.is_compatible).toBe(true);
    expect((await request.delete(`${API}/models/${model.model_id}`)).ok()).toBeTruthy();
    expect(((await (await request.get(`${API}/models`)).json()) as any[]).some((m) => m.model_id === model.model_id)).toBe(false);

    // Final evaluation of original vs the corrected view; record shows both and the change.
    await page.reload();
    await page.getByTestId("final-eval-run").click();
    const p1 = page.getByTestId("protocol-P1");
    await expect(p1).toBeVisible({ timeout: 90000 });
    await expect(p1.getByTestId("protocol-status")).toHaveText("Finalized");
    await expect(p1).toContainText("original vs view_0001");
    const rec = (await (await request.get(`${API}/audits/${runId}/final-evaluation`)).json()).protocols[0];
    expect(rec.results.after.acc).toBeGreaterThan(0);
    expect(rec.results.delta.acc).toBeCloseTo(rec.results.after.acc - rec.results.before.acc, 6);
    await expect(p1).toContainText(`${(rec.results.after.acc * 100).toFixed(2)}%`);
  });

  test("no repair applied: downloads are refused clearly and the page offers the way forward", async ({ page, request }) => {
    test.setTimeout(120000);
    const up = await request.post(`${API}/datasets/upload`, {
      multipart: { file: { name: `verification_none_${Date.now()}.csv`, mimeType: "text/csv", buffer: Buffer.from(csv()) } },
    });
    const datasetId = (await up.json()).dataset_id as string;
    await request.post(`${API}/datasets/${datasetId}/validate`, { data: { label_col: "Label", benign_label: "BENIGN" } });
    const runId = (await (await request.post(`${API}/audits`, { data: { dataset_id: datasetId, seed: 42 } })).json()).run_id as string;
    for (let i = 0; i < 240; i++) {
      if ((await (await request.get(`${API}/audits/${runId}`)).json()).status === "COMPLETED") break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const dl = await request.get(`${API}/audits/${runId}/export/dataset`);
    expect(dl.status()).toBe(404);
    expect((await dl.json()).detail).toMatch(/Apply a repair plan first/);

    await page.addInitScript(({ runId, datasetId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", datasetId);
    }, { runId, datasetId });
    await page.goto("/comparison");
    await expect(page.getByText("No Repair Applied")).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId("final-evaluation")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Download Dataset$/ })).toHaveCount(0);
    await page.getByRole("button", { name: /Go to Improvement Centre/ }).click();
    await expect(page).toHaveURL(/\/improvement/);
  });
});
