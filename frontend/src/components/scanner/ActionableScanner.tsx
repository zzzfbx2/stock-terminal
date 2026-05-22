'use client';
import { useState } from 'react';
import { api, type TradePlan, type ActionableScanResponse } from '@/lib/api';
import { useStore } from '@/lib/store';
import GlowCard from '@/components/ui/GlowCard';

const ACTION_COLORS: Record<string, { bg: string; text: string; glow: string }> = {
  STRONG_BUY: { bg: '#00e5a015', text: '#00e5a0', glow: 'rgba(0,229,160,0.15)' },
  BUY: { bg: '#00e5a010', text: '#00e5a0', glow: 'rgba(0,229,160,0.08)' },
  SELL: { bg: '#ff3b5c10', text: '#ff3b5c', glow: 'rgba(255,59,92,0.08)' },
  STRONG_SELL: { bg: '#ff3b5c15', text: '#ff3b5c', glow: 'rgba(255,59,92,0.15)' },
};

const SIGNAL_COLORS: Record<string, string> = {
  rainbow: '#d946ef',
  momentum: '#4d7cff',
  garch: '#ffb347',
  gann: '#00e5ff',
};

type FilterType = 'all' | 'strong_buy' | 'buy' | 'sell' | 'strong_sell';
type SortType = 'confluence' | 'rr' | 'stop_pct' | 'ticker';

function SignalBar({ label, score, color }: { label: string; score: number; color: string }) {
  const pct = Math.min(100, Math.abs(score));
  const isPositive = score > 0;
  return (
    <div className="flex items-center gap-2 text-[10px] font-mono">
      <span className="w-[70px] text-[var(--text-secondary)] uppercase">{label}</span>
      <span className={`w-8 text-right ${isPositive ? 'text-[#00e5a0]' : score < 0 ? 'text-[#ff3b5c]' : 'text-[var(--text-muted)]'}`}>
        {score > 0 ? '+' : ''}{score.toFixed(0)}
      </span>
      <div className="flex-1 h-1.5 bg-[var(--border-dim)] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color, opacity: 0.7 }}
        />
      </div>
      <span className="text-[10px]">{isPositive ? '✅' : score < 0 ? '❌' : '➖'}</span>
    </div>
  );
}

