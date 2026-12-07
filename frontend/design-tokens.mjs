// Single source of truth for the SmellScope design tokens.
// Consumed by tailwind.config.js (emits CSS variables per theme) and by the contrast unit test.
import colors from "tailwindcss/colors";

export const THEMES = ["dark", "light"];

// [dark, light]
export const semantic = {
  bg: {
    app: ["#080A0E", "#F3F5F8"],
    main: ["#080A0E", "#F3F5F8"],
    sidebar: ["#0A0C10", "#FFFFFF"],
    workspace: ["#0D1016", "#EEF1F5"],
    card: ["#11151D", "#FFFFFF"],
    elevated: ["#171C25", "#F7F9FB"],
    hover: ["#1C2330", "#E8ECF2"],
  },
  border: {
    subtle: ["#1B202A", "#E4E8EE"],
    DEFAULT: ["#252C38", "#D3D9E2"],
    active: ["#3B82F6", "#2563EB"],
    highlight: ["#38BDF8", "#0284C7"],
  },
  txt: {
    primary: ["#F5F7FA", "#0F172A"],
    secondary: ["#C4CBD6", "#334155"],
    muted: ["#8993A3", "#5B6678"],
    disabled: ["#626C7C", "#94A3B8"],
  },
  accent: {
    primary: ["#2563EB", "#2563EB"], // white text on this fill is 5.2:1 (the former #3B82F6 gave 3.7:1)
    secondary: ["#38BDF8", "#075985"],
    cyan: ["#38BDF8", "#0369A1"],
  },
  status: {
    success: ["#22C55E", "#166534"],
    warning: ["#F59E0B", "#92400E"],
    block: ["#EF4444", "#B91C1C"],
  },
  evidence: {
    published: ["#38BDF8", "#075985"],
    synthetic: ["#A78BFA", "#6D28D9"],
    cached: ["#FB923C", "#9A3412"],
    measured: ["#22C55E", "#166534"],
    target: ["#3B82F6", "#2563EB"],
    mock: ["#8993A3", "#5B6678"],
  },
};

// Palettes used directly by components (text-emerald-400, bg-rose-950/40, ...). In the light theme the
// scale is remapped (see LIGHT_SHADE) so "light text on dark tint" becomes "dark text on light tint".
export const PALETTE_HUES = ["red", "rose", "emerald", "amber", "cyan", "blue", "sky", "slate", "purple", "orange", "indigo"];
export const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
// Light theme: text shades (300/400) map to dark shades (800/700) so they stay AA-readable on white;
// tints (950/900) map to pale shades.
const LIGHT_SHADE = { 50: 950, 100: 900, 200: 800, 300: 800, 400: 800, 500: 600, 600: 500, 700: 400, 800: 300, 900: 100, 950: 50 };

export function paletteHex(hue, shade, theme) {
  return colors[hue][theme === "dark" ? shade : LIGHT_SHADE[shade]];
}

const SHADOWS = {
  dark: { color: "0 0 0", panel: "0.5", elevated: "0.65" },
  light: { color: "15 23 42", panel: "0.08", elevated: "0.14" },
};

export function hexToTriplet(hex) {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return `${parseInt(n.slice(0, 2), 16)} ${parseInt(n.slice(2, 4), 16)} ${parseInt(n.slice(4, 6), 16)}`;
}

const varName = (...parts) => `--c-${parts.join("-").toLowerCase()}`;

export function semanticHex(group, name, theme) {
  return semantic[group][name][theme === "dark" ? 0 : 1];
}

/** CSS custom properties for each theme, in the shape tailwind's addBase expects. */
export function buildThemeCss() {
  const out = {};
  for (const theme of THEMES) {
    const vars = { "color-scheme": theme };
    for (const [group, names] of Object.entries(semantic)) {
      for (const name of Object.keys(names)) {
        vars[varName(group, name)] = hexToTriplet(semanticHex(group, name, theme));
      }
    }
    for (const hue of PALETTE_HUES) {
      for (const shade of SHADES) {
        vars[varName(hue, shade)] = hexToTriplet(paletteHex(hue, shade, theme));
      }
    }
    vars["--shadow-color"] = SHADOWS[theme].color;
    vars["--shadow-panel-a"] = SHADOWS[theme].panel;
    vars["--shadow-elevated-a"] = SHADOWS[theme].elevated;
    out[theme === "dark" ? ':root, [data-theme="dark"]' : '[data-theme="light"]'] = vars;
  }
  return out;
}

const ref = (...parts) => `rgb(var(${varName(...parts)}) / <alpha-value>)`;

/** Tailwind `theme.extend.colors`: same class names as before, now theme-aware. */
export function tailwindColors() {
  const out = {};
  for (const [group, names] of Object.entries(semantic)) {
    out[group] = Object.fromEntries(Object.keys(names).map((name) => [name, ref(group, name)]));
  }
  for (const hue of PALETTE_HUES) {
    out[hue] = Object.fromEntries(SHADES.map((shade) => [shade, ref(hue, shade)]));
  }
  return out;
}

// --- WCAG contrast helpers (used by tests/contrast.test.ts) ---
function channel(v) {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
export function luminance(hex) {
  const [r, g, b] = hexToTriplet(hex).split(" ").map(Number);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
