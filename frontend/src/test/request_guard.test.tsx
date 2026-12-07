import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { useRequestGuard, isAbortError } from "@/hooks/useRequestGuard";

describe("useRequestGuard", () => {
  it("only the newest request is current; older ones are aborted", () => {
    const { result } = renderHook(() => useRequestGuard());
    const a = result.current();
    const b = result.current();
    expect(a.isCurrent()).toBe(false);
    expect(a.signal.aborted).toBe(true);
    expect(b.isCurrent()).toBe(true);
  });

  it("out-of-order replies: the late reply of the superseded request is ignored", async () => {
    const { result } = renderHook(() => useRequestGuard());
    let shown = "";
    const resolvers: Record<string, (v: string) => void> = {};
    const load = (key: string) => {
      const ticket = result.current();
      return new Promise<string>((r) => (resolvers[key] = r)).then((v) => { if (ticket.isCurrent()) shown = v; });
    };
    const first = load("A");
    const second = load("B");
    resolvers.B("data for B"); await second;   // B answers first
    resolvers.A("data for A"); await first;    // A answers late
    expect(shown).toBe("data for B");
  });

  it("unmounting aborts the pending request so nothing is written afterwards", () => {
    const { result, unmount } = renderHook(() => useRequestGuard());
    const t = result.current();
    unmount();
    expect(t.isCurrent()).toBe(false);
  });

  it("recognises abort errors", () => {
    expect(isAbortError(new DOMException("x", "AbortError"))).toBe(true);
    expect(isAbortError(new Error("x"))).toBe(false);
  });
});