function TradeCard({ plan, onSelect }: { plan: TradePlan; onSelect: () => void }) {
  const colors = ACTION_COLORS[plan.action] || ACTION_COLORS.BUY;
  const isBuy = plan.action.includes('BUY');

  return (
    <div
      className="bg-[var(--bg-surface)] rounded-xl border transition-all duration-300 hover:translate-y-[-1px] cursor-pointer"
      style={{
        borderColor: `${colors.text}30`,
        boxShadow: `0 0 20px ${colors.glow}`,
      }}
      onClick={onSelect}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-3">
          <span className="text-lg font-bold text-[var(--text-primary)] font-mono">{plan.ticker}</span>
          <span
            className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
            style={{
              backgroundColor: colors.bg,
              color: colors.text,
              textShadow: `0 0 8px ${colors.glow}`,
            }}
          >
            {plan.action.replace('_', ' ')}
          </span>
          <span className="text-sm text-[var(--text-primary)] font-mono">${plan.price.toFixed(2)}</span>
          <span
            className="text-xs font-mono"
            style={{ color: plan.change_pct >= 0 ? '#00e5a0' : '#ff3b5c' }}
          >
            {plan.change_pct >= 0 ? '+' : ''}{plan.change_pct.toFixed(2)}%
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-[var(--text-muted)] uppercase">Confluence</span>
          <div className="flex gap-0.5">
            {Array.from({ length: 10 }, (_, i) => (
              <div
                key={i}
                className="w-2 h-3 rounded-sm transition-all"
                style={{
                  backgroundColor: i < plan.confluence_score
                    ? (isBuy ? '#00e5a0' : '#ff3b5c')
                    : '#1e1e2e',
                  opacity: i < plan.confluence_score ? 0.8 : 0.3,
                }}
              />
            ))}
          </div>
          <span className="text-sm font-bold font-mono" style={{ color: colors.text }}>
            {plan.confluence_score}/10
          </span>
        </div>
      </div>

      {/* Card Body */}
      <div className="grid grid-cols-2 gap-4 p-4">
        {/* Left: Trade Plan */}
        <div className="space-y-2">
          <h4 className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-semibold mb-2">Trade Plan</h4>
          <div className="space-y-1.5 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Entry</span>
              <span className="text-[var(--text-primary)]">${plan.entry.toFixed(2)} <span className="text-[10px] text-[var(--text-muted)]">(Market)</span></span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#ff3b5c]">Stop</span>
              <span className="text-[#ff3b5c]">
                ${plan.stop_loss.toFixed(2)} <span className="text-[10px]">(-{plan.stop_pct}%)</span>
              </span>
            </div>
            {plan.targets.map((t) => (
              <div key={t.label} className="flex justify-between">
                <span className="text-[#00e5a0]">{t.label}</span>
                <span className="text-[#00e5a0]">
                  ${t.price.toFixed(2)} <span className="text-[10px]">(+{t.pct.toFixed(1)}%)</span>
                  <span className="text-[var(--text-secondary)] ml-1">R:{t.rr}</span>
                </span>
              </div>
            ))}
            <div className="border-t border-[var(--border-dim)] pt-1.5 mt-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Shares</span>
                <span className="text-[var(--text-primary)]">{plan.shares}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Risk/sh</span>
                <span className="text-[var(--text-primary)]">${plan.risk_per_share.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Signals */}
        <div className="space-y-2">
          <h4 className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-semibold mb-2">Signal Breakdown</h4>
          <div className="space-y-2">
            <SignalBar label="Rainbow" score={plan.signals.rainbow} color={SIGNAL_COLORS.rainbow} />
            <SignalBar label="Momentum" score={plan.signals.momentum} color={SIGNAL_COLORS.momentum} />
            <SignalBar label="GARCH" score={plan.signals.garch} color={SIGNAL_COLORS.garch} />
            <SignalBar label="Gann" score={plan.signals.gann} color={SIGNAL_COLORS.gann} />
          </div>
          <div className="border-t border-[var(--border-dim)] pt-2 mt-2">
            <div className="flex justify-between text-[10px] font-mono">
              <span className="text-[var(--text-muted)]">Stop Basis</span>
              <span className="text-[var(--text-secondary)]">{plan.stop_basis}</span>
            </div>
            <div className="flex justify-between text-[10px] font-mono mt-1">
              <span className="text-[var(--text-muted)]">ATR(14)</span>
              <span className="text-[var(--text-secondary)]">${plan.atr.toFixed(2)}</span>
            </div>
            {plan.volume > 0 && (
              <div className="flex justify-between text-[10px] font-mono mt-1">
                <span className="text-[var(--text-muted)]">Volume</span>
                <span className="text-[var(--text-secondary)]">{(plan.volume / 1e6).toFixed(1)}M</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ActionableScanner() {
  const { setActiveTicker, setActivePanel } = useStore();
  const [results, setResults] = useState<ActionableScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [riskPerTrade, setRiskPerTrade] = useState(500);
  const [universe, setUniverse] = useState<'all' | 'dow30' | 'nasdaq100'>('all');
  const [filter, setFilter] = useState<FilterType>('all');
  const [sortBy, setSortBy] = useState<SortType>('confluence');

  const runScan = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.runActionableScan({
        risk_per_trade: riskPerTrade,
        universe,
      });
      setResults(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTicker = (ticker: string) => {
    setActiveTicker(ticker);
    setActivePanel('dashboard');
  };

  // Filter and sort results
  const filteredResults = (results?.results || []).filter((p) => {
    if (filter === 'all') return true;
    if (filter === 'strong_buy') return p.action === 'STRONG_BUY';
    if (filter === 'buy') return p.action === 'BUY';
    if (filter === 'sell') return p.action === 'SELL';
    if (filter === 'strong_sell') return p.action === 'STRONG_SELL';
    return true;
  });

  const sortedResults = [...filteredResults].sort((a, b) => {
    switch (sortBy) {
      case 'confluence':
        return b.confluence_score - a.confluence_score;
      case 'rr':
        return (b.targets[0]?.rr || 0) - (a.targets[0]?.rr || 0);
      case 'stop_pct':
        return a.stop_pct - b.stop_pct;
      case 'ticker':
        return a.ticker.localeCompare(b.ticker);
      default:
        return 0;
    }
  });

  const buyResults = sortedResults.filter((p) => p.action.includes('BUY'));
  const sellResults = sortedResults.filter((p) => p.action.includes('SELL'));

  return (
    <div className="h-[calc(100vh-44px)] flex flex-col bg-[var(--bg-primary)] overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-4 py-3 border-b border-[var(--border-dim)] bg-[var(--bg-primary)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <div
                className="w-2 h-2 rounded-full bg-[#00e5ff]"
                style={{ boxShadow: '0 0 8px #00e5ff' }}
              />
              <h1 className="text-sm font-bold text-[var(--text-primary)] tracking-wider uppercase">
                Alpha Scanner
              </h1>
            </div>

            {/* Universe selector */}
            <div className="flex gap-1 bg-[var(--bg-surface)] rounded-lg p-0.5 border border-[var(--border-dim)]">
              {(['dow30', 'nasdaq100', 'all'] as const).map((u) => (
                <button
                  key={u}
                  onClick={() => setUniverse(u)}
                  className={`px-3 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all ${
                    universe === u
                      ? 'bg-[#4d7cff20] text-[#4d7cff] shadow-[0_0_6px_rgba(77,124,255,0.2)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  {u === 'all' ? 'ALL (130)' : u === 'dow30' ? 'DOW 30' : 'NDX 100'}
                </button>
              ))}
            </div>

            {/* Risk input */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-[var(--text-muted)] uppercase">Risk/Trade</span>
              <div className="relative">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-muted)]">$</span>
                <input
                  type="number"
                  value={riskPerTrade}
                  onChange={(e) => setRiskPerTrade(Math.max(10, parseInt(e.target.value) || 500))}
                  className="w-20 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded px-2 pl-5 py-1 text-xs font-mono text-[var(--text-primary)] focus:border-[#4d7cff] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Scan button */}
          <button
            onClick={runScan}
            disabled={loading}
            className="px-6 py-1.5 bg-[#4d7cff] text-white text-xs font-bold rounded transition-all hover:bg-[#5d8cff] disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ boxShadow: '0 0 15px rgba(77,124,255,0.3)' }}
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                SCANNING...
              </span>
            ) : (
              'SCAN UNIVERSE'
            )}
          </button>
        </div>
      </div>

      {/* Summary bar + filters */}
      {results && (
        <div className="flex-shrink-0 px-4 py-2 border-b border-[var(--border-dim)] bg-[var(--bg-primary)]">
          <div className="flex items-center justify-between">
            {/* Summary stats */}
            <div className="flex items-center gap-4 text-[10px] font-mono">
              <span className="text-[var(--text-secondary)]">
                <span className="text-[var(--text-primary)] font-bold">{results.tickers_scanned}</span> scanned
              </span>
              <span className="text-[#00e5a0]">
                <span className="font-bold">{results.buy_count}</span> BUY
              </span>
              <span className="text-[#ff3b5c]">
                <span className="font-bold">{results.sell_count}</span> SELL
              </span>
              <span className="text-[var(--text-muted)]">
                {results.scan_time_seconds}s
              </span>
              {results.tickers_failed > 0 && (
                <span className="text-[#ffb347]">
                  {results.tickers_failed} failed
                </span>
              )}
            </div>

            {/* Filter tabs */}
            <div className="flex items-center gap-3">
              <div className="flex gap-1">
                {([
                  { key: 'all' as FilterType, label: 'ALL' },
                  { key: 'strong_buy' as FilterType, label: 'STRONG BUY' },
                  { key: 'buy' as FilterType, label: 'BUY' },
                  { key: 'sell' as FilterType, label: 'SELL' },
                  { key: 'strong_sell' as FilterType, label: 'STRONG SELL' },
                ]).map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setFilter(f.key)}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded transition-all ${
                      filter === f.key
                        ? 'bg-[#4d7cff20] text-[#4d7cff]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Sort */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortType)}
                className="bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)] focus:outline-none"
              >
                <option value="confluence">Sort: Confluence</option>
                <option value="rr">Sort: R:R Ratio</option>
                <option value="stop_pct">Sort: Tightest Stop</option>
                <option value="ticker">Sort: Ticker</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {/* Empty state */}
        {!results && !loading && !error && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div
              className="w-16 h-16 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-dim)] flex items-center justify-center mb-4"
              style={{ boxShadow: '0 0 30px rgba(77,124,255,0.08)' }}
            >
              <span className="text-2xl">🎯</span>
            </div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-2">Alpha Scanner</h2>
            <p className="text-sm text-[var(--text-muted)] max-w-md mb-1">
              Scans NASDAQ-100 and DOW-30 stocks using 4-factor confluence signals
            </p>
            <p className="text-sm text-[var(--text-muted)] max-w-md mb-6">
              (Rainbow + Momentum + GARCH + Gann) with actionable trade plans.
            </p>
            <div className="grid grid-cols-3 gap-4 text-[10px] font-mono text-[var(--text-muted)] mb-6">
              <div className="bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg p-3 text-center">
                <div className="text-lg mb-1">📊</div>
                <div>Entry + Stop + Targets</div>
              </div>
              <div className="bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg p-3 text-center">
                <div className="text-lg mb-1">🛡️</div>
                <div>ATR + Gann + Swing Stops</div>
              </div>
              <div className="bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg p-3 text-center">
                <div className="text-lg mb-1">📐</div>
                <div>Position Sizing + R:R</div>
              </div>
            </div>
            <button
              onClick={runScan}
              className="px-8 py-2 bg-[#4d7cff] text-white text-sm font-bold rounded-lg transition-all hover:bg-[#5d8cff]"
              style={{ boxShadow: '0 0 20px rgba(77,124,255,0.3)' }}
            >
              SCAN UNIVERSE
            </button>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex flex-col items-center justify-center h-full">
            <div className="w-12 h-12 border-3 border-[#4d7cff] border-t-transparent rounded-full animate-spin mb-4" />
            <p className="text-sm text-[var(--text-secondary)] font-mono">
              Scanning {universe === 'dow30' ? '30' : universe === 'nasdaq100' ? '100' : '130'} stocks...
            </p>
            <p className="text-[10px] text-[var(--text-muted)] mt-1">Computing signals, stops, and targets</p>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="flex items-center justify-center h-full">
            <GlowCard glowColor="rgba(255,59,92,0.1)">
              <div className="text-center p-6">
                <p className="text-sm text-[#ff3b5c] mb-2">Scan Error</p>
                <p className="text-xs text-[var(--text-secondary)] font-mono">{error}</p>
                <button
                  onClick={runScan}
                  className="mt-4 px-4 py-1.5 bg-[#4d7cff] text-white text-xs rounded hover:bg-[#5d8cff]"
                >
                  Retry
                </button>
              </div>
            </GlowCard>
          </div>
        )}

        {/* Results */}
        {results && !loading && (
          <div className="space-y-6">
            {/* BUY section */}
            {buyResults.length > 0 && (filter === 'all' || filter === 'buy' || filter === 'strong_buy') && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#00e5a0]" style={{ boxShadow: '0 0 6px #00e5a0' }} />
                  <h3 className="text-xs font-bold text-[#00e5a0] uppercase tracking-wider">
                    Buy Signals ({buyResults.length})
                  </h3>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {buyResults.map((plan) => (
                    <TradeCard key={plan.ticker} plan={plan} onSelect={() => handleSelectTicker(plan.ticker)} />
                  ))}
                </div>
              </div>
            )}

            {/* SELL section */}
            {sellResults.length > 0 && (filter === 'all' || filter === 'sell' || filter === 'strong_sell') && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#ff3b5c]" style={{ boxShadow: '0 0 6px #ff3b5c' }} />
                  <h3 className="text-xs font-bold text-[#ff3b5c] uppercase tracking-wider">
                    Sell Signals ({sellResults.length})
                  </h3>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {sellResults.map((plan) => (
                    <TradeCard key={plan.ticker} plan={plan} onSelect={() => handleSelectTicker(plan.ticker)} />
                  ))}
                </div>
              </div>
            )}

            {/* No results for filter */}
            {sortedResults.length === 0 && (
              <div className="text-center py-12">
                <p className="text-sm text-[var(--text-muted)]">No signals match this filter</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
