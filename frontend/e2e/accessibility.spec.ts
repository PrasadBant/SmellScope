import { test, expect } from "@playwright/test";
import { applyDeduplication, buildCsv, uploadAndAudit } from "./helpers";

// Component-level WCAG 2.x AA check: every visible text node's computed colour against its effective
// (alpha-composited) background, 4.5:1 for normal text and 3:1 for large text (>=24px, or >=18.66px bold).
// Disabled controls are exempt, as WCAG allows. Hover, focus and modal states are not covered.
const scanContrast = () => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) chain.push(c); if (c && c.a >= 1) break; } let acc = { r: 255, g: 255, b: 255, a: 1 }; const root = parse(getComputedStyle(document.body).backgroundColor); if (root && root.a > 0) acc = { ...root, a: 1 }; for (const c of chain.reverse()) acc = over(c, acc); return acc; };
  const out = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (w.nextNode()) {
    const t = w.currentNode; const text = t.nodeValue.trim(); if (!text) continue;
    const el = t.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    if (el.closest("[disabled], [aria-disabled='true']")) continue; // disabled controls are exempt
    let fg = parse(cs.color); if (!fg) continue;
    let eo = 1; for (let e = el; e; e = e.parentElement) eo *= +getComputedStyle(e).opacity; fg = { ...fg, a: fg.a * eo };
    const bg = bgOf(el); const f = over(fg, bg);
    const L1 = lum(f), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
    const large = px >= 24 || (px >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    if (ratio < need) out.push({ text: text.slice(0, 40), ratio: +ratio.toFixed(2), need, px, fg: cs.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`, cls: (el.className || "").toString().slice(0, 70) });
  }
  return out;
};

const ROUTES: [string, string[]][] = [
  ["/", []], ["/dataset", []], ["/audit", ["Step 5", "Step 6", "Step 7", "Step 8"]],
  ["/findings", ["2. Class", "3. Scientific", "4. Recommendations"]], ["/improvement", []],
  ["/remediation", []], ["/comparison", []], ["/reports", ["Step 13"]], ["/history", []], ["/settings", []],
];

test.describe("Accessibility on populated pages", () => {
  let runId = "", datasetId = "";
  test.beforeAll(async ({ request }) => {
    test.setTimeout(240000);
    ({ runId, datasetId } = await uploadAndAudit(request, buildCsv({ seed: 77 }), "a11y"));
    await applyDeduplication(request, runId);
  });

  for (const theme of ["dark", "light"]) {
    test(`${theme}: text contrast meets WCAG AA on every route and tab`, async ({ page }) => {
      test.setTimeout(240000);
      await page.addInitScript(({ runId, datasetId, theme }) => {
        localStorage.setItem("smellscope_active_run", runId);
        localStorage.setItem("smellscope_active_dataset", datasetId);
        localStorage.setItem("smellscope.theme", theme);
      }, { runId, datasetId, theme });
      const failures: string[] = [];
      for (const [route, tabs] of ROUTES) {
        await page.goto(route);
        await page.waitForTimeout(1200);
        for (const tab of ["", ...tabs]) {
          if (tab) {
            await page.getByRole("button", { name: new RegExp(tab) }).first().click();
            await page.waitForTimeout(400);
          }
          const res = await page.evaluate(scanContrast);
          for (const r of res) failures.push(`${route} ${tab}: "${r.text}" ${r.ratio}:1 < ${r.need} (${r.fg} on ${r.bg})`);
        }
      }
      expect(failures, failures.join(String.fromCharCode(10))).toEqual([]);
    });
  }

  test("interactive controls have accessible names and a visible keyboard focus indicator", async ({ page }) => {
    await page.addInitScript(({ runId, datasetId }) => {
      localStorage.setItem("smellscope_active_run", runId);
      localStorage.setItem("smellscope_active_dataset", datasetId);
    }, { runId, datasetId });
    const unnamed: string[] = [];
    for (const [route] of ROUTES) {
      await page.goto(route);
      await page.waitForTimeout(800);
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        document.querySelectorAll("button, a[href], input, select, textarea, [role=button], [role=tab], [role=radio]").forEach((el) => {
          const h = el as HTMLElement;
          if (h.offsetParent === null && getComputedStyle(h).position !== "fixed") return;
          const name = (h.getAttribute("aria-label") || h.getAttribute("aria-labelledby") || h.getAttribute("title") || h.textContent || "").trim()
            || (h as HTMLInputElement).labels?.[0]?.textContent?.trim() || (h.getAttribute("type") === "file" ? "file" : "");
          if (!name) out.push(`${h.tagName.toLowerCase()}.${(h.className || "").toString().slice(0, 50)}`);
        });
        return out;
      });
      for (const b of bad) unnamed.push(`${route}: ${b}`);
    }
    expect(unnamed, unnamed.join(String.fromCharCode(10))).toEqual([]);

    // Tab to the first control on the Overview page: it must show a focus indicator (outline or ring).
    await page.goto("/");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const indicator = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return "none";
      const cs = getComputedStyle(el);
      const outlined = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0;
      const ring = cs.boxShadow && cs.boxShadow !== "none";
      return outlined || ring ? "ok" : "no-indicator";
    });
    expect(indicator).toBe("ok");
  });
});
