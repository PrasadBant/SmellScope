import { test, expect } from "@playwright/test";
import { API, applyDeduplication, buildCsv, uploadAndAudit } from "./helpers";

const HOSTILE = `X<img src=x onerror="window.__pwned=1">`;

test.describe("Reports & History: reports are real, offline and safe", () => {
  test("generate from the UI, download, open offline, no script runs, final-evaluation state is stated honestly", async ({ page, request, context }) => {
    test.setTimeout(240000);
    const { runId, datasetId } = await uploadAndAudit(request, buildCsv({ attackLabel: HOSTILE }), "reports_e2e");
    await applyDeduplication(request, runId);
    await page.addInitScript(({ runId, datasetId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", datasetId);
    }, { runId, datasetId });

    // Hostile class name must not execute anywhere in the app UI either.
    const dialogs: string[] = [];
    page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
    await page.goto("/reports");
    await page.getByRole("button", { name: /Step 13/ }).click();
    await expect(page.getByRole("button", { name: /Generate Offline Report/ })).toBeVisible({ timeout: 30000 });
    await page.getByRole("button", { name: /Generate Offline Report/ }).click();
    const link = page.getByRole("link", { name: /Download HTML Report/ });
    await expect(link).toBeVisible({ timeout: 60000 });
    const href = (await link.getAttribute("href"))!;
    expect(href).toContain(`/audits/${runId}/reports/`);

    // The file is a complete, self-contained HTML document.
    const res = await request.get(href);
    expect(res.ok()).toBeTruthy();
    expect(res.headers()["content-type"]).toContain("text/html");
    const html = await res.text();
    expect(html).toMatch(/^\s*<!DOCTYPE html>/i);
    expect(html).not.toMatch(/(src|href)\s*=\s*["']https?:\/\//i);   // nothing fetched from the network
    expect(html).not.toMatch(/url\(\s*["']?https?:/i);
    expect(html).not.toContain(HOSTILE);                             // hostile label is escaped, never raw markup
    expect(html).toContain("&lt;img src=x");
    expect(html).toContain("Final Evaluation (locked test set)");
    expect(html).toContain("Not performed");

    // Opened like a user would (no server-provided scripts, offline): nothing executes.
    const external: string[] = [];
    const rp = await context.newPage();
    rp.on("request", (r) => { if (!r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("data:")) external.push(r.url()); });
    rp.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
    await rp.setContent(html);
    await rp.waitForTimeout(500);
    expect(await rp.evaluate(() => (window as any).__pwned)).toBeUndefined();
    expect(external).toEqual([]);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    expect(dialogs).toEqual([]);

    // After a recorded final evaluation, the report lists it.
    expect((await request.post(`${API}/audits/${runId}/final-evaluation`, { data: {} })).ok()).toBeTruthy();
    const again = await (await request.post(`${API}/audits/${runId}/reports`, { data: { include_rebenchmark: true } })).json();
    const html2 = await (await request.get(again.download_url)).text();
    expect(html2).toContain("Protocol P1");
    expect(html2).not.toContain("Not performed");
  });

  test("history lists real runs and reopens one", async ({ page, request }) => {
    test.setTimeout(180000);
    const a = await uploadAndAudit(request, buildCsv({ seed: 21 }), "history_a", 101);
    const b = await uploadAndAudit(request, buildCsv({ seed: 22 }), "history_b", 102);
    await page.addInitScript(({ runId, datasetId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", datasetId);
    }, { runId: b.runId, datasetId: b.datasetId });
    await page.goto("/history");
    await expect(page.getByText("Audit History")).toBeVisible();
    const rowA = page.getByText(a.runId);
    const rowB = page.getByText(b.runId);
    await expect(rowA).toBeVisible({ timeout: 20000 });
    await expect(rowB).toBeVisible();
    await expect(page.getByText("ACTIVE", { exact: true })).toHaveCount(1);

    // Selecting the older run makes it the active run and opens its findings.
    await rowA.click();
    await expect(page).toHaveURL(/\/findings/);
    expect(await page.evaluate(() => localStorage.getItem("smellscope_active_run"))).toBe(a.runId);
    await page.goto("/history");
    await expect(page.locator("div", { has: page.getByText(a.runId) }).getByText("ACTIVE", { exact: true }).first()).toBeVisible();
  });
});
