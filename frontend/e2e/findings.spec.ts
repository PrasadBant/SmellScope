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

test.describe("Findings: controls and honest wording", () => {
  test("tabs, class selector and action buttons work; categories and conclusions are not invented", async ({ page, request }) => {
    test.setTimeout(180000);
    const seed = 400000 + Math.floor(Math.random() * 90000);
    const start = await (await request.post("/api/v1/audits", { data: { dataset_id: "cic2017_sample_planted", classes: ["PortScan", "DDoS"], seed } })).json();
    for (let i = 0; i < 240; i++) {
      const st = await (await request.get(`/api/v1/audits/${start.run_id}`)).json();
      if (st.status === "COMPLETED") break;
      await new Promise((r) => setTimeout(r, 500));
    }
    await page.addInitScript(({ runId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", "cic2017_sample_planted");
    }, { runId: start.run_id });
    await page.goto("/findings");
    const main = page.locator("main");
    await expect(main.getByText("Dataset Trust & Quality Assessment")).toBeVisible({ timeout: 30000 });
    await main.getByRole("button", { name: "DDoS", exact: true }).click();
    await expect(main.getByText("Section 3 · Reference Baseline Performance (DDoS)")).toBeVisible();

    await main.getByRole("button", { name: /2\. Class/ }).click();
    await expect(main.getByText("Shortcut Fragility Index Decay Curve (DDoS)")).toBeVisible();
    await main.getByRole("button", { name: /3\. Scientific/ }).click();
    await expect(main.getByText("Per-Class Smell Severity Heatmap")).toBeVisible();
    await expect(main.getByText(/Attack Artefact|Benign Traffic|Taxonomy Taxonomy|cyan line/)).toHaveCount(0);
    await main.getByRole("button", { name: /4\. Recommendations/ }).click();
    await expect(main.getByText(/preregistered shortcut rule/).first()).toBeVisible();
    await expect(main.getByText(/cryptographic|locked test set/i)).toHaveCount(0);

    await main.getByRole("button", { name: "Improve My Dataset" }).first().click();
    await expect(page).toHaveURL(/\/improvement/);
    await page.goBack();
    await main.getByRole("button", { name: /2\. Class/ }).click();
    await main.getByRole("button", { name: "Generate Final Report" }).click();
    await expect(page).toHaveURL(/\/reports/);
  });
});
