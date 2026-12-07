import { test, expect } from "@playwright/test";

test("dataset health reports infinite and non-numeric values from an uploaded file", async ({ page }) => {
  test.setTimeout(90000);
  const rows = ["Label,Flow Duration,Total Fwd Packets,Destination Port"];
  for (let i = 0; i < 30; i++) rows.push(`BENIGN,${100 + i},${5 + (i % 7)},${1000 + i}`);
  for (let i = 0; i < 12; i++) rows.push(`BENIGN,Infinity,${5 + i},${2000 + i}`); // 12 infinite cells
  for (let i = 0; i < 30; i++) rows.push(`ATTACK,${500 + i},${50 + (i % 9)},${80 + (i % 3)}`);
  for (let i = 0; i < 7; i++) rows.push(`ATTACK,${900 + i},oops,${90 + i}`); // 7 non-numeric cells

  await page.goto("/dataset");
  await page.locator('input[type="file"]').setInputFiles({
    name: "health_probe.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(rows.join("\n")),
  });
  await expect(page.getByRole("button", { name: /CONTINUE TO VALIDATION/i })).toBeEnabled({ timeout: 20000 });
  await page.getByRole("button", { name: /CONTINUE TO VALIDATION/i }).click();
  await expect(page.getByText("Check Dataset Health")).toBeVisible();

  await expect(page.getByText(/12 infinite cell\(s\) in 1 column\(s\) were converted to missing/)).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/7 non-numeric cell\(s\) in 1 column\(s\) were converted to missing/)).toBeVisible();
  await page.screenshot({ path: "test-results/dataset-health.png" });
});
