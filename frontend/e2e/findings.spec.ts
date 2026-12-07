import { test, expect } from "@playwright/test";

// Two classes on purpose: workstation.spec reuses single-class runs and mutates them (remediation), so
// specs here must not share a run with it.
async function completedRun(request: any): Promise<string> {
  const start = await (await request.post("/api/v1/audits", {
    data: { dataset_id: "cic2017_sample_planted", classes: ["PortScan", "DDoS"], seed: 42 },
  })).json();
  for (let i = 0; i < 120; i++) {
    const st = await (await request.get(`/api/v1/audits/${start.run_id}`)).json();
    if (st.status === "COMPLETED") return start.run_id;
    if (st.status === "FAILED" || st.status === "CANCELLED") throw new Error(`audit ${st.status}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("audit did not finish");
}

test.describe("Findings: evidence is real and explained", () => {
  test("SFI step explains why a class is or is not flagged, using measured values", async ({ page, request }) => {
    test.setTimeout(120000);
    const runId = await completedRun(request);
    const result = await (await request.get(`/api/v1/audits/${runId}/results`)).json();
    const sfi = result.classes[0].sfi;

    await page.addInitScript(({ runId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", "cic2017_sample_planted");
    }, { runId });
    await page.goto("/audit");
    await page.getByRole("button", { name: /Step 6/ }).click();

    const box = page.getByTestId("flag-checklist");
    await expect(box).toBeVisible({ timeout: 20000 });
    await expect(box).toContainText(sfi.flag ? "Flagged as a shortcut suspect" : "Not flagged as a shortcut suspect");
    // The displayed z and delta are the backend's numbers, not placeholders.
    await expect(box).toContainText(`z = ${sfi.z.toFixed(2)}`);
    await expect(box).toContainText(`ΔSFI = ${sfi.delta.toFixed(3)}`);
    await page.screenshot({ path: "test-results/sfi-explained.png" });
  });

  test("Findings scorecards show the backend's scores, never invented ones", async ({ page, request }) => {
    test.setTimeout(120000);
    const runId = await completedRun(request);
    await page.addInitScript(({ runId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", "cic2017_sample_planted");
    }, { runId });
    const scores = await (await request.get(`/api/v1/audits/${runId}/scores`)).json();
    expect(typeof scores.dimensions.data_quality.score).toBe("number"); // the endpoint really returns scores
    await page.goto("/findings");
    const dq = page.getByTestId("score-data_quality");
    await expect(dq).toBeVisible({ timeout: 20000 });
    await expect(dq).toContainText(scores.dimensions.data_quality.score.toFixed(1));
    await expect(dq).not.toContainText("Not evaluated");
  });
});
