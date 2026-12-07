import { describe, it, expect } from "vitest";
import { fmtNum, fmtPct, fmtSignedPoints, isMeasured } from "@/utils/format";

describe("result formatting never invents a number for a missing value", () => {
  it.each([null, undefined, NaN, Infinity])("%s is shown as the missing marker", (v) => {
    expect(fmtNum(v as number | null | undefined)).toBe("N/A");
    expect(fmtPct(v as number | null | undefined)).toBe("N/A");
    expect(fmtSignedPoints(v as number | null | undefined)).toBe("N/A");
    expect(isMeasured(v)).toBe(false);
  });
  it("keeps a real zero", () => {
    expect(fmtNum(0, 3)).toBe("0.000");
    expect(fmtPct(0)).toBe("0.0%");
    expect(fmtSignedPoints(0)).toBe("+0.00 pts");
  });
  it("formats measured values and honours the caller's marker", () => {
    expect(fmtPct(0.12345)).toBe("12.3%");
    expect(fmtPct(0.12345, 2)).toBe("12.35%");
    expect(fmtNum(null, 2, "—")).toBe("—");
    expect(fmtSignedPoints(-0.0123)).toBe("-1.23 pts");
  });
});
