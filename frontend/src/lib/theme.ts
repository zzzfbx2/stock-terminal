export const colors = {
  bg: {
    primary: 'var(--bg-primary)',
    surface: 'var(--bg-surface)',
    elevated: 'var(--bg-elevated)',
    hover: 'var(--bg-hover)',
  },
  border: {
    dim: 'var(--border-dim)',
    subtle: 'var(--border-subtle)',
    active: '#4d7cff40',
  },
  text: {
    primary: 'var(--text-primary)',
    secondary: 'var(--text-secondary)',
    muted: 'var(--text-muted)',
  },
  buy: 'var(--color-buy)',
  sell: 'var(--color-sell)',
  neutral: 'var(--color-neutral)',
  accent: 'var(--color-accent)',
  highlight: 'var(--color-highlight)',
  rainbow: [
    '#00e5ff', '#00c8ff', '#4d7cff', '#7c5cff',
    '#a855f7', '#d946ef', '#f43f5e', '#ff3b5c',
    '#ff6b35', '#ffb347',
  ],
} as const;

export const glow = {
  buy: '0 0 12px rgba(0, 229, 160, 0.4)',
  sell: '0 0 12px rgba(255, 59, 92, 0.4)',
  accent: '0 0 20px rgba(77, 124, 255, 0.08)',
  card: 'var(--glow-card)',
  highlight: '0 0 16px rgba(168, 85, 247, 0.3)',
} as const;
