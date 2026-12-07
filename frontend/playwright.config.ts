import { defineConfig, devices } from "@playwright/test";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import os from "os";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Every test run gets its own empty storage root (runs, reports, uploads, final-evaluation records) and its
// own server on a dedicated port, so tests never see or change the developer's real datasets and history.
// The bundled benchmark samples are copied in read-only fashion; nothing is written back to ./data or ./runs.
const PORT = Number(process.env.SMELLSCOPE_E2E_PORT || 8765);
// Created once and shared with worker processes through the environment (this file is loaded by each of them).
if (!process.env.SMELLSCOPE_E2E_STORAGE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "smellscope-e2e-"));
  fs.cpSync(path.resolve(__dirname, "..", "data", "samples"), path.join(dir, "data", "samples"), { recursive: true });
  process.env.SMELLSCOPE_E2E_STORAGE = dir;
}
const STORAGE = process.env.SMELLSCOPE_E2E_STORAGE;

export default defineConfig({
  testDir: path.resolve(__dirname, "e2e"),
  testMatch: /.*\.spec\.ts$/,
  timeout: 90000,
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `python -m uvicorn smellscope.server.main:app --host 127.0.0.1 --port ${PORT}`,
    env: {
      ...(process.env as Record<string, string>),
      SMELLSCOPE_HOME: path.join(STORAGE, "runs"),
      SMELLSCOPE_DATA_DIR: path.join(STORAGE, "data"),
    },
    cwd: path.resolve(__dirname, ".."),
    url: `http://127.0.0.1:${PORT}/api/v1/health`,
    reuseExistingServer: false, // never inherit state from a previously started server
    timeout: 30000,
  },
});
