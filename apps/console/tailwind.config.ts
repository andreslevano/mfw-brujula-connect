// GENERADO por scripts/build-tokens.mjs desde design-system/v1/tokens.json. No editar a mano.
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
      "text": "rgb(var(--c-text) / <alpha-value>)",
      "text-muted": "rgb(var(--c-text-muted) / <alpha-value>)",
      "text-inverse": "rgb(var(--c-text-inverse) / <alpha-value>)",
      "border": "rgb(var(--c-border) / <alpha-value>)",
      "border-strong": "rgb(var(--c-border-strong) / <alpha-value>)",
      "accent": "rgb(var(--c-accent) / <alpha-value>)",
      "on-accent": "rgb(var(--c-on-accent) / <alpha-value>)",
      "action-primary": "rgb(var(--c-action-primary) / <alpha-value>)",
      "action-primary-hover": "rgb(var(--c-action-primary-hover) / <alpha-value>)",
      "on-action-primary": "rgb(var(--c-on-action-primary) / <alpha-value>)",
      "nav": "rgb(var(--c-nav) / <alpha-value>)",
      "nav-hover": "rgb(var(--c-nav-hover) / <alpha-value>)",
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
      "chart-bar": "rgb(var(--c-chart-bar) / <alpha-value>)",
      "chart-peak": "rgb(var(--c-chart-peak) / <alpha-value>)",
      "focus": "rgb(var(--c-focus) / <alpha-value>)",
      "scrim": "rgb(var(--c-scrim) / <alpha-value>)"
    },
    fontFamily: {
      "display": "\"Inter Tight Variable\", \"Inter Variable\", system-ui, sans-serif",
      "sans": "\"Inter Variable\", system-ui, sans-serif",
      "mono": "ui-monospace, SFMono-Regular, Menlo, monospace"
    },
    fontSize: {
      "display": [
        "40px",
        {
          "lineHeight": "44px"
        }
      ],
      "h1": [
        "30px",
        {
          "lineHeight": "34px"
        }
      ],
      "h2": [
        "20px",
        {
          "lineHeight": "26px"
        }
      ],
      "h3": [
        "16px",
        {
          "lineHeight": "22px"
        }
      ],
      "body": [
        "15px",
        {
          "lineHeight": "23px"
        }
      ],
      "body-sm": [
        "14px",
        {
          "lineHeight": "21px"
        }
      ],
      "caption": [
        "13px",
        {
          "lineHeight": "18px"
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
      "sm": "6px",
      "md": "9px",
      "lg": "12px",
      "full": "999px"
    },
    boxShadow: {
      "md": "0 4px 14px rgb(5 20 15 / 0.12)",
      "lg": "-8px 0 24px rgb(5 20 15 / 0.18)"
    },
    zIndex: {
      "0": "0",
      "header": "10",
      "nav": "20",
      "overlay": "40",
      "toast": "50"
    },
    extend: {},
  },
  plugins: [],
} satisfies Config;
