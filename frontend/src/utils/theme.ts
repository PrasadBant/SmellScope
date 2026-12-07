import { useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "smellscope.theme";
const DEFAULT_PREFERENCE: ThemePreference = "dark";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function readThemePreference(): ThemePreference {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return v === "light" || v === "dark" || v === "system" ? v : DEFAULT_PREFERENCE;
  } catch {
    return DEFAULT_PREFERENCE;
  }
}

export function resolveTheme(preference: ThemePreference, systemPrefersLight: boolean): ResolvedTheme {
  if (preference === "system") return systemPrefersLight ? "light" : "dark";
  return preference;
}

const systemPrefersLight = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: light)").matches
    : false;

export function getResolvedTheme(): ResolvedTheme {
  return resolveTheme(readThemePreference(), systemPrefersLight());
}

/** Write the resolved theme to <html data-theme> and tell subscribers (charts re-read colours). */
export function applyTheme(): ResolvedTheme {
  const resolved = getResolvedTheme();
  document.documentElement.setAttribute("data-theme", resolved);
  notify();
  return resolved;
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* storage unavailable (private mode): the choice lasts for this session only via the attribute */
  }
  document.documentElement.setAttribute("data-theme", resolveTheme(preference, systemPrefersLight()));
  notify();
}

/** Call once at startup. Follows the OS setting while the preference is "system". */
export function initTheme(): void {
  applyTheme();
  if (typeof window.matchMedia === "function") {
    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (readThemePreference() === "system") applyTheme();
    });
  }
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useTheme() {
  const resolved = useSyncExternalStore(subscribe, getResolvedTheme, () => "dark" as ResolvedTheme);
  const preference = useSyncExternalStore(subscribe, readThemePreference, () => DEFAULT_PREFERENCE);
  return { preference, resolved, setPreference: setThemePreference };
}

/** Read a colour token (stored as an "r g b" triplet) from the active theme. */
export function cssColor(token: string, alpha?: number): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(`--c-${token}`).trim();
  if (!raw) return "currentColor";
  return alpha === undefined ? `rgb(${raw})` : `rgb(${raw} / ${alpha})`;
}

/** Colours for Plotly, which cannot use CSS variables. */
export function chartColors() {
  return {
    text: cssColor("txt-muted"),
    textStrong: cssColor("txt-primary"),
    axisTitle: cssColor("txt-secondary"),
    grid: cssColor("border-default"),
    series: cssColor("accent-secondary"),
    reference: cssColor("evidence-cached"),
  };
}
