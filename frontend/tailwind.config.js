import plugin from "tailwindcss/plugin";
import { buildThemeCss, tailwindColors } from "./design-tokens.mjs";

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Same class names as before (bg-bg-card, text-txt-primary, text-emerald-400 ...), now driven by
      // per-theme CSS variables generated from design-tokens.mjs.
      colors: tailwindColors(),
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        'panel': '0 4px 20px -2px rgb(var(--shadow-color) / var(--shadow-panel-a))',
        'elevated': '0 8px 30px -4px rgb(var(--shadow-color) / var(--shadow-elevated-a))',
        'blue-glow': '0 0 15px -3px rgb(var(--c-accent-primary) / 0.3)',
      },
      borderRadius: {
        'card': '10px',
        'subtle': '6px',
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase(buildThemeCss());
    }),
  ],
}
