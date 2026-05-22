'use client';

const SIGNAL_STYLES: Record<string, { bg: string; text: string; glow: string }> = {
  'STRONG BUY': { bg: 'rgba(0,229,160,0.15)', text: '#00e5a0', glow: '0 0 12px rgba(0,229,160,0.4)' },
  'BUY': { bg: 'rgba(0,229,160,0.10)', text: '#00e5a0', glow: '0 0 8px rgba(0,229,160,0.2)' },
  'NEUTRAL': { bg: 'rgba(255,179,71,0.10)', text: '#ffb347', glow: '0 0 8px rgba(255,179,71,0.2)' },
  'SELL': { bg: 'rgba(255,59,92,0.10)', text: '#ff3b5c', glow: '0 0 8px rgba(255,59,92,0.2)' },
  'STRONG SELL': { bg: 'rgba(255,59,92,0.15)', text: '#ff3b5c', glow: '0 0 12px rgba(255,59,92,0.4)' },
};

export default function SignalBadge({ signal, size = 'md' }: { signal: string; size?: 'sm' | 'md' | 'lg' }) {
  const style = SIGNAL_STYLES[signal] || SIGNAL_STYLES['NEUTRAL'];
  const sizeClasses = {
    sm: 'text-xs px-2 py-0.5',
    md: 'text-sm px-3 py-1',
    lg: 'text-base px-4 py-1.5 font-semibold',
  };

  return (
    <span
      className={`inline-block rounded-md font-mono ${sizeClasses[size]} transition-all duration-300`}
      style={{
        backgroundColor: style.bg,
        color: style.text,
        boxShadow: style.glow,
        textShadow: `0 0 8px ${style.text}`,
      }}
    >
      {signal}
    </span>
  );
}
