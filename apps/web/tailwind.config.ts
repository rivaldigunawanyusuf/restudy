export default {
  content: [
    './app.vue',
    './layouts/**/*.vue',
    './pages/**/*.vue',
    './components/**/*.vue',
    './composables/**/*.ts',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: [
          '"Fredoka Variable"',
          '"Fredoka"',
          '"Plus Jakarta Sans Variable"',
          'system-ui',
          'sans-serif',
        ],
        sans: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        recessed: 'var(--bg-recessed)',
        ink: 'var(--text-primary)',
        muted: 'var(--text-secondary)',
        line: 'var(--border-card)',
        control: 'var(--border-control)',
        brand: {
          DEFAULT: 'var(--brand-primary)',
          ink: 'var(--brand-primary-ink)',
          soft: 'var(--brand-soft)',
          tint: 'var(--brand-tint)',
          lip: 'var(--brand-lip)',
        },
        accent: {
          DEFAULT: 'var(--accent-primary)',
          ink: 'var(--accent-primary-ink)',
          lip: 'var(--accent-lip)',
        },
      },
    },
  },
};
