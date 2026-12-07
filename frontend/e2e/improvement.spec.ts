import { test, expect, APIRequestContext, Page } from "@playwright/test";

const API = "/api/v1";

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Dataset with real defects: missing cells, duplicate rows, a constant column and class imbalance. */
function buildDirtyCsv(): string {
  const rnd = lcg(11);
  const rows: string[] = [];
  const mk = (label: string, off: number, i: number) =>
    [
      Math.floor(rnd() * 59999) + 1,
      (rnd() * 1e5 + off).toFixed(3),
      Math.floor(rnd() * 499) + 1,
      i % 40 === 0 ? "" : (rnd() * 1e4).toFixed(3), // missing every 40th row
      7, // constant column
      label,
    ].join(",");
  for (let i = 0; i < 400; i++) rows.push(mk("BENIGN", 0, i));
  for (let i = 0; i < 120; i++) rows.push(mk("DDoS", 2e5, i));
  for (let i = 0; i < 20; i++) rows.push(rows[410]); // exact duplicates
  return ["Destination Port,Flow Duration,Total Fwd Packets,Flow Bytes/s,Const Col,Label", ...rows].join("\n");
}

async function auditedDirty(request: APIRequestContext): Promise<{ runId: string; datasetId: string }> {
  const up = await request.post(`${API}/datasets/upload`, {
    multipart: { file: { name: `improvement_e2e_${Date.now()}.csv`, mimeType: "text/csv", buffer: Buffer.from(buildDirtyCsv()) } },
  });
  expect(up.ok()).toBeTruthy();
  const datasetId = (await up.json()).dataset_id as string;
  expect((await request.post(`${API}/datasets/${datasetId}/validate`, { data: { label_col: "Label", benign_label: "BENIGN" } })).ok()).toBeTruthy();
  const start = await request.post(`${API}/audits`, { data: { dataset_id: datasetId, seed: 42 } });
  const runId = (await start.json()).run_id as string;
  for (let i = 0; i < 240; i++) {
    const st = await (await request.get(`${API}/audits/${runId}`)).json();
    if (st.status === "COMPLETED") return { runId, datasetId };
    if (st.status === "FAILED") throw new Error(`audit failed: ${st.error_message}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("audit timed out");
}

async function open(page: Page, runId: string, datasetId: string, path: string) {
  await page.addInitScript(({ runId, datasetId }) => {
    localStorage.setItem("smellscope_active_run", runId);
    localStorage.setItem("smellscope_active_dataset", datasetId);
  }, { runId, datasetId });
  await page.goto(path);
}

const num = (t: string | null) => Number((t ?? "").replace(/[^0-9]/g, ""));

test.describe("Improvement workspace: every control does what it says", () => {
  test("selection shortcuts, checkboxes, refresh and evidence disclosure agree with the backend", async ({ page, request }) => {
    test.setTimeout(120000);
    const { runId, datasetId } = await auditedDirty(request);
    const recs = (await (await request.get(`${API}/audits/${runId}/recommendations`)).json()).recommendations as any[];
    expect(recs.length).toBeGreaterThanOrEqual(3);
    const safe = recs.filter((r) => r.is_safe_under_rsm).length;
    const recommended = recs.filter((r) => r.is_recommended).length;
    const high = recs.filter((r) => r.is_high_priority).length;

    await open(page, runId, datasetId, "/improvement");
    await expect(page.getByText("Dataset Improvement Centre")).toBeVisible({ timeout: 20000 });
    const boxes = page.locator('input[type="checkbox"]');
    await expect(boxes).toHaveCount(recs.length);

    // Button labels carry the backend's counts, and each shortcut selects exactly that many.
    const selectedLabel = page.getByText(/\d+ repairs? selected|Select recommendations to fix/);
    const countChecked = async () => (await boxes.evaluateAll((els) => els.filter((e) => (e as HTMLInputElement).checked).length));

    const shortcut = async (label: string, n: number) => {
      const btn = page.getByRole("button", { name: `${label} (${n})` });
      if (n === 0) { await expect(btn).toBeDisabled(); return; } // nothing to select: the control must say so
      await btn.click();
    };
    await shortcut("Select all safe", safe);
    expect(await countChecked()).toBe(safe);
    await page.getByRole("button", { name: /Clear selection/ }).click();
    expect(await countChecked()).toBe(0);
    await expect(page.getByRole("button", { name: /Generate Repair Plan/ })).toBeDisabled();

    await shortcut("Select recommended", recommended);
    expect(await countChecked()).toBe(recommended);
    await page.getByRole("button", { name: /Clear selection/ }).click();
    await shortcut("Select high priority", high);
    expect(await countChecked()).toBe(high);

    // Individual toggle changes the selection summary and the Generate button state.
    if ((await countChecked()) > 0) await page.getByRole("button", { name: /Clear selection/ }).click();
    else await expect(page.getByRole("button", { name: /Clear selection/ })).toBeDisabled();
    await boxes.first().check();
    await expect(selectedLabel).toContainText("1 repair selected");
    await expect(page.getByRole("button", { name: /Generate Repair Plan/ })).toBeEnabled();
    await boxes.first().uncheck();
    await expect(page.getByRole("button", { name: /Generate Repair Plan/ })).toBeDisabled();

    // Refresh re-requests the recommendations from the backend.
    const refetch = page.waitForResponse((r) => r.url().includes(`/audits/${runId}/recommendations`) && r.request().method() === "GET");
    await page.getByRole("button", { name: "Refresh" }).click();
    expect((await refetch).ok()).toBeTruthy();

    // Advanced evidence reveals measured evidence text from the recommendation.
    await page.getByRole("button", { name: "Advanced evidence" }).first().click();
    await expect(page.getByTestId("rec-evidence").first()).toContainText(recs[0].evidence.description.slice(0, 25));
  });

  test("preview matches the backend, apply is recorded, comparison reflects the repair, rollback restores the original", async ({ page, request }) => {
    test.setTimeout(180000);
    const { runId, datasetId } = await auditedDirty(request);
    const recs = (await (await request.get(`${API}/audits/${runId}/recommendations`)).json()).recommendations as any[];
    const dup = recs.find((r) => r.action_type === "DEDUPLICATE_TRAIN");
    expect(dup).toBeTruthy();

    await open(page, runId, datasetId, "/improvement");
    await expect(page.getByText("Dataset Improvement Centre")).toBeVisible({ timeout: 20000 });
    await page.locator('input[type="checkbox"]').nth(recs.findIndex((r) => r.id === dup.id)).check();
    await page.getByRole("button", { name: /Generate Repair Plan/ }).click();
    await expect(page.getByText("Repair Plan Preview")).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId("rsm-safety-check")).toBeVisible({ timeout: 30000 });

    // What the UI previews equals what the API computes for the same selection.
    const apiPreview = await (await request.post(`${API}/audits/${runId}/repair-plan/preview`, { data: { selected_recs: [dup] } })).json();
    const before = apiPreview.expected_train_size.before;
    const after = apiPreview.expected_train_size.after;
    expect(after).toBeLessThan(before);
    await expect(page.getByText(String(before)).first()).toBeVisible();
    await expect(page.getByText(String(after)).first()).toBeVisible();

    const ack = page.getByTestId("rsm-ack").locator('input[type="checkbox"]');
    if (await ack.count()) await ack.check();
    await page.getByRole("button", { name: /Continue to Apply Improvements|Apply Despite Warnings/i }).click();
    await expect(page.getByTestId("rsm-safety-record")).toBeVisible({ timeout: 30000 });

    // Persistence: the record survives a reload and the backend lists the corrected view.
    const views = await (await request.get(`${API}/audits/${runId}/views`)).json();
    expect(JSON.stringify(views)).toMatch(/view_0001/);
    await page.getByTestId("goto-comparison").click();
    await expect(page).toHaveURL(/\/comparison/);
    const cmp = await (await request.get(`${API}/audits/${runId}/comparison`)).json();
    expect(cmp.data_quality.after.duplicate_records).toBeLessThan(cmp.data_quality.before.duplicate_records);
    expect(cmp.test_integrity.same_test_ids).toBe(true);
    expect(cmp.test_integrity.evaluation_partition).toBe("validation");
    await page.reload();
    await expect(page.getByText(/Dataset Comparison/i).first()).toBeVisible({ timeout: 20000 });

    // Rollback (UI): the lineage ledger can restore the original view, and the backend agrees.
    await page.goto("/remediation");
    await page.getByRole("button", { name: /Step 11/ }).click();
    await expect(page.getByTestId("rollback-view_0000")).toBeVisible({ timeout: 20000 });
    await page.getByTestId("rollback-view_0000").click();
    await expect(page.getByText(/Rollback executed successfully/)).toBeVisible({ timeout: 20000 });
    const after2 = await (await request.get(`${API}/audits/${runId}/views`)).json();
    expect(after2.active_view.view_id).toBe("view_0000");
    expect(after2.views.map((v: any) => v.view_id)).toEqual(["view_0000", "view_0001"]);
  });
});
