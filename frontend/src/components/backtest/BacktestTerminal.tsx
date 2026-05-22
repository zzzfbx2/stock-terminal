'use client';

import { useEffect, useRef, useState, useMemo } from 'react';
import { createChart, LineSeries, type IChartApi, ColorType, LineStyle } from 'lightweight-charts';
import { useStore } from '@/lib/store';
import {
  api,
  type BacktestResponse,
  type StrategyResult,
  type BacktestTrade,
} from '@/lib/api';

// ─── Constants ──────────────────────────────────────────────────

const STRATEGY_COLORS: Record<string, string> = {
  Rainbow: '#d946ef',
  Momentum: '#4d7cff',
  Volatility: '#ffb347',
  Gann: '#00e5ff',
  Composite: '#00e5a0',
};

const METRIC_LABELS: { key: string; label: string; fmt: (v: number) => string; good: (v: number) => boolean }[] = [
  { key: 'total_return_pct', label: 'Total Return', fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, good: (v) => v > 0 },
  { key: 'annualized_return_pct', label: 'Ann. Return', fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`, good: (v) => v > 0 },
  { key: 'sharpe_ratio', label: 'Sharpe', fmt: (v) => v.toFixed(2), good: (v) => v > 1 },
  { key: 'max_drawdown_pct', label: 'Max DD', fmt: (v) => `${v.toFixed(1)}%`, good: (v) => v > -15 },
  { key: 'win_rate_pct', label: 'Win Rate', fmt: (v) => `${v.toFixed(0)}%`, good: (v) => v > 50 },
  { key: 'total_trades', label: 'Trades', fmt: (v) => `${v}`, good: () => true },
  { key: 'profit_factor', label: 'Profit Factor', fmt: (v) => v >= 99 ? '∞' : v.toFixed(2), good: (v) => v > 1.5 },
  { key: 'avg_holding_days', label: 'Avg Hold', fmt: (v) => `${v.toFixed(0)}d`, good: () => true },
];

// ─── Equity Curve Chart ─────────────────────────────────────────

function EquityChart({ results }: { results: BacktestResponse }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || !results) return;

    // Clear previous chart
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8888a0',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 10,
      },
      grid: {
        vertLines: { color: '#1e1e2e40' },
        horzLines: { color: '#1e1e2e40' },
      },
      crosshair: {
        vertLine: { color: '#4d7cff40', style: LineStyle.Dashed },
        horzLine: { color: '#4d7cff40', style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: '#1e1e2e',
        scaleMargins: { top: 0.05, bottom: 0.05 },
      },
      timeScale: { borderColor: '#1e1e2e', timeVisible: false },
      handleScroll: { vertTouchDrag: false },
    });
    chartRef.current = chart;

    // Remove TradingView watermark
    const container = containerRef.current;
    const observer = new MutationObserver(() => {
      container.querySelectorAll('a[href*="tradingview"]').forEach((a) => {
        (a as HTMLElement).style.display = 'none';
      });
      container.querySelectorAll('table').forEach((t) => {
        if (t.querySelectorAll('a').length > 0 && t.querySelector('svg')) {
          (t as HTMLElement).style.display = 'none';
        }
      });
    });
    observer.observe(container, { childList: true, subtree: true });

    // Add one line per strategy
    for (const strat of results.strategies) {
      const color = STRATEGY_COLORS[strat.strategy_name] || '#8888a0';
      const series = chart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerRadius: 3,
        crosshairMarkerBorderColor: color,
        crosshairMarkerBackgroundColor: color,
        title: strat.strategy_name,
      });
      const data = strat.equity_curve.map((p) => ({
        time: p.date as string,
        value: p.equity,
      }));
      series.setData(data);
    }

    // Buy & hold benchmark (dashed gray)
    if (results.strategies.length > 0) {
      const baseEquity = results.strategies[0].equity_curve;
      if (baseEquity.length > 1) {
        const initial = baseEquity[0].equity;
        const firstClose = initial; // starting capital
        const bhReturn = results.buy_and_hold_return_pct / 100;
        const n = baseEquity.length;
        const bhSeries = chart.addSeries(LineSeries, {
          color: 'var(--text-muted)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          lastValueVisible: false,
          priceLineVisible: false,
          title: 'Buy & Hold',
        });
        const bhData = baseEquity.map((p, i) => ({
          time: p.date as string,
          value: Math.round((initial * (1 + (bhReturn * i) / (n - 1))) * 100) / 100,
        }));
        bhSeries.setData(bhData);
      }
    }

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [results]);

  return <div ref={containerRef} className="w-full h-full min-h-[200px]" />;
}

// ─── Strategy Card ──────────────────────────────────────────────

function StrategyCard({ strat, isBest }: { strat: StrategyResult; isBest: boolean }) {
  const color = STRATEGY_COLORS[strat.strategy_name] || '#8888a0';
  const m = strat.metrics;

  return (
    <div
      className={`bg-[var(--bg-primary)] rounded-lg border p-3 transition-all ${
        isBest ? 'border-[#00e5a040]' : 'border-[var(--border-dim)]'
      }`}
      style={isBest ? { boxShadow: '0 0 16px rgba(0, 229, 160, 0.12)' } : {}}
    >
      <div className="flex items-center gap-2 mb-2.5">
        <div
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
        />
        <span className="text-xs font-mono font-bold" style={{ color }}>
          {strat.strategy_name}
        </span>
        {isBest && (
          <span className="text-[8px] font-mono text-[#00e5a0] bg-[#00e5a015] px-1.5 py-0.5 rounded tracking-wider ml-auto border border-[#00e5a030]">
            BEST
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {METRIC_LABELS.map(({ key, label, fmt, good }) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const val = (m as any)[key] ?? 0;
          return (
            <div key={key} className="flex items-center justify-between">
              <span className="text-[9px] font-mono text-[var(--text-muted)]">{label}</span>
              <span
                className="text-[10px] font-mono font-bold"
                style={{ color: good(val) ? '#00e5a0' : key === 'total_trades' || key === 'avg_holding_days' ? '#8888a0' : '#ff3b5c' }}
              >
                {fmt(val)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────

export default function BacktestTerminal() {
  const { activeTicker } = useStore();

  const [results, setResults] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return d.toISOString().split('T')[0];
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [entryThreshold, setEntryThreshold] = useState(30);
  const [exitThreshold, setExitThreshold] = useState(-10);
  const [tradeFilter, setTradeFilter] = useState('all');

  const runBacktest = async () => {
    setLoading(true);
    setError(null);
    setResults(null);
    try {
      const data = await api.runBacktest({
        ticker: activeTicker,
        from_date: fromDate,
        to_date: toDate,
        entry_threshold: entryThreshold,
        exit_threshold: exitThreshold,
        initial_capital: 100000,
      });
      setResults(data);
      setTradeFilter('all');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Backtest failed');
    } finally {
      setLoading(false);
    }
  };

  // Sorted strategies (best first)
  const sortedStrategies = useMemo(() => {
    if (!results) return [];
    return [...results.strategies].sort(
      (a, b) => b.metrics.total_return_pct - a.metrics.total_return_pct,
    );
  }, [results]);

  // Filtered trades
  const filteredTrades = useMemo(() => {
    if (!results) return [];
    const all: (BacktestTrade & { strategy: string })[] = [];
    for (const s of results.strategies) {
      for (const t of s.trades) {
        all.push({ ...t, strategy: s.strategy_name });
      }
    }
    all.sort((a, b) => a.entry_date.localeCompare(b.entry_date));
    if (tradeFilter === 'all') return all;
    return all.filter((t) => t.strategy === tradeFilter);
  }, [results, tradeFilter]);

  const totalTrades = useMemo(
    () => results?.strategies.reduce((s, st) => s + st.trades.length, 0) ?? 0,
    [results],
  );

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* ── Header ── */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#4d7cff]" style={{ boxShadow: '0 0 8px #4d7cff' }} />
          <span
            className="text-[#4d7cff] font-mono font-bold text-sm tracking-widest"
            style={{ textShadow: '0 0 10px rgba(77,124,255,0.3)' }}
          >
            BACKTEST ENGINE
          </span>
        </div>
        <div className="w-px h-4 bg-[var(--border-dim)]" />
        <span className="text-[#4d7cff] font-mono text-sm font-bold" style={{ textShadow: '0 0 8px rgba(77,124,255,0.3)' }}>
          {activeTicker}
        </span>
        {results && (
          <>
            <div className="w-px h-4 bg-[var(--border-dim)]" />
            <span className="text-[10px] font-mono text-[var(--text-muted)]">
              {results.bar_count} bars &nbsp;|&nbsp; {results.from_date} → {results.to_date}
            </span>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          {loading && (
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#4d7cff] animate-pulse" style={{ boxShadow: '0 0 6px #4d7cff' }} />
              <span className="text-[10px] font-mono text-[#4d7cff] tracking-wider">COMPUTING...</span>
            </div>
          )}
          {results && !loading && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#00e5a015] text-[#00e5a0] border border-[#00e5a030]">
              B&H: {results.buy_and_hold_return_pct > 0 ? '+' : ''}{results.buy_and_hold_return_pct.toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      {/* ── Main ── */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* ── Left: Chart + Trade Log ── */}
        <div className="flex-1 flex flex-col p-3 min-w-0 gap-3">
          {/* Equity Curve */}
          <div
            className="flex-1 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 min-h-0"
            style={{ boxShadow: '0 0 30px rgba(77, 124, 255, 0.04)' }}
          >
            {results ? (
              <EquityChart results={results} />
            ) : (
              <div className="h-full flex items-center justify-center">
                {loading ? (
                  <div className="flex flex-col items-center gap-3">
                    <div className="w-8 h-8 border-2 border-[#4d7cff] border-t-transparent rounded-full animate-spin" />
                    <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">RUNNING BACKTEST...</span>
                  </div>
                ) : error ? (
                  <div className="text-center">
                    <span className="text-[11px] font-mono text-[#ff3b5c]">{error}</span>
                  </div>
                ) : (
                  <div className="text-center">
                    <div className="text-[40px] mb-2 opacity-20">📊</div>
                    <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">
                      Configure parameters and click RUN BACKTEST
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Trade Log */}
          {results && (
            <div className="h-[240px] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] flex flex-col overflow-hidden">
              {/* Filter tabs */}
              <div className="flex items-center gap-1 px-3 py-2 border-b border-[var(--border-dim)] shrink-0">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mr-2">TRADES</span>
                <button
                  onClick={() => setTradeFilter('all')}
                  className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                    tradeFilter === 'all'
                      ? 'bg-[#4d7cff20] text-[#4d7cff] border border-[#4d7cff40]'
                      : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  ALL ({totalTrades})
                </button>
                {results.strategies.map((s) => (
                  <button
                    key={s.strategy_name}
                    onClick={() => setTradeFilter(s.strategy_name)}
                    className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                      tradeFilter === s.strategy_name
                        ? 'bg-[#4d7cff20] text-[#4d7cff] border border-[#4d7cff40]'
                        : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {s.strategy_name} ({s.trades.length})
                  </button>
                ))}
              </div>
              {/* Table */}
              <div className="flex-1 overflow-y-auto">
                <table className="w-full text-[10px] font-mono">
                  <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                    <tr className="text-[var(--text-muted)] text-[9px] tracking-wider border-b border-[var(--border-dim)]">
                      <th className="text-left py-1.5 px-3">STRATEGY</th>
                      <th className="text-left py-1.5 px-2">ENTRY</th>
                      <th className="text-right py-1.5 px-2">PRICE</th>
                      <th className="text-left py-1.5 px-2">EXIT</th>
                      <th className="text-right py-1.5 px-2">PRICE</th>
                      <th className="text-right py-1.5 px-2">RETURN</th>
                      <th className="text-right py-1.5 px-2">P&L</th>
                      <th className="text-right py-1.5 px-3">DAYS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTrades.map((t, i) => {
                      const c = STRATEGY_COLORS[t.strategy] || '#8888a0';
                      const isWin = t.return_pct > 0;
                      return (
                        <tr
                          key={i}
                          className="border-b border-[var(--border-dim)] hover:bg-[var(--bg-hover)] transition-colors"
                        >
                          <td className="py-1.5 px-3">
                            <span className="flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: c }} />
                              <span style={{ color: c }}>{t.strategy}</span>
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-[var(--text-secondary)]">{t.entry_date}</td>
                          <td className="py-1.5 px-2 text-right text-[var(--text-primary)]">${t.entry_price.toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-[var(--text-secondary)]">{t.exit_date}</td>
                          <td className="py-1.5 px-2 text-right text-[var(--text-primary)]">${t.exit_price.toFixed(2)}</td>
                          <td
                            className="py-1.5 px-2 text-right font-bold"
                            style={{ color: isWin ? '#00e5a0' : '#ff3b5c' }}
                          >
                            {isWin ? '+' : ''}{t.return_pct.toFixed(1)}%
                          </td>
                          <td
                            className="py-1.5 px-2 text-right"
                            style={{ color: isWin ? '#00e5a0' : '#ff3b5c' }}
                          >
                            {isWin ? '+' : ''}${t.pnl.toFixed(0)}
                          </td>
                          <td className="py-1.5 px-3 text-right text-[var(--text-secondary)]">{t.holding_days}</td>
                        </tr>
                      );
                    })}
                    {filteredTrades.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-6 text-center text-[var(--text-muted)]">
                          No trades for this filter
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* ── Right Panel ── */}
        <div className="w-[360px] flex flex-col bg-[var(--bg-primary)] border-l border-[var(--border-dim)] overflow-y-auto">
          {/* Controls */}
          <div className="px-4 py-3 border-b border-[var(--border-dim)]">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <label className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-14 shrink-0">FROM</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="flex-1 px-2 py-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#4d7cff40] outline-none transition-all"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-14 shrink-0">TO</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="flex-1 px-2 py-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#4d7cff40] outline-none transition-all"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-14 shrink-0">ENTRY</label>
                <input
                  type="number"
                  value={entryThreshold}
                  onChange={(e) => setEntryThreshold(Number(e.target.value))}
                  className="w-16 px-2 py-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#4d7cff40] outline-none transition-all text-center"
                />
                <span className="text-[9px] font-mono text-[var(--text-faint)]">score &gt; threshold → BUY</span>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-14 shrink-0">EXIT</label>
                <input
                  type="number"
                  value={exitThreshold}
                  onChange={(e) => setExitThreshold(Number(e.target.value))}
                  className="w-16 px-2 py-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#4d7cff40] outline-none transition-all text-center"
                />
                <span className="text-[9px] font-mono text-[var(--text-faint)]">score &lt; threshold → SELL</span>
              </div>
              <button
                onClick={runBacktest}
                disabled={loading}
                className={`w-full py-2 rounded-lg font-mono text-xs font-bold tracking-wider transition-all ${
                  loading
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)] cursor-wait'
                    : 'bg-[#4d7cff20] text-[#4d7cff] border border-[#4d7cff40] hover:bg-[#4d7cff30] hover:shadow-[0_0_12px_rgba(77,124,255,0.2)]'
                }`}
              >
                {loading ? 'COMPUTING...' : 'RUN BACKTEST'}
              </button>
            </div>
          </div>

          {/* Buy & Hold Benchmark */}
          {results && (
            <div className="px-4 py-3 border-b border-[var(--border-dim)]">
              <div className="bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-3">
                <div className="flex items-center gap-2 mb-1.5">
                  <div className="w-4 h-0 border-t border-dashed border-[#55556a]" />
                  <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">BUY &amp; HOLD BENCHMARK</span>
                </div>
                <span
                  className="text-lg font-mono font-bold"
                  style={{
                    color: results.buy_and_hold_return_pct > 0 ? '#00e5a0' : '#ff3b5c',
                    textShadow: `0 0 10px ${results.buy_and_hold_return_pct > 0 ? '#00e5a040' : '#ff3b5c40'}`,
                  }}
                >
                  {results.buy_and_hold_return_pct > 0 ? '+' : ''}{results.buy_and_hold_return_pct.toFixed(1)}%
                </span>
              </div>
            </div>
          )}

          {/* Strategy Cards */}
          {sortedStrategies.length > 0 && (
            <div className="px-4 py-3 space-y-2">
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">STRATEGY COMPARISON</span>
              {sortedStrategies.map((s) => (
                <StrategyCard
                  key={s.strategy_name}
                  strat={s}
                  isBest={s.strategy_name === results?.best_strategy}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Status Bar ── */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)]">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          BACKTEST &nbsp;|&nbsp; ENTRY ≥ {entryThreshold} &nbsp;|&nbsp; EXIT ≤ {exitThreshold} &nbsp;|&nbsp; $100K INITIAL
        </span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {results ? `${totalTrades} trades across ${results.strategies.length} strategies` : 'Ready'}
        </span>
      </div>
    </div>
  );
}
