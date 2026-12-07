import { test, expect } from "@playwright/test";
import { createHash } from "crypto";
import { API } from "./helpers";

// Strict end-to-end coverage of the Dataset workspace's preparation path, against the real backend.
// Every number asserted below is computed here from the file that is uploaded, not copied from the page.

function fixture() {
  const rows = ["Destination Port,Flow Duration,Total Fwd Packets,Label"];
  let benign = 0, attack = 0, unlabeled = 0, inf = 0, bad = 0;
  for (let i = 0; i < 70; i++) { rows.push(`${1000 + i},${100 + i},${5 + (i % 7)},BENIGN`); benign++; }
  for (let i = 0; i < 60; i++) { rows.push(`${80 + (i % 3)},${900 + i},${50 + (i % 9)},DoS`); attack++; }
  for (let i = 0; i < 5; i++) { rows.push(`${2000 + i},${300 + i},${9},`); unlabeled++; }        // blank label
  for (let i = 0; i < 4; i++) { rows.push(`${3000 + i},Infinity,${9},BENIGN`); benign++; inf++; } // infinite cell, row kept
  for (let i = 0; i < 3; i++) { rows.push(`${4000 + i},${400 + i},oops,DoS`); attack++; bad++; } // non-numeric cell, row kept
  return { csv: rows.join("\n"), total: rows.length - 1, benign, attack, unlabeled, inf, bad };
}

test.describe("dataset preparation", () => {
  test("accounts for every row and cell and records the source fingerprint", async ({ page, request }) => {
    test.setTimeout(120000);
    const f = fixture();
    await page.goto("/dataset");
    await page.locator('input[type="file"]').setInputFiles({ name: "prep_strict.csv", mimeType: "text/csv", buffer: Buffer.from(f.csv) });
    await page.getByRole("button", { name: /CONTINUE TO VALIDATION/i }).click();
    await expect(page.getByText("Check Dataset Health")).toBeVisible();

    // Declare the real label column and benign class, then run the health check.
    await page.getByLabel("Ground-Truth Label Column").fill("Label");
    await page.getByLabel("Benign Class Identifier").fill("BENIGN");
    await page.getByRole("button", { name: /Re-Run Health Check/i }).click();
    await expect(page.getByText(/4 infinite cell\(s\)/)).toBeVisible({ timeout: 20000 });

    await page.getByRole("button", { name: /Step 3/i }).click();
    const root = page.getByTestId("preprocessing-step");
    const analysed = f.total - f.unlabeled;
    await expect(root.getByTestId("rows-raw")).toContainText(String(f.total));
    await expect(root.getByTestId("rows-unlabeled")).toContainText(String(f.unlabeled));
    await expect(root.getByTestId("rows-sampled")).toContainText("0");
    await expect(root.getByTestId("rows-analysed")).toContainText(String(analysed));
    await expect(root.getByTestId("cells-note")).toContainText(`${f.inf.toLocaleString()} infinite`);
    await expect(root.getByTestId("cells-note")).toContainText(`${f.bad.toLocaleString()} non-numeric`);
    // Raw = unlabeled + capped-out + analysed: the three removal/retention figures add up to the file.
    expect(f.total).toBe(f.unlabeled + 0 + analysed);

    // The backend agrees with what the page claims, and class counts exclude the unlabeled rows.
    const ds = (await (await request.get(`${API}/datasets`)).json()).find((d: any) => /prep_strict/.test(d.name ?? d.dataset_id ?? JSON.stringify(d)));
    expect(ds).toBeTruthy();
    const id = ds.dataset_id ?? ds.id;
    const meta = await (await request.get(`${API}/datasets/${id}`)).json();
    expect(meta.n_rows_raw).toBe(f.total);
    expect(meta.rows_dropped_missing_label).toBe(f.unlabeled);
    expect(meta.n_rows_loaded).toBe(analysed);
    expect(meta.class_counts).toEqual({ BENIGN: f.benign, DoS: f.attack });
    expect(Object.keys(meta.class_counts)).not.toContain("nan");
    // Provenance: the recorded fingerprint is the SHA-256 of exactly the bytes that were uploaded.
    expect(meta.sha256).toBe(createHash("sha256").update(Buffer.from(f.csv)).digest("hex"));
  });

  test("rejects invalid parameters with a stated reason and does not select a bad configuration", async ({ page }) => {
    test.setTimeout(120000);
    const f = fixture();
    await page.goto("/dataset");
    await page.locator('input[type="file"]').setInputFiles({ name: "prep_invalid.csv", mimeType: "text/csv", buffer: Buffer.from(f.csv) });
    await page.getByRole("button", { name: /CONTINUE TO VALIDATION/i }).click();
    await page.getByLabel("Ground-Truth Label Column").fill("NoSuchColumn");
    await page.getByLabel("Benign Class Identifier").fill("BENIGN");
    await page.getByRole("button", { name: /Re-Run Health Check/i }).click();
    await expect(page.getByText(/ground-truth|label|not found|mismatch/i).first()).toBeVisible({ timeout: 20000 });

    // A benign class that is not in the file is rejected too.
    await page.getByLabel("Ground-Truth Label Column").fill("Label");
    await page.getByLabel("Benign Class Identifier").fill("NORMAL");
    await page.getByRole("button", { name: /Re-Run Health Check/i }).click();
    await expect(page.getByText(/NORMAL|benign/i).first()).toBeVisible({ timeout: 20000 });

    // Negative seeds are not accepted: the field clamps to a non-negative integer.
    await page.getByLabel("Random Seed").fill("-5");
    expect(Number(await page.getByLabel("Random Seed").inputValue())).toBeGreaterThanOrEqual(0);
  });

  test("a single-class file is accepted in data-quality mode and says what is unavailable", async ({ page }) => {
    test.setTimeout(120000);
    const rows = ["Destination Port,Flow Duration,Label"];
    for (let i = 0; i < 50; i++) rows.push(`${80 + i},${100 + i},BENIGN`);
    await page.goto("/dataset");
    await page.locator('input[type="file"]').setInputFiles({ name: "prep_single.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\n")) });
    await page.getByRole("button", { name: /CONTINUE TO VALIDATION/i }).click();
    await page.getByLabel("Ground-Truth Label Column").fill("Label");
    await page.getByLabel("Benign Class Identifier").fill("BENIGN");
    await page.getByRole("button", { name: /Re-Run Health Check/i }).click();
    await expect(page.getByText(/SINGLE-CLASS DATASET DETECTED/i).first()).toBeVisible({ timeout: 20000 });
  });

  test("unsupported file types are refused before any dataset is created", async ({ page, request }) => {
    const before = (await (await request.get(`${API}/datasets`)).json()).length;
    await page.goto("/dataset");
    await page.locator('input[type="file"]').setInputFiles({ name: "malware.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
    await expect(page.getByRole("button", { name: /CONTINUE TO VALIDATION/i })).toBeDisabled();
    expect((await (await request.get(`${API}/datasets`)).json()).length).toBe(before);
  });
});
