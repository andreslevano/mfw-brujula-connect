// GENERADO por scripts/build-tokens.mjs desde design-system/v1/claude-design/tokens.json. No editar a mano.
import type { Config } from 'tailwindcss';

// `colors` sustituye a la paleta por defecto de Tailwind: `bg-red-500` no compila a nada.
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      "transparent": "transparent",
      "current": "currentColor",
      "bg": "rgb(var(--c-bg) / <alpha-value>)",
      "surface": "rgb(var(--c-surface) / <alpha-value>)",
      "surface-muted": "rgb(var(--c-surface-muted) / <alpha-value>)",
      "surface-inverse": "rgb(var(--c-surface-inverse) / <alpha-value>)",
      "tint": "rgb(var(--c-tint) / <alpha-value>)",
      "text": "rgb(var(--c-text) / <alpha-value>)",
      "text-muted": "rgb(var(--c-text-muted) / <alpha-value>)",
      "text-inverse": "rgb(var(--c-text-inverse) / <alpha-value>)",
      "border": "rgb(var(--c-border) / <alpha-value>)",
      "border-strong": "rgb(var(--c-border-strong) / <alpha-value>)",
      "accent": "rgb(var(--c-accent) / <alpha-value>)",
      "on-accent": "rgb(var(--c-on-accent) / <alpha-value>)",
      "link": "rgb(var(--c-link) / <alpha-value>)",
      "action-primary": "rgb(var(--c-action-primary) / <alpha-value>)",
      "action-primary-hover": "rgb(var(--c-action-primary-hover) / <alpha-value>)",
      "on-action-primary": "rgb(var(--c-on-action-primary) / <alpha-value>)",
      "nav": "rgb(var(--c-nav) / <alpha-value>)",
      "nav-hover": "rgb(var(--c-nav-hover) / <alpha-value>)",
      "nav-line": "rgb(var(--c-nav-line) / <alpha-value>)",
      "nav-text": "rgb(var(--c-nav-text) / <alpha-value>)",
      "nav-muted": "rgb(var(--c-nav-muted) / <alpha-value>)",
      "nav-active": "rgb(var(--c-nav-active) / <alpha-value>)",
      "on-nav-active": "rgb(var(--c-on-nav-active) / <alpha-value>)",
      "alert": "rgb(var(--c-alert) / <alpha-value>)",
      "on-alert": "rgb(var(--c-on-alert) / <alpha-value>)",
      "success-text": "rgb(var(--c-success-text) / <alpha-value>)",
      "success-subtle": "rgb(var(--c-success-subtle) / <alpha-value>)",
      "warning-text": "rgb(var(--c-warning-text) / <alpha-value>)",
      "warning-subtle": "rgb(var(--c-warning-subtle) / <alpha-value>)",
      "danger-text": "rgb(var(--c-danger-text) / <alpha-value>)",
      "danger-subtle": "rgb(var(--c-danger-subtle) / <alpha-value>)",
      "info-text": "rgb(var(--c-info-text) / <alpha-value>)",
      "info-subtle": "rgb(var(--c-info-subtle) / <alpha-value>)",
      "neutral-text": "rgb(var(--c-neutral-text) / <alpha-value>)",
      "neutral-subtle": "rgb(var(--c-neutral-subtle) / <alpha-value>)",
      "norte": "rgb(var(--c-norte) / <alpha-value>)",
      "norte-subtle": "rgb(var(--c-norte-subtle) / <alpha-value>)",
      "sur": "rgb(var(--c-sur) / <alpha-value>)",
      "sur-subtle": "rgb(var(--c-sur-subtle) / <alpha-value>)",
      "ia": "rgb(var(--c-ia) / <alpha-value>)",
      "ia-subtle": "rgb(var(--c-ia-subtle) / <alpha-value>)",
      "chart-bar": "rgb(var(--c-chart-bar) / <alpha-value>)",
      "chart-muted": "rgb(var(--c-chart-muted) / <alpha-value>)",
      "chart-peak": "rgb(var(--c-chart-peak) / <alpha-value>)",
      "brand-rule": "rgb(var(--c-brand-rule) / <alpha-value>)",
      "focus": "rgb(var(--c-focus) / <alpha-value>)",
      "scrim": "rgb(var(--c-scrim) / var(--a-scrim))"
    },
    fontFamily: {
      "wordmark": "Cinzel, \"Times New Roman\", serif",
      "heading": "\"Inter Tight\", Inter, system-ui, sans-serif",
      "sans": "Inter, system-ui, -apple-system, \"Segoe UI\", sans-serif",
      "mono": "\"JetBrains Mono\", ui-monospace, Menlo, Consolas, monospace"
    },
    fontSize: {
      "display": [
        "40px",
        {
          "lineHeight": "44px",
          "fontWeight": "700",
          "letterSpacing": "-0.01em"
        }
      ],
      "page-title": [
        "32px",
        {
          "lineHeight": "38px",
          "fontWeight": "700",
          "letterSpacing": "-0.01em"
        }
      ],
      "section-title": [
        "20px",
        {
          "lineHeight": "26px",
          "fontWeight": "700",
          "letterSpacing": "-0.01em"
        }
      ],
      "subsection": [
        "16px",
        {
          "lineHeight": "22px",
          "fontWeight": "600"
        }
      ],
      "kpi": [
        "30px",
        {
          "lineHeight": "34px",
          "fontWeight": "700",
          "letterSpacing": "-0.01em"
        }
      ],
      "lead": [
        "17px",
        {
          "lineHeight": "26px",
          "fontWeight": "400"
        }
      ],
      "body": [
        "15px",
        {
          "lineHeight": "22px",
          "fontWeight": "400"
        }
      ],
      "body-strong": [
        "15px",
        {
          "lineHeight": "22px",
          "fontWeight": "600"
        }
      ],
      "label": [
        "13px",
        {
          "lineHeight": "18px",
          "fontWeight": "600"
        }
      ],
      "secondary": [
        "13px",
        {
          "lineHeight": "18px",
          "fontWeight": "400"
        }
      ],
      "overline": [
        "13px",
        {
          "lineHeight": "16px",
          "fontWeight": "600",
          "letterSpacing": "0.12em"
        }
      ],
      "code": [
        "13px",
        {
          "lineHeight": "18px",
          "fontWeight": "500"
        }
      ],
      "input": [
        "16px",
        {
          "lineHeight": "24px"
        }
      ]
    },
    borderRadius: {
      "none": "0",
      "sm": "4px",
      "md": "8px",
      "lg": "12px",
      "pill": "999px"
    },
    boxShadow: {
      "none": "none",
      "drawer": "var(--shadow-drawer)",
      "modal": "var(--shadow-modal)",
      "toast": "var(--shadow-toast)"
    },
    zIndex: {
      "0": "0",
      "sticky": "5",
      "nav": "10",
      "overlay": "20",
      "toast": "30"
    },
    extend: {
      spacing: {
          "touch": "44px",
          "control-sm": "32px"
        },
      width: {
          "nav": "248px",
          "drawer": "560px"
        },
      maxWidth: {
          "content": "1240px"
        },
      outlineWidth: {
          "focus": "2px"
        },
    },
  },
  plugins: [],
} satisfies Config;
