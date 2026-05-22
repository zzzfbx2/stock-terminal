'use client';
import { useEffect, useState } from 'react';
import { api, type MacroRegime } from '@/lib/api';

const REGIME_COLORS: Record<string, { bg: string; text: string; glow: string }> = {
  'RISK-ON':  { bg: '#00e5a015', text: '#00e5a0', glow: 'rgba(0,229,160,0.3)' },
  'RISK-OFF': { bg: '#ff3b5c15', text: '#ff3b5c', glow: 'rgba(255,59,92,0.3)' },
  'CAUTIOUS': { bg: '#ffb34715', text: '#ffb347', glow: 'rgba(255,179,71,0.3)' },
  'NEUTRAL':  { bg: '#8888a015', text: '#8888a0', glow: 'rgba(136,136,160,0.3)' },
};

export default function MacroBadge() {
  const [regime, setRegime] = useState<MacroRegime | null>(null);

  useEffect(() => {
    api.getMacroRegime()
      .then(setRegime)
      .catch(() => {});

    // Refresh every 30 minutes (macro data is slow-moving)
    const interval = setInterval(() => {
      api.getMacroRegime().then(setRegime).catch(() => {});
    }, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  if (!regime) return null;

  const colors = REGIME_COLORS[regime.regime] || REGIME_COLORS.NEUTRAL;

  return (
    <div className="relative group">
      <div
        className="px-2 py-0.5 rounded text-[10px] font-bold font-mono tracking-wider cursor-default"
        style={{
          backgroundColor: colors.bg,
          color: colors.text,
          boxShadow: `0 0 6px ${colors.glow}`,
        }}
      >
        {regime.regime}
      </div>

      {/* Tooltip */}
      <div className="absolute top-full right-0 mt-1 w-48 p-2 rounded bg-[#12121a] border border-[#1e1e2e] shadow-xl opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50">
        <div className="space-y-1">
          {regime.yield_spread !== null && (
            <div className="flex justify-between text-[10px]">
              <span className="text-[#8888a0]">10Y-2Y Spread</span>
              <span className="font-mono text-[#e2e2e8]">{regime.yield_spread.toFixed(2)}%</span>
            </div>
          )}
          {regime.cpi_latest !== null && (
            <div className="flex justify-between text-[10px]">
              <span className="text-[#8888a0]">CPI YoY</span>
              <span className="font-mono text-[#e2e2e8]">{regime.cpi_latest.toFixed(1)}%</span>
            </div>
          )}
          {regime.cpi_trend !== null && (
            <div className="flex justify-between text-[10px]">
              <span className="text-[#8888a0]">CPI Trend (3mo)</span>
              <span
                className="font-mono"
                style={{ color: regime.cpi_trend > 0 ? '#ff3b5c' : '#00e5a0' }}
              >
                {regime.cpi_trend > 0 ? '+' : ''}{regime.cpi_trend.toFixed(2)}%
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
