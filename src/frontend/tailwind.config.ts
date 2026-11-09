import type { Config } from 'tailwindcss';

export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--clay-bg)',
        foreground: 'var(--ink)',
        clay: {
          bg: 'var(--clay-bg)',
          surface: 'var(--clay-surface)',
          card: 'var(--clay-card)',
        },
        ink: {
          DEFAULT: 'var(--ink)',
          hover: 'var(--ink-hover)',
          secondary: 'var(--ink-secondary)',
        },
        muted: {
          DEFAULT: 'var(--muted)',
          2: 'var(--muted2)',
          foreground: 'var(--muted)',
        },
        primary: {
          DEFAULT: 'var(--primary)',
          hover: 'var(--primary-hover)',
          deep: 'var(--primary-deep)',
          light: 'var(--primary-light)',
          tint: 'var(--primary-tint)',
          wash: 'var(--primary-wash)',
          border: 'var(--primary-border)',
          foreground: '#ffffff',
        },
        green: {
          DEFAULT: 'var(--green)',
          light: 'var(--green-light)',
          border: 'var(--green-border)',
        },
        red: {
          DEFAULT: 'var(--red)',
          light: 'var(--red-light)',
          border: 'var(--red-border)',
        },
        amber: {
          DEFAULT: 'var(--amber)',
          ink: 'var(--amber-ink)',
          light: 'var(--amber-light)',
          border: 'var(--amber-border)',
        },
        purple: {
          DEFAULT: 'var(--purple)',
          light: 'var(--purple-light)',
          border: 'var(--purple-border)',
        },
        card: {
          DEFAULT: 'var(--clay-card)',
          foreground: 'var(--ink)',
        },
        popover: {
          DEFAULT: 'var(--clay-card)',
          foreground: 'var(--ink)',
        },
        secondary: {
          DEFAULT: 'var(--surface2)',
          foreground: 'var(--ink)',
        },
        destructive: {
          DEFAULT: 'var(--red)',
          foreground: '#ffffff',
        },
        accent: {
          DEFAULT: 'var(--primary-light)',
          foreground: 'var(--primary)',
        },
        surface2: 'var(--surface2)',
        kanban: 'var(--kanban-col)',
        border: 'var(--border)',
        'border-light': 'var(--border-light)',
        ring: 'var(--primary)',
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
      },
      boxShadow: {
        subtle: 'var(--shadow-subtle)',
        card: 'var(--shadow-card)',
        'card-sm': 'var(--shadow-card-sm)',
        pill: 'var(--shadow-pill)',
        inset: 'var(--shadow-inset)',
        popover: 'var(--shadow-popover)',
        modal: 'var(--shadow-modal)',
        'btn-primary': 'var(--shadow-btn-primary)',
        'btn-ghost': 'var(--shadow-btn-ghost)',
        glow: 'var(--shadow-glow)',
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['IBM Plex Mono', 'Courier New', 'monospace'],
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [],
} satisfies Config;
