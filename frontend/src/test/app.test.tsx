import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { App } from "../App";
import { formatPercent, formatNumber, formatDelta } from "../utils/cn";

describe("SmellScope 2.1 Simplified Frontend Shell & Foundation", () => {
  it("renders brand title, subtitle, and scientific disclaimer", () => {
    render(<App />);
    expect(screen.getByText("SMELLSCOPE")).toBeInTheDocument();
    expect(screen.getByText("Dataset Auditor")).toBeInTheDocument();
    expect(screen.getByText(/Scientific Auditor · NIDS Benchmark Trust/i)).toBeInTheDocument();
  });

  it("renders 6-stage scientific workflow stepper (dataset -> audit -> findings -> improvement -> comparison -> reports)", () => {
    render(<App />);
    for (const label of ["DATASET", "AUDIT", "FINDINGS", "IMPROVEMENT", "COMPARISON", "REPORTS"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // The old optional-remediation stage is no longer part of the stepper.
    expect(screen.queryByText("REMEDIATION (OPT.)")).not.toBeInTheDocument();
  });

  it("renders the seven workspace links", () => {
    render(<App />);
    const nav = screen.getByRole("navigation", { name: "Workspaces" });
    for (const name of ["Overview", "Dataset", "Audit & Findings", "Improvement", "Verification", "Reports & History", "Settings"]) {
      expect(within(nav).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(nav).getAllByRole("link")).toHaveLength(7);
  });

  it("formats scientific metrics accurately", () => {
    expect(formatPercent(0.9542)).toBe("95.4%");
    expect(formatPercent(null)).toBe("N/A");
    expect(formatNumber(12500)).toBe("12,500");
    expect(formatDelta(0.0456)).toBe("+0.0456");
    expect(formatDelta(-0.0210)).toBe("-0.0210");
  });
});
