import { test, expect } from "@playwright/test";
import { API, buildCsv, uploadAndAudit } from "./helpers";

// Stale-result protection against a real backend. Responses are deliberately held back or reordered with
// page.route so that the order of arrival differs from the order of the requests.

test.describe("request lifecycle", () => {
  let a: { datasetId: string; runId: string };
  let b: { datasetId: string; runId: string };

  test.beforeAll(async ({ request }) => {
    test.setTimeout(240000);
    a = await uploadAndAudit(request, buildCsv({ seed: 31, duplicates: 6 }), "life_a");
    b = await uploadAndAudit(request, buildCsv({ seed: 32, duplicates: 41 }), "life_b");
  });

  test("rapid dataset switching with an out-of-order reply shows only the last selection", async ({ page }) => {
    await page.addInitScript((id) => localStorage.setItem("smellscope_active_dataset", id), a.datasetId);
    // The reply for dataset A is held for 2.5 s, so it arrives after B's.
    await page.route(new RegExp(`/api/v1/datasets/${a.datasetId}$`), async (route) => {
      await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });
    await page.goto("/dataset");
    await page.locator("select").first().selectOption(b.datasetId);
    const detail = page.getByText("Source Basename:").locator("xpath=../..");
    await expect(detail).toContainText(b.datasetId, { timeout: 15000 });
    await page.waitForTimeout(3500); // let A's late reply arrive
    await expect(detail).toContainText(b.datasetId);
    await expect(detail).not.toContainText(a.datasetId);
  });

  test("after moving between runs in the app, Improvement shows only the current run's recommendations", async ({ page }) => {
    await page.addInitScript(({ r, d }) => {
      localStorage.setItem("smellscope_active_run", r);
      localStorage.setItem("smellscope_active_dataset", d);
    }, { r: a.runId, d: a.datasetId });
    // Recommendations of run A are slow; the user moves to run B before they arrive.
    await page.route(new RegExp(`/audits/${a.runId}/recommendations`), async (route) => {
      await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });
    await page.goto("/improvement");               // run A's recommendations are requested (and held back)
    // Without any reload, move to run B through the History workspace, then back to Improvement.
    await page.getByRole("link", { name: "Reports & History" }).click();
    await page.getByRole("tab", { name: "History" }).click();
    await page.getByText(b.runId).click();
    await expect(page).toHaveURL(/\/findings/);
    await page.getByRole("link", { name: "Improvement" }).click();
    const detected = async (runId: string) =>
      ((await (await page.request.get(`${API}/audits/${runId}/recommendations`)).json()).recommendations as any[])
        .find((r) => r.id === "rec_dq_duplicate_rows").detected as string;
    const detectedA = await detected(a.runId);
    const detectedB = await detected(b.runId);
    expect(detectedA).not.toEqual(detectedB);
    await expect(page.locator("main")).toContainText(detectedB, { timeout: 15000 });
    await page.waitForTimeout(3500); // run A's late recommendations arrive now
    await expect(page.locator("main")).toContainText(detectedB);
    await expect(page.locator("main")).not.toContainText(detectedA);
  });

  test("navigating away during an audit stops watching; returning resumes and shows the finished run", async ({ page, request }) => {
    test.setTimeout(180000);
    await page.addInitScript((d) => localStorage.setItem("smellscope_active_dataset", d), b.datasetId);
    await page.goto("/audit");
    await page.getByRole("button", { name: /RE-?RUN|RUN SCIENTIFIC AUDIT|START/i }).first().click();
    await page.getByRole("button", { name: /cancel/i }).first().waitFor({ timeout: 15000 });
    await page.goto("/settings"); // unmount mid-run
    const runs = await (await request.get(`${API}/audits`)).json();
    expect(runs.length).toBeGreaterThan(0);
    await page.reload();          // browser reload during execution
    await page.goto("/audit");
    // Either the run resumed (a cancel button is visible) or it already finished; it must never be wedged.
    await expect(page.getByRole("button", { name: /cancel/i }).or(page.getByText(/Scientific Audit Active|Audit complete|COMPLETED/i)).first()).toBeVisible({ timeout: 20000 });
  });

  test("a cancelled run publishes no result even if the client asks for it late", async ({ request }) => {
    const start = await request.post(`${API}/audits`, { data: { dataset_id: a.datasetId, seed: 777 } });
    const runId = (await start.json()).run_id as string;
    const cancel = await request.post(`${API}/audits/${runId}/cancel`);
    expect(cancel.ok()).toBeTruthy();
    for (let i = 0; i < 60; i++) {
      const st = await (await request.get(`${API}/audits/${runId}`)).json();
      if (["CANCELLED", "COMPLETED", "FAILED"].includes(st.status)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const final = await (await request.get(`${API}/audits/${runId}`)).json();
    if (final.status === "CANCELLED") {
      const late = await request.get(`${API}/audits/${runId}/results`);
      expect(late.status()).toBe(409);
      await new Promise((r) => setTimeout(r, 2000));
      expect((await (await request.get(`${API}/audits/${runId}`)).json()).status).toBe("CANCELLED");
    } else {
      expect(final.status).toBe("COMPLETED"); // finished before the cancel was accepted: result is legitimately published
    }
  });
});
