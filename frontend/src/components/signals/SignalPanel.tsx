'use client';
import { useEffect, useState, useMemo } from 'react';
import { useSignals } from '@/hooks/useSignals';
import { api, type GannPriceRange } from '@/lib/api';
import { calcAllLevels, generateSignal, type GannLevel } from '@/lib/gann';
import GlowCard from '@/components/ui/GlowCard';
import SignalBadge from '@/components/ui/SignalBadge';
import ScoreGauge from '@/components/ui/ScoreGauge';
import AnalystWidget from '@/components/signals/AnalystWidget';

interface SignalPanelProps {
  ticker: string;
}

export default function SignalPanel({ ticker }: SignalPanelProps) {
  const { signal, loading, error } = useSignals(ticker);

  // Gann S/R (6M lookback)
  const [gannData, setGannData] = useState<GannPriceRange | null>(null);

  useEffect(() => {
    setGannData(null);
    api
      .getGannPriceRange(ticker, 180)
      .then((data) => { if (!('error' in data)) setGannData(data); })
      .catch(() => {});
  }, [ticker]);

  const gannInfo = useMemo(() => {
    if (!gannData) return null;
    const levels = calcAllLevels(gannData.current_price, 1.0, gannData.period_high, gannData.period_low);
    const sig = generateSignal(gannData.current_price, levels);
    const supports = levels.filter((l) => l.price < gannData.current_price).sort((a, b) => b.price - a.price).slice(0, 3);
    const resistances = levels.filter((l) => l.price >= gannData.current_price).sort((a, b) => a.price - b.price).slice(0, 3);
    return { supports, resistances, signal: sig, currentPrice: gannData.current_price };
  }, [gannData]);

  if (loading && !signal) {
    return (
      <GlowCard className="h-full">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-3">Signal Analysis</h3>
        <div className="flex items-center justify-center h-32">
          <div className="w-5 h-5 border-2 border-[#4d7cff] border-t-transparent rounded-full animate-spin" />
        </div>
      </GlowCard>
    );
  }

  if (error || !signal) {
    return (
      <GlowCard className="h-full">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-3">Signal Analysis</h3>
        <p className="text-xs text-[var(--text-muted)]">{error || 'No signal data'}</p>
      </GlowCard>
    );
  }

  return (
    <GlowCard
      className="h-full overflow-y-auto"
      glowColor={
        signal.score > 20 ? 'rgba(0,229,160,0.06)' :
        signal.score < -20 ? 'rgba(255,59,92,0.06)' : undefined
      }
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Signal</h3>
        <SignalBadge signal={signal.signal} size="lg" />
      </div>

      <div className="flex justify-center mb-3">
        <ScoreGauge score={signal.score} size={140} />
      </div>

      <div className="flex items-center justify-between mb-4">
        <span className="text-xs text-[var(--text-secondary)]">Confidence</span>
        <div className="flex items-center gap-2">
          <div className="w-20 h-1.5 bg-[var(--border-dim)] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${signal.confidence}%`,
                backgroundColor: signal.confidence > 70 ? '#00e5a0' : signal.confidence > 40 ? '#ffb347' : '#ff3b5c',
                boxShadow: `0 0 6px ${signal.confidence > 70 ? 'rgba(0,229,160,0.4)' : 'rgba(255,179,71,0.4)'}`,
              }}
            />
          </div>
          <span className="text-xs font-mono text-[var(--text-primary)]">{signal.confidence.toFixed(0)}%</span>
        </div>
      </div>

      <div className="space-y-2">
        {signal.components.map((c) => (
          <div key={c.name} className="flex items-center justify-between py-1.5 border-t border-[var(--border-dim)]">
            <div className="flex items-center gap-2">
              <div
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: c.score > 20 ? '#00e5a0' : c.score < -20 ? '#ff3b5c' : '#ffb347',
                  boxShadow: `0 0 4px ${c.score > 20 ? '#00e5a0' : c.score < -20 ? '#ff3b5c' : '#ffb347'}`,
                }}
              />
              <span className="text-xs text-[var(--text-secondary)]">{c.name}</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="text-xs font-mono"
                style={{ color: c.score > 0 ? '#00e5a0' : c.score < 0 ? '#ff3b5c' : '#ffb347' }}
              >
                {c.score > 0 ? '+' : ''}{c.score.toFixed(0)}
              </span>
              <SignalBadge signal={c.signal} size="sm" />
            </div>
          </div>
        ))}
      </div>

      {/* Analyst Consensus */}
      <div className="mt-3">
        <AnalystWidget ticker={ticker} />
      </div>

      {/* Gann S/R Levels (6M) */}
      {gannInfo && (
        <div className="mt-4 pt-3 border-t border-[var(--border-dim)]">
          <div className="flex items-center gap-2 mb-2.5">
            <div className="w-1.5 h-1.5 rounded-full bg-[#d946ef]" style={{ boxShadow: '0 0 6px #d946ef' }} />
            <span className="text-[10px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Gann S/R</span>
            <span className="text-[9px] font-mono text-[var(--text-muted)] ml-auto">6M</span>
          </div>

          {/* Resistance levels */}
          {gannInfo.resistances.map((l, i) => {
            const dist = ((l.price - gannInfo.currentPrice) / gannInfo.currentPrice) * 100;
            return (
              <div key={`r-${i}`} className="flex items-center justify-between py-1 px-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-mono text-[#ff3b5c80] w-7">R{i + 1}</span>
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">{l.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-[#ff3b5c]">${l.price.toFixed(2)}</span>
                  <span className="text-[9px] font-mono text-[#ff3b5c60] w-12 text-right">+{dist.toFixed(1)}%</span>
                </div>
              </div>
            );
          })}

          {/* Current price divider */}
          <div className="flex items-center gap-2 py-1.5 my-0.5">
            <div className="flex-1 h-px bg-[#d946ef30]" />
            <span className="text-[9px] font-mono text-[#d946ef] font-bold">${gannInfo.currentPrice.toFixed(2)}</span>
            <div className="flex-1 h-px bg-[#d946ef30]" />
          </div>

          {/* Support levels */}
          {gannInfo.supports.map((l, i) => {
            const dist = ((l.price - gannInfo.currentPrice) / gannInfo.currentPrice) * 100;
            return (
              <div key={`s-${i}`} className="flex items-center justify-between py-1 px-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9px] font-mono text-[#00e5a080] w-7">S{i + 1}</span>
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">{l.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-[#00e5a0]">${l.price.toFixed(2)}</span>
                  <span className="text-[9px] font-mono text-[#00e5a060] w-12 text-right">{dist.toFixed(1)}%</span>
                </div>
              </div>
            );
          })}

          {/* Signal action */}
          <p className="text-[9px] font-mono text-[var(--text-muted)] mt-2 leading-relaxed italic px-1">
            {gannInfo.signal.action}
          </p>
        </div>
      )}
    </GlowCard>
  );
}
