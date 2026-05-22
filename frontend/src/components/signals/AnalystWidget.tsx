'use client';
import { useEffect, useState } from 'react';
import { api, type BenzingaConsensus } from '@/lib/api';

interface AnalystWidgetProps {
  ticker: string;
}

export default function AnalystWidget({ ticker }: AnalystWidgetProps) {
  const [data, setData] = useState<BenzingaConsensus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    setData(null);
    api.getConsensus(ticker)
      .then((d) => { if (!d.error) setData(d); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [ticker]);

  if (loading) {
    return (
      <div className="pt-3 border-t border-[var(--border-dim)]">
        <div className="flex items-center gap-2 mb-2">
          <div className="w-1.5 h-1.5 rounded-full bg-[#4d7cff]" style={{ boxShadow: '0 0 6px #4d7cff' }} />
          <span className="text-[10px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Analyst Consensus</span>
        </div>
        <div className="flex items-center justify-center h-8">
          <div className="w-4 h-4 border-2 border-[#4d7cff] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const totalRatings = (data.buy_ratings || 0) + (data.hold_ratings || 0) + (data.sell_ratings || 0) + (data.strong_buy_ratings || 0);
  if (totalRatings === 0) return null;

  const buyPct = ((data.buy_ratings + data.strong_buy_ratings) / totalRatings) * 100;
  const holdPct = (data.hold_ratings / totalRatings) * 100;
  const sellPct = (data.sell_ratings / totalRatings) * 100;

  // Consensus badge color
  const consensusColor = buyPct > 60 ? '#00e5a0' : buyPct > 40 ? '#ffb347' : '#ff3b5c';
  const consensusLabel = data.consensus_rating || (buyPct > 60 ? 'BUY' : buyPct > 40 ? 'HOLD' : 'SELL');

  return (
    <div className="pt-3 border-t border-[var(--border-dim)]">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="w-1.5 h-1.5 rounded-full bg-[#4d7cff]" style={{ boxShadow: '0 0 6px #4d7cff' }} />
          <span className="text-[10px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Analyst Consensus</span>
        </div>
        <span
          className="text-[9px] font-bold font-mono px-1.5 py-0.5 rounded"
          style={{ backgroundColor: `${consensusColor}15`, color: consensusColor }}
        >
          {consensusLabel.toUpperCase()}
        </span>
      </div>

      {/* Rating distribution bar */}
      <div className="flex h-1.5 rounded-full overflow-hidden mb-2">
        {buyPct > 0 && (
          <div
            className="h-full"
            style={{ width: `${buyPct}%`, backgroundColor: '#00e5a0' }}
          />
        )}
        {holdPct > 0 && (
          <div
            className="h-full"
            style={{ width: `${holdPct}%`, backgroundColor: '#ffb347' }}
          />
        )}
        {sellPct > 0 && (
          <div
            className="h-full"
            style={{ width: `${sellPct}%`, backgroundColor: '#ff3b5c' }}
          />
        )}
      </div>

      {/* Rating counts */}
      <div className="flex justify-between mb-2">
        <div className="text-center">
          <span className="text-[9px] text-[#00e5a0] font-mono">{data.strong_buy_ratings + data.buy_ratings}</span>
          <span className="text-[8px] text-[var(--text-muted)] ml-0.5">Buy</span>
        </div>
        <div className="text-center">
          <span className="text-[9px] text-[#ffb347] font-mono">{data.hold_ratings}</span>
          <span className="text-[8px] text-[var(--text-muted)] ml-0.5">Hold</span>
        </div>
        <div className="text-center">
          <span className="text-[9px] text-[#ff3b5c] font-mono">{data.sell_ratings}</span>
          <span className="text-[8px] text-[var(--text-muted)] ml-0.5">Sell</span>
        </div>
      </div>

      {/* Price target */}
      {data.consensus_price_target && (
        <div className="flex items-center justify-between py-1">
          <span className="text-[9px] text-[var(--text-muted)]">Price Target</span>
          <span className="text-[10px] font-mono text-[var(--text-primary)]">
            ${data.consensus_price_target.toFixed(2)}
          </span>
        </div>
      )}
      {data.high_price_target && data.low_price_target && (
        <div className="flex items-center justify-between py-1">
          <span className="text-[9px] text-[var(--text-muted)]">Range</span>
          <span className="text-[9px] font-mono text-[var(--text-secondary)]">
            ${data.low_price_target.toFixed(0)} — ${data.high_price_target.toFixed(0)}
          </span>
        </div>
      )}
    </div>
  );
}
