import { describe, expect, it, beforeEach } from "vitest";
import {
  THEMES,
  buildThemeCss,
  contrastRatio,
  paletteHex,
  semanticHex,
  tailwindColors,
  type Theme,
} from "../../design-tokens.mjs";
import {
  THEME_STORAGE_KEY,
  readThemePreference,
  resolveTheme,
  setThemePreference,
} from "@/utils/theme";

const SURFACES = ["app", "workspace", "card", "elevated", "hover", "sidebar"];

describe("design tokens: contrast (WCAG AA 4.5:1 for text)", () => {
  for (const theme of THEMES as Theme[]) {
    it(`${theme}: primary, secondary and muted text are readable on every surface`, () => {
      for (const text of ["primary", "secondary", "muted"]) {
        for (const surface of SURFACES) {
          const ratio = contrastRatio(semanticHex("txt", text, theme), semanticHex("bg", surface, theme));
          expect(ratio, `${theme} txt.${text} on bg.${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it(`${theme}: white text on the primary fill (buttons, active tabs) is AA`, () => {
      expect(contrastRatio("#FFFFFF", semanticHex("accent", "primary", theme))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme}: accent, status and evidence colours are readable as text on cards`, () => {
      const checks: [string, string][] = [
        ["accent", "secondary"],
        ["status", "success"], ["status", "warning"], ["status", "block"],
        ["evidence", "published"], ["evidence", "synthetic"], ["evidence", "cached"],
        ["evidence", "measured"], ["evidence", "target"], ["evidence", "mock"],
      ];
      for (const [group, name] of checks) {
        for (const surface of ["card", "app"]) {
          const ratio = contrastRatio(semanticHex(group, name, theme), semanticHex("bg", surface, theme));
          expect(ratio, `${theme} ${group}.${name} on bg.${surface}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it(`${theme}: palette text shades used by components are readable on cards and on their own tint`, () => {
      const used: [string, number][] = [
        ["emerald", 400], ["emerald", 300], ["amber", 400], ["amber", 300], ["rose", 300], ["rose", 400],
        ["red", 300], ["red", 400], ["cyan", 300], ["blue", 400], ["slate", 400], ["slate", 300],
        ["sky", 400], ["purple", 400], ["purple", 300], ["orange", 400],
      ];
      for (const [hue, shade] of used) {
        const fg = paletteHex(hue, shade, theme);
        const ratio = contrastRatio(fg, semanticHex("bg", "card", theme));
        expect(ratio, `${theme} ${hue}-${shade} on bg.card`).toBeGreaterThanOrEqual(4.5);
      }
      // text-X-300/400 over bg-X-950 style tints
      for (const hue of ["emerald", "amber", "rose", "red"]) {
        const ratio = contrastRatio(paletteHex(hue, 300, theme), paletteHex(hue, 950, theme));
        expect(ratio, `${theme} ${hue}-300 on ${hue}-950`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe("design tokens: generated CSS", () => {
  it("defines every semantic token for both themes", () => {
    const css = buildThemeCss();
    const dark = css[':root, [data-theme="dark"]'];
    const light = css['[data-theme="light"]'];
    expect(dark["--c-bg-card"]).toBeDefined();
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    expect(dark["--c-bg-card"]).not.toEqual(light["--c-bg-card"]);
    expect(dark["color-scheme"]).toBe("dark");
    expect(light["color-scheme"]).toBe("light");
  });

  it("keeps the existing class names working through CSS variables", () => {
    const colors = tailwindColors();
    expect(colors.bg.card).toContain("var(--c-bg-card)");
    expect(colors.txt.primary).toContain("<alpha-value>");
    expect(colors.emerald[400]).toContain("var(--c-emerald-400)");
  });
});

describe("theme runtime", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("defaults to dark and ignores corrupt stored values", () => {
    expect(readThemePreference()).toBe("dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "neon");
    expect(readThemePreference()).toBe("dark");
  });

  it("resolves the system preference", () => {
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("dark", true)).toBe("dark");
  });

  it("persists the choice and updates the document", () => {
    setThemePreference("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    setThemePreference("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });
});
