'use client';

interface GlowCardProps {
  children: React.ReactNode;
  className?: string;
  glowColor?: string;
  noPadding?: boolean;
}

export default function GlowCard({ children, className = '', glowColor, noPadding }: GlowCardProps) {
  return (
    <div
      className={`rounded-lg border border-[var(--border-dim)] bg-[var(--bg-surface)] transition-all duration-200 ${noPadding ? '' : 'p-4'} ${className}`}
      style={{
        boxShadow: glowColor
          ? `0 0 20px ${glowColor}`
          : 'var(--glow-card)',
      }}
    >
      {children}
    </div>
  );
}
