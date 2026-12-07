import React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/utils/cn";
import { useTheme, type ThemePreference } from "@/utils/theme";
import { useAuditContext } from "@/stores/AuditContext";

const THEME_OPTIONS: { value: ThemePreference; label: string; hint: string; icon: React.ReactNode }[] = [
  { value: "light", label: "Light", hint: "Bright surfaces", icon: <Sun className="h-4 w-4" /> },
  { value: "dark", label: "Dark", hint: "Low-glare (default)", icon: <Moon className="h-4 w-4" /> },
  { value: "system", label: "System", hint: "Follow the operating system", icon: <Monitor className="h-4 w-4" /> },
];

export const SettingsScreen: React.FC = () => {
  const { preference, resolved, setPreference } = useTheme();
  const { viewMode, setViewMode } = useAuditContext();

  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="settings-screen">
      <div>
        <h1 className="text-lg font-bold text-txt-primary">Settings</h1>
        <p className="text-xs text-txt-muted">Preferences are stored in this browser only. Nothing leaves your machine.</p>
      </div>

      <section className="surface-card p-4 space-y-3" aria-labelledby="theme-heading">
        <div>
          <h2 id="theme-heading" className="text-sm font-semibold text-txt-primary">Appearance</h2>
          <p className="text-xs text-txt-muted">
            Active theme: <span className="font-mono text-txt-secondary" data-testid="resolved-theme">{resolved}</span>
          </p>
        </div>
        <div role="radiogroup" aria-labelledby="theme-heading" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {THEME_OPTIONS.map((o) => {
            const selected = preference === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected}
                data-testid={`theme-${o.value}`}
                onClick={() => setPreference(o.value)}
                className={cn(
                  "flex items-center gap-3 rounded-lg border p-3 text-left transition-colors",
                  selected
                    ? "border-border-active bg-accent-primary/10 text-txt-primary"
                    : "border-border bg-bg-elevated text-txt-secondary hover:bg-bg-hover"
                )}
              >
                <span className={selected ? "text-accent-secondary" : "text-txt-muted"}>{o.icon}</span>
                <span>
                  <span className="block text-xs font-semibold">{o.label}</span>
                  <span className="block text-[11px] text-txt-muted">{o.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="surface-card p-4 space-y-3" aria-labelledby="detail-heading">
        <div>
          <h2 id="detail-heading" className="text-sm font-semibold text-txt-primary">Level of detail</h2>
          <p className="text-xs text-txt-muted">Advanced shows the full scientific evidence on each screen. Basic keeps it short.</p>
        </div>
        <div role="radiogroup" aria-labelledby="detail-heading" className="inline-flex rounded-lg border border-border bg-bg-elevated p-0.5 text-xs">
          {(["basic", "advanced"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={viewMode === m}
              onClick={() => setViewMode(m)}
              className={cn(
                "px-3 py-1.5 rounded capitalize transition-colors",
                viewMode === m ? "bg-accent-primary text-white font-semibold" : "text-txt-muted hover:text-txt-primary"
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </section>

      <section className="surface-card p-4 space-y-1" aria-labelledby="priv-heading">
        <h2 id="priv-heading" className="text-sm font-semibold text-txt-primary">Privacy & offline use</h2>
        <p className="text-xs text-txt-muted">
          SmellScope runs locally. Fonts and charts are bundled with the application, no telemetry is sent, and reports are self-contained HTML files.
        </p>
      </section>
    </div>
  );
};
