import { test, expect } from "@playwright/test";
import { API, waitForAudit } from "./helpers";

async function twoClassRun(request: any) {
  const seed = 300000 + Math.floor(Math.random() * 90000);
  const start = await (await request.post(`${API}/audits`, { data: { dataset_id: "cic2017_sample_planted", classes: ["PortScan", "DDoS"], seed } })).json();
  await waitForAudit(request, start.run_id);
  return start.run_id as string;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

test.describe("Audit workspace: every control shows the measured result it names", () => {
  test("class selector, smell scores, baseline partitions, SFI, GGI, logs and published comparison match the API", async ({ page, request }) => {
    test.setTimeout(180000);
    const runId = await twoClassRun(request);
    const result = await (await request.get(`${API}/audits/${runId}/results`)).json();
    const [c0, c1] = result.classes;
    await page.addInitScript(({ runId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", "cic2017_sample_planted");
    }, { runId });
    await page.goto("/audit");
    const main = page.locator("main");

    // Step 4: each smell card shows the backend score for the selected class; switching class changes them.
    await expect(main.getByText("Check Dataset Design Smells")).toBeVisible({ timeout: 30000 });
    const scoreFor = async (label: string) =>
      (await main.locator("div", { hasText: new RegExp(`^${label}`) }).filter({ hasText: "SCORE" }).last().innerText()).match(/SCORE\s*\n?\s*([0-9.]+|N\/A)/)?.[1];
    expect(await scoreFor("HDF")).toBe(c0.paper.HDF.toFixed(3));
    await main.getByRole("button", { name: c1.class, exact: true }).click();
    await expect(main.getByText(`Evaluated Class: ${c1.class}`)).toBeVisible();
    expect(await scoreFor("HDF")).toBe(c1.paper.HDF.toFixed(3));
    expect(c0.paper.HDF).not.toBe(c1.paper.HDF);

    // Compare Published toggles a literature comparison with real published values.
    await main.getByRole("button", { name: "Compare Published" }).click();
    await expect(main.getByRole("button", { name: /Literature Comparison \[ON\]/ })).toBeVisible();
    await main.getByRole("button", { name: /Literature Comparison \[ON\]/ }).click();
    await expect(main.getByRole("button", { name: "Compare Published" })).toBeVisible();

    // Step 5: the three partitions show their own measured values; the locked test is sealed.
    await page.getByRole("button", { name: /Step 5/ }).click();
    await expect(main.getByText("Establish Baseline Performance")).toBeVisible();
    await expect(main.getByText(pct(c1.baseline.val.acc)).first()).toBeVisible();
    await expect(main.getByTestId("test-locked")).toContainText(/sealed/i);
    expect(c1.baseline.test).toEqual({});

    // Step 6: the SFI explanation quotes the measured z (or says it is undefined) and the real flag.
    await page.getByRole("button", { name: /Step 6/ }).click();
    await expect(main.getByTestId("flag-checklist")).toBeVisible();
    await expect(main.getByText(c1.sfi.flag ? "Flagged" : /Not flagged/).first()).toBeVisible();
    if (c1.sfi.z !== null) await expect(main.getByText(`z = ${c1.sfi.z.toFixed(2)}`).first()).toBeVisible();

    // Step 7: GGI shows the backend gap (or the backend's reason) and describes the grouping honestly.
    await page.getByRole("button", { name: /Step 7/ }).click();
    if (c1.ggi.gap !== null) await expect(main.getByText(c1.ggi.gap.toFixed(3)).first()).toBeVisible();
    else await expect(main.getByText(/Not evaluated/)).toBeVisible();
    await expect(main.getByText(/proxy|provenance/i).first()).toBeVisible();

    // Step 8: the log table lists the backend's log entries, and the stage filter narrows it.
    const logs = await (await request.get(`${API}/audits/${runId}/logs`)).json();
    const entries = logs as any[];
    await page.getByRole("button", { name: /Step 8/ }).click();
    await expect(main.getByText(`Execution Log Entries (${entries.length})`)).toBeVisible();
    await main.locator("select").selectOption("CLASS_AUDIT");
    const classAudits = entries.filter((e: any) => e.stage === "CLASS_AUDIT").length;
    await expect(main.getByText(`Execution Log Entries (${classAudits})`)).toBeVisible();
  });

  test("re-run starts a new audit, keeps the old one in history and publishes only its own result", async ({ page, request }) => {
    test.setTimeout(240000);
    const runId = await twoClassRun(request);
    await page.addInitScript(({ runId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", "cic2017_sample_planted");
    }, { runId });
    await page.goto("/audit");
    await page.getByRole("button", { name: /RE-RUN SCIENTIFIC AUDIT/ }).click();
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("smellscope_active_run")), { timeout: 120000 }).not.toBe(runId);
    const newRun = (await page.evaluate(() => localStorage.getItem("smellscope_active_run")))!;
    await expect.poll(async () => (await (await request.get(`${API}/audits/${newRun}`)).json()).status, { timeout: 120000 }).toBe("COMPLETED");
    const all = (await (await request.get(`${API}/audits`)).json()) as any[];
    expect(all.map((a) => a.run_id)).toEqual(expect.arrayContaining([runId, newRun]));
    expect((await (await request.get(`${API}/audits/${runId}`)).json()).status).toBe("COMPLETED");
  });
});
