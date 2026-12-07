import { test, expect } from "@playwright/test";

const WORKSPACES = ["Overview", "Dataset", "Audit & Findings", "Improvement", "Verification", "Reports & History", "Settings"];

test.describe("Shell: navigation, theme and cancellation", () => {
  test("sidebar shows the seven workspaces and routes, tabs and back-navigation work", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Workspaces" });
    for (const name of WORKSPACES) await expect(nav.getByRole("link", { name })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");

    await nav.getByRole("link", { name: "Audit & Findings" }).click();
    await expect(page).toHaveURL(/\/audit$/);
    await expect(nav.getByRole("link", { name: "Audit & Findings" })).toHaveAttribute("aria-current", "page");
    const tabs = page.getByRole("tablist", { name: "Audit & Findings" });
    await tabs.getByRole("tab", { name: "Findings" }).click();
    await expect(page).toHaveURL(/\/findings$/);
    await expect(tabs.getByRole("tab", { name: "Findings" })).toHaveAttribute("aria-selected", "true");

    await page.goBack();
    await expect(page).toHaveURL(/\/audit$/);
    await expect(tabs.getByRole("tab", { name: "Audit" })).toHaveAttribute("aria-selected", "true");

    // legacy and direct routes still land in the right workspace
    await page.goto("/heatmap");
    await expect(page).toHaveURL(/\/findings$/);
    await expect(nav.getByRole("link", { name: "Audit & Findings" })).toHaveAttribute("aria-current", "page");
    await page.goto("/history");
    await expect(nav.getByRole("link", { name: "Reports & History" })).toHaveAttribute("aria-current", "page");
    await page.goto("/remediation");
    await expect(nav.getByRole("link", { name: "Improvement" })).toHaveAttribute("aria-current", "page");
  });

  test("theme: Light/Dark/System apply immediately, persist across reload, and never flash", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/settings");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.getByTestId("theme-light").click();
    await expect(html).toHaveAttribute("data-theme", "light");
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe("rgb(243, 245, 248)");

    // The saved theme is applied before the first paint on a fresh load (no dark flash).
    await page.reload({ waitUntil: "commit" });
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(page.getByTestId("theme-light")).toHaveAttribute("aria-checked", "true");

    // System follows the OS preference, live.
    await page.getByTestId("theme-system").click();
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.getByTestId("theme-system")).toHaveAttribute("aria-checked", "true");

    await page.getByTestId("theme-dark").click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.goto("/findings");
    await expect(html).toHaveAttribute("data-theme", "dark");
  });

  test("works offline: no requests to external hosts", async ({ page }) => {
    const external: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (!["127.0.0.1", "localhost"].includes(u.hostname) && u.protocol.startsWith("http")) external.push(r.url());
    });
    for (const route of ["/", "/dataset", "/audit", "/findings", "/improvement", "/comparison", "/reports", "/history", "/settings"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
    }
    expect(external).toEqual([]);
  });

  test("cancelling a running audit in the UI cooperatively stops it and shows a truthful state", async ({ page, request }) => {
    test.setTimeout(120000);
    await page.goto("/dataset");
    await page.locator("select").first().selectOption("smellscope_nids_synthetic_test");
    await page.getByRole("button", { name: /CONTINUE TO VALIDATION/i }).click();
    await page.getByRole("button", { name: /CONTINUE TO PREPROCESSING/i }).click();
    await page.getByRole("button", { name: /CONTINUE TO AUDIT/i }).click();
    await expect(page).toHaveURL(/\/audit/);
    await page.getByRole("button", { name: /RUN SCIENTIFIC AUDIT/i }).click();
    const cancel = page.getByTestId("cancel-audit");
    await expect(cancel).toBeVisible();
    await cancel.click();
    await expect(page.getByTestId("audit-cancelled")).toBeVisible({ timeout: 90000 });
    await expect(page.getByTestId("audit-cancelled")).toContainText(/No results were produced/i);

    // The backend agrees, and the run is listed as CANCELLED with no results available.
    const list = await (await request.get("/api/v1/audits")).json();
    const cancelled = list.find((a: any) => a.status === "CANCELLED");
    expect(cancelled).toBeTruthy();
    expect((await request.get(`/api/v1/audits/${cancelled.run_id}/results`)).status()).toBe(409);

    await page.goto("/history");
    await expect(page.getByText("CANCELLED").first()).toBeVisible();
  });
});

test("settings: detail level persists across reload", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("radio", { name: "advanced" }).click();
  await expect(page.getByRole("radio", { name: "advanced" })).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(page.getByRole("radio", { name: "advanced" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "basic" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "basic" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/no telemetry/i)).toBeVisible();
});

test("narrow screens: navigation is an overlay drawer that opens, navigates and closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const nav = page.locator("#app-navigation");
  await expect(nav).toBeHidden();
  // The page itself never scrolls sideways at this width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);

  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(nav).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav).toBeHidden();

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Dataset" }).click();
  await expect(page).toHaveURL(/\/dataset/);
  await expect(nav).toBeHidden();

  // At desktop width the drawer button is gone and the sidebar is permanent.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("button", { name: "Open navigation" })).toHaveCount(0);
  await expect(nav).toBeVisible();
});
