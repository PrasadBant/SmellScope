import { test, expect } from "@playwright/test";

async function freshRun(request: any): Promise<string> {
  // A unique seed gives this test its own run and its own locked partition record.
  const seed = 700000 + Math.floor(Math.random() * 100000);
  const start = await (await request.post("/api/v1/audits", {
    data: { dataset_id: "cic2017_sample_planted", classes: ["PortScan"], seed },
  })).json();
  for (let i = 0; i < 160; i++) {
    const st = await (await request.get(`/api/v1/audits/${start.run_id}`)).json();
    if (st.status === "COMPLETED") return start.run_id;
    if (st.status === "FAILED" || st.status === "CANCELLED") throw new Error(`audit ${st.status}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("audit did not finish");
}

test("final evaluation: one explicit action, recorded, reproducible, and development stays on validation", async ({ page, request }) => {
  test.setTimeout(120000);
  const runId = await freshRun(request);
  await page.addInitScript(({ runId }) => {
    localStorage.setItem("smellscope_active_run", runId);
    localStorage.setItem("smellscope_active_dataset", "cic2017_sample_planted");
  }, { runId });

  // Development: the audit baseline withholds the locked test.
  await page.goto("/audit");
  await page.getByRole("button", { name: /Step 5/ }).click();
  await expect(page.getByTestId("test-locked")).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId("test-locked")).toContainText(/sealed/i);

  // Verification: nothing has touched the test set yet.
  await page.goto("/comparison");
  const panel = page.getByTestId("final-evaluation");
  await expect(panel).toBeVisible({ timeout: 20000 });
  expect((await (await request.get(`/api/v1/audits/${runId}/final-evaluation`)).json()).protocols).toHaveLength(0);

  await page.getByTestId("final-eval-run").click();
  const p1 = page.getByTestId("protocol-P1");
  await expect(p1).toBeVisible({ timeout: 60000 });
  await expect(p1.getByTestId("protocol-status")).toHaveText("Finalized");
  await expect(p1).toContainText("Accuracy");
  await expect(p1).toContainText("original data only");

  // The record on the server matches what the UI shows.
  const rec = (await (await request.get(`/api/v1/audits/${runId}/final-evaluation`)).json()).protocols[0];
  expect(rec.status).toBe("FINALIZED");
  expect(rec.spec.split_hash).toBeTruthy();
  await expect(p1).toContainText(`${(rec.results.before.acc * 100).toFixed(2)}%`);

  // Reproducibility check is recorded; a reload still shows the finalized record.
  await page.getByTestId("final-eval-replicate").click();
  await expect(p1).toContainText(/1 of 1 reproduced identical results/, { timeout: 60000 });
  await page.reload();
  await expect(page.getByTestId("protocol-P1").getByTestId("protocol-status")).toHaveText("Finalized");
});
