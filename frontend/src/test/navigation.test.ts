import { describe, expect, it } from "vitest";
import { WORKSPACES, workspaceFor } from "@/layouts/navigation";

describe("workspace navigation", () => {
  it("has exactly the seven agreed workspaces", () => {
    expect(WORKSPACES.map((w) => w.name)).toEqual([
      "Overview", "Dataset", "Audit & Findings", "Improvement", "Verification", "Reports & History", "Settings",
    ]);
  });

  it.each([
    ["/", "overview"], ["/home", "overview"], ["/overview", "overview"],
    ["/dataset", "dataset"], ["/ingestion", "dataset"],
    ["/audit", "audit"], ["/findings", "audit"], ["/heatmap", "audit"], ["/diagnostics", "audit"],
    ["/improvement", "improvement"], ["/remediation", "improvement"],
    ["/comparison", "verification"],
    ["/reports", "reports"], ["/export", "reports"], ["/history", "reports"],
    ["/settings", "settings"],
  ])("maps %s to the %s workspace", (path, id) => {
    expect(workspaceFor(path)?.id).toBe(id);
  });

  it("does not match unrelated prefixes", () => {
    expect(workspaceFor("/auditorium")).toBeUndefined();
  });

  it("every workspace tab path is unique", () => {
    const paths = WORKSPACES.flatMap((w) => w.tabs.map((t) => t.path));
    expect(new Set(paths).size).toBe(paths.length);
  });
});
