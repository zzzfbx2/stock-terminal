'use client';

import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  createChart,
  LineSeries,
  type IChartApi,
  ColorType,
  LineStyle,
} from 'lightweight-charts';
import {
  api,
  type PairAnalysis,
  type PairsScanResponse,
  type SpreadPoint,
} from '@/lib/api';

// ─── Constants ──────────────────────────────────────────────────

const SECTOR_COLORS: Record<string, string> = {
  'Information Technology': '#4d7cff',
  'Communication Services': '#d946ef',
  'Consumer Discretionary': '#ff6b6b',
  'Consumer Staples': '#00e5a0',
  'Health Care': '#00e5ff',
  Financials: '#ffb347',
  Industrials: '#8b8bff',
  Energy: '#ff3b5c',
  Materials: '#bfa46f',
  'Real Estate': '#7cd9a0',
  Utilities: '#a0a0b8',
};

type SortKey = 'z_score' | 'half_life' | 'p_value' | 'correlation' | 'sector';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'z_score', label: '|Z-Score|' },
  { key: 'half_life', label: 'Half-Life' },
  { key: 'p_value', label: 'ADF p-val' },
  { key: 'correlation', label: 'Correlation' },
  { key: 'sector', label: 'Sector' },
];

// ─── Spread Z-Score Chart ───────────────────────────────────────

function SpreadChart({ history }: { history: SpreadPoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || !history.length) return;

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
        scaleMargins: { top: 0.08, bottom: 0.08 },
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

    // Z-Score line
    const zSeries = chart.addSeries(LineSeries, {
      color: '#4d7cff',
      lineWidth: 2,
      lastValueVisible: true,
      priceLineVisible: false,
      crosshairMarkerRadius: 3,
      crosshairMarkerBorderColor: '#4d7cff',
      crosshairMarkerBackgroundColor: '#4d7cff',
    });

    const data = history.map((p) => ({
      time: (p.timestamp / 1000) as unknown as string,
      value: p.z_score,
    }));
    zSeries.setData(data);

    // Threshold lines at +2, 0, -2
    const addHorzLine = (value: number, color: string, style: number) => {
      const s = chart.addSeries(LineSeries, {
        color,
        lineWidth: 1,
        lineStyle: style,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
      });
      s.setData([
        { time: data[0].time, value },
        { time: data[data.length - 1].time, value },
      ]);
    };

    addHorzLine(2.0, '#ff3b5c80', LineStyle.Dashed);
    addHorzLine(-2.0, '#00e5a080', LineStyle.Dashed);
    addHorzLine(0, '#55556a60', LineStyle.Dotted);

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
  }, [history]);

  return <div ref={containerRef} className="w-full h-full min-h-[180px]" />;
}

// ─── Pair Detail Panel ──────────────────────────────────────────

function PairDetail({
  pair,
  spreadHistory,
  loading,
}: {
  pair: PairAnalysis;
  spreadHistory: SpreadPoint[] | null;
  loading: boolean;
}) {
  const sectorColor = SECTOR_COLORS[pair.sector] || '#8888a0';
  const isActionable =
    pair.trade_direction === 'SHORT_A_LONG_B' ||
    pair.trade_direction === 'LONG_A_SHORT_B';
  const zColor =
    Math.abs(pair.z_score) >= 2
      ? '#00e5a0'
      : Math.abs(pair.z_score) >= 1.5
        ? '#ffb347'
        : '#8888a0';

  const tradeDescription = () => {
    if (pair.trade_direction === 'SHORT_A_LONG_B') {
      return `Short ${pair.ticker_a}, Long ${pair.hedge_ratio.toFixed(2)}\u00D7 ${pair.ticker_b}`;
    }
    if (pair.trade_direction === 'LONG_A_SHORT_B') {
      return `Long ${pair.ticker_a}, Short ${pair.hedge_ratio.toFixed(2)}\u00D7 ${pair.ticker_b}`;
    }
    if (pair.trade_direction === 'APPROACHING_SHORT') {
      return `Approaching short threshold (Z \u2192 +2)`;
    }
    if (pair.trade_direction === 'APPROACHING_LONG') {
      return `Approaching long threshold (Z \u2192 -2)`;
    }
    return 'No trade signal';
  };

  const hurstColor =
    pair.hurst_regime === 'STRONG_REVERTING' || pair.hurst_regime === 'MILD_REVERTING'
      ? '#00e5a0'
      : pair.hurst_regime === 'RANDOM_WALK'
        ? '#ffb347'
        : '#ff3b5c';

  const ouQualityPct = pair.ou_quality != null ? Math.round(pair.ou_quality * 100) : null;
  const ouQualityColor = ouQualityPct != null ? (ouQualityPct >= 60 ? '#00e5a0' : ouQualityPct >= 30 ? '#ffb347' : '#ff3b5c') : '#8888a0';

  // Confidence checks
  const confirmations = [
    { label: 'ADF', pass: pair.p_value < 0.05 },
    { label: 'Hurst', pass: pair.hurst != null && pair.hurst < 0.5 },
    { label: 'OU Quality', pass: pair.ou_quality != null && pair.ou_quality >= 0.5 },
  ];
  const passCount = confirmations.filter((c) => c.pass).length;

  const metrics = [
    { label: 'Z-Score', value: (pair.z_score > 0 ? '+' : '') + pair.z_score.toFixed(2), color: zColor },
    { label: 'Half-Life', value: `${pair.half_life_days.toFixed(0)}d`, color: pair.half_life_days <= 30 ? '#00e5a0' : '#ffb347' },
    { label: 'Hedge Ratio (\u03B2)', value: pair.hedge_ratio.toFixed(4), color: 'var(--text-primary)' },
    { label: 'ADF p-value', value: pair.p_value < 0.001 ? pair.p_value.toExponential(2) : pair.p_value.toFixed(4), color: pair.p_value < 0.01 ? '#00e5a0' : '#ffb347' },
    { label: 'Correlation', value: pair.correlation.toFixed(3), color: pair.correlation > 0.8 ? '#00e5a0' : '#8888a0' },
    { label: 'Hurst H', value: pair.hurst != null ? pair.hurst.toFixed(3) : '—', color: hurstColor },
    { label: 'OU Quality', value: ouQualityPct != null ? `${ouQualityPct}%` : '—', color: ouQualityColor },
    { label: 'OU Z-Score', value: pair.ou_z_score != null ? (pair.ou_z_score > 0 ? '+' : '') + pair.ou_z_score.toFixed(2) : '—', color: 'var(--text-secondary)' },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-sm font-mono font-bold text-[var(--text-primary)]">
            {pair.ticker_a} / {pair.ticker_b}
          </span>
          <div
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: sectorColor, boxShadow: `0 0 6px ${sectorColor}` }}
          />
          <span className="text-[9px] font-mono" style={{ color: sectorColor }}>
            {pair.sector}
          </span>
          {pair.hurst_regime && (
            <span
              className="text-[8px] font-mono font-bold px-1.5 py-0.5 rounded border"
              style={{
                color: hurstColor,
                backgroundColor: hurstColor + '15',
                borderColor: hurstColor + '30',
              }}
            >
              H={pair.hurst?.toFixed(2)} {pair.hurst_regime.replace('_', ' ')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono text-[var(--text-muted)]">
          <span>
            {pair.ticker_a}: <span className="text-[var(--text-primary)]">${pair.price_a.toFixed(2)}</span>
          </span>
          <span>
            {pair.ticker_b}: <span className="text-[var(--text-primary)]">${pair.price_b.toFixed(2)}</span>
          </span>
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)]">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
          {metrics.map(({ label, value, color }) => (
            <div key={label} className="flex items-center justify-between">
              <span className="text-[9px] font-mono text-[var(--text-muted)]">{label}</span>
              <span className="text-[10px] font-mono font-bold" style={{ color }}>
                {value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* OU Forecast + Confidence */}
      {(pair.ou_forecasts || confirmations) && (
        <div className="px-4 py-2 border-b border-[var(--border-dim)]">
          {/* Confidence */}
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">CONFIDENCE</span>
            <span
              className="text-[9px] font-mono font-bold"
              style={{ color: passCount === 3 ? '#00e5a0' : passCount >= 2 ? '#ffb347' : '#ff3b5c' }}
            >
              {passCount}/3
            </span>
            <div className="flex gap-1.5 ml-1">
              {confirmations.map((c) => (
                <span
                  key={c.label}
                  className="text-[8px] font-mono px-1 py-0.5 rounded border"
                  style={{
                    color: c.pass ? '#00e5a0' : '#55556a',
                    borderColor: c.pass ? '#00e5a030' : '#1e1e2e',
                    backgroundColor: c.pass ? '#00e5a008' : 'transparent',
                  }}
                >
                  {c.pass ? '\u2713' : '\u2717'} {c.label}
                </span>
              ))}
            </div>
          </div>
          {/* OU Forecasts */}
          {pair.ou_forecasts && pair.ou_forecasts.length > 0 && (
            <div>
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">OU FORECAST</span>
              <div className="flex gap-3 mt-1">
                {pair.ou_forecasts.map((f) => (
                  <div key={f.horizon_days} className="flex flex-col items-center">
                    <span className="text-[8px] font-mono text-[var(--text-faint)]">{f.horizon_days}d</span>
                    <span className="text-[10px] font-mono font-bold text-[var(--text-primary)]">
                      {f.convergence_pct.toFixed(0)}%
                    </span>
                    <span className="text-[8px] font-mono text-[var(--text-faint)]">converge</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Z-Score Chart */}
      <div className="flex-1 px-3 py-3 min-h-0">
        <div className="flex items-center gap-2 mb-2 px-1">
          <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">Z-SCORE SPREAD</span>
          <span className="text-[8px] font-mono text-[#ff3b5c50]">+2 short</span>
          <span className="text-[8px] font-mono text-[#00e5a050]">-2 long</span>
        </div>
        <div
          className="h-[calc(100%-24px)] bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-2"
          style={{ boxShadow: '0 0 20px rgba(77, 124, 255, 0.04)' }}
        >
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <div className="w-5 h-5 border-2 border-[#4d7cff] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : spreadHistory && spreadHistory.length > 0 ? (
            <SpreadChart history={spreadHistory} />
          ) : (
            <div className="h-full flex items-center justify-center text-[10px] font-mono text-[var(--text-faint)]">
              No spread data
            </div>
          )}
        </div>
      </div>

      {/* Trade Recommendation */}
      <div className="px-4 py-3 border-t border-[var(--border-dim)]">
        <div
          className={`p-3 rounded-lg border ${
            isActionable
              ? 'bg-[#00e5a008] border-[#00e5a030]'
              : 'bg-[var(--bg-primary)] border-[var(--border-dim)]'
          }`}
          style={isActionable ? { boxShadow: '0 0 12px rgba(0, 229, 160, 0.08)' } : {}}
        >
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">TRADE</span>
            {isActionable && (
              <span className="text-[8px] font-mono text-[#00e5a0] bg-[#00e5a015] px-1.5 py-0.5 rounded border border-[#00e5a030]">
                ACTIONABLE
              </span>
            )}
          </div>
          <span
            className="text-[11px] font-mono font-bold"
            style={{ color: isActionable ? '#00e5a0' : '#8888a0' }}
          >
            {tradeDescription()}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────

export default function PairsTerminal() {
  const [scanResult, setScanResult] = useState<PairsScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [universe, setUniverse] = useState<string>('dow30');
  const [minZscore, setMinZscore] = useState(1.5);
  const [sortBy, setSortBy] = useState<SortKey>('z_score');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [detailPair, setDetailPair] = useState<PairAnalysis | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Manual pair test
  const [manualA, setManualA] = useState('');
  const [manualB, setManualB] = useState('');

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    setScanResult(null);
    setSelectedIdx(null);
    setDetailPair(null);
    try {
      const data = await api.scanPairs(universe, minZscore);
      setScanResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setLoading(false);
    }
  }, [universe, minZscore]);

  // Sort pairs
  const sortedPairs = useMemo(() => {
    if (!scanResult) return [];
    const pairs = [...scanResult.pairs];
    switch (sortBy) {
      case 'z_score':
        pairs.sort((a, b) => Math.abs(b.z_score) - Math.abs(a.z_score));
        break;
      case 'half_life':
        pairs.sort((a, b) => a.half_life_days - b.half_life_days);
        break;
      case 'p_value':
        pairs.sort((a, b) => a.p_value - b.p_value);
        break;
      case 'correlation':
        pairs.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
        break;
      case 'sector':
        pairs.sort((a, b) => a.sector.localeCompare(b.sector));
        break;
    }
    return pairs;
  }, [scanResult, sortBy]);

  // Load detail (with spread history) on pair click
  const loadDetail = useCallback(async (pair: PairAnalysis, idx: number) => {
    setSelectedIdx(idx);
    setDetailLoading(true);
    setDetailPair(pair); // show metrics immediately
    try {
      const full = await api.testPair(pair.ticker_a, pair.ticker_b);
      if (!full.error) {
        setDetailPair(full);
      }
    } catch {
      // keep the scan result metrics, just no chart
    } finally {
      setDetailLoading(false);
    }
  }, []);

  // Manual pair test
  const testManualPair = useCallback(async () => {
    if (!manualA.trim() || !manualB.trim()) return;
    setDetailLoading(true);
    setSelectedIdx(null);
    setDetailPair(null);
    try {
      const full = await api.testPair(manualA.trim().toUpperCase(), manualB.trim().toUpperCase());
      if (full.error) {
        setError(full.error);
      } else {
        setDetailPair(full);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Test failed');
    } finally {
      setDetailLoading(false);
    }
  }, [manualA, manualB]);

  const handleManualKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') testManualPair();
  };

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* ── Header ── */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] shrink-0">
        <div className="flex items-center gap-2">
          <div
            className="w-2 h-2 rounded-full bg-[#d946ef]"
            style={{ boxShadow: '0 0 8px #d946ef' }}
          />
          <span
            className="text-[#d946ef] font-mono font-bold text-sm tracking-widest"
            style={{ textShadow: '0 0 10px rgba(217,70,239,0.3)' }}
          >
            PAIRS ENGINE
          </span>
        </div>
        <div className="w-px h-4 bg-[var(--border-dim)]" />

        {/* Universe selector */}
        <div className="flex gap-1">
          {(['dow30', 'nasdaq100', 'all'] as const).map((u) => (
            <button
              key={u}
              onClick={() => setUniverse(u)}
              className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                universe === u
                  ? 'bg-[#d946ef20] text-[#d946ef] border border-[#d946ef40]'
                  : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {u === 'dow30' ? 'DOW30' : u === 'nasdaq100' ? 'NDX100' : 'ALL'}
            </button>
          ))}
        </div>

        {/* Min Z input */}
        <div className="flex items-center gap-1.5">
          <span className="text-[9px] font-mono text-[var(--text-muted)]">MIN |Z|</span>
          <input
            type="number"
            step="0.5"
            min="0.5"
            max="5"
            value={minZscore}
            onChange={(e) => setMinZscore(Number(e.target.value))}
            className="w-14 px-1.5 py-0.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center focus:border-[#d946ef40] outline-none transition-all"
          />
        </div>

        {/* Scan button */}
        <button
          onClick={runScan}
          disabled={loading}
          className={`px-4 py-1 rounded text-[10px] font-mono font-bold tracking-wider transition-all ${
            loading
              ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)] cursor-wait'
              : 'bg-[#d946ef20] text-[#d946ef] border border-[#d946ef40] hover:bg-[#d946ef30] hover:shadow-[0_0_12px_rgba(217,70,239,0.2)]'
          }`}
        >
          {loading ? 'SCANNING...' : 'SCAN'}
        </button>

        <div className="w-px h-4 bg-[var(--border-dim)]" />

        {/* Manual pair test */}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            placeholder="AAPL"
            value={manualA}
            onChange={(e) => setManualA(e.target.value.toUpperCase())}
            onKeyDown={handleManualKeyDown}
            className="w-16 px-1.5 py-0.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center placeholder-[var(--text-faint)] focus:border-[#d946ef40] outline-none transition-all"
          />
          <span className="text-[9px] font-mono text-[var(--text-faint)]">/</span>
          <input
            type="text"
            placeholder="MSFT"
            value={manualB}
            onChange={(e) => setManualB(e.target.value.toUpperCase())}
            onKeyDown={handleManualKeyDown}
            className="w-16 px-1.5 py-0.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center placeholder-[var(--text-faint)] focus:border-[#d946ef40] outline-none transition-all"
          />
          <button
            onClick={testManualPair}
            disabled={detailLoading || !manualA || !manualB}
            className="px-2.5 py-0.5 text-[9px] font-mono font-bold text-[#4d7cff] bg-[#4d7cff15] border border-[#4d7cff30] rounded hover:bg-[#4d7cff25] transition-all disabled:opacity-40"
          >
            TEST
          </button>
        </div>

        {/* Loading + error */}
        <div className="ml-auto flex items-center gap-2">
          {loading && (
            <div className="flex items-center gap-2">
              <div
                className="w-2 h-2 rounded-full bg-[#d946ef] animate-pulse"
                style={{ boxShadow: '0 0 6px #d946ef' }}
              />
              <span className="text-[10px] font-mono text-[#d946ef] tracking-wider">
                SCANNING...
              </span>
            </div>
          )}
          {error && (
            <span className="text-[10px] font-mono text-[#ff3b5c]">{error}</span>
          )}
        </div>
      </div>

      {/* ── Summary Bar ── */}
      {scanResult && (
        <div className="flex items-center gap-4 px-4 py-1.5 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] shrink-0">
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[var(--text-secondary)]">{scanResult.pairs_tested}</span> tested
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[#d946ef]">{scanResult.cointegrated_count}</span> cointegrated
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[#00e5a0]">{scanResult.actionable_count}</span> actionable (|Z|&ge;2)
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[var(--text-secondary)]">{scanResult.sectors_scanned}</span> sectors
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            {scanResult.scan_time_seconds}s
          </span>
        </div>
      )}

      {/* ── Sort Bar ── */}
      {scanResult && sortedPairs.length > 0 && (
        <div className="flex items-center gap-1 px-4 py-1.5 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] shrink-0">
          <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mr-2">
            SORT
          </span>
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              onClick={() => setSortBy(opt.key)}
              className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                sortBy === opt.key
                  ? 'bg-[#d946ef20] text-[#d946ef] border border-[#d946ef40]'
                  : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {opt.label}
              {sortBy === opt.key && (opt.key === 'half_life' || opt.key === 'p_value' ? ' \u25B2' : ' \u25BC')}
            </button>
          ))}
          <span className="ml-auto text-[9px] font-mono text-[var(--text-faint)]">
            {sortedPairs.length} pairs
          </span>
        </div>
      )}

      {/* ── Main Content ── */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* ── Left: Pairs Table ── */}
        <div className="flex-1 overflow-y-auto min-w-0">
          {!scanResult && !loading && !detailPair && (
            <div className="h-full flex items-center justify-center">
              <div className="text-center">
                <div className="text-[40px] mb-3 opacity-20">&#x2194;</div>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider block mb-1">
                  COINTEGRATION PAIRS SCANNER
                </span>
                <span className="text-[10px] font-mono text-[var(--text-faint)] block">
                  Select a universe, set min |Z| threshold, and click SCAN
                </span>
                <span className="text-[10px] font-mono text-[var(--text-faint)] block mt-1">
                  Or test a specific pair using the ticker inputs above
                </span>
              </div>
            </div>
          )}

          {loading && (
            <div className="h-full flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 border-2 border-[#d946ef] border-t-transparent rounded-full animate-spin" />
                <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">
                  TESTING PAIRS FOR COINTEGRATION...
                </span>
              </div>
            </div>
          )}

          {scanResult && !loading && sortedPairs.length === 0 && (
            <div className="h-full flex items-center justify-center">
              <div className="text-center">
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  No pairs found matching criteria.
                </span>
                <span className="text-[10px] font-mono text-[var(--text-faint)] block mt-1">
                  Try lowering the min |Z| threshold or scanning a larger universe.
                </span>
              </div>
            </div>
          )}

          {sortedPairs.length > 0 && (
            <table className="w-full text-[10px] font-mono">
              <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                <tr className="text-[var(--text-muted)] text-[9px] tracking-wider border-b border-[var(--border-dim)]">
                  <th className="text-left py-2 px-4">PAIR</th>
                  <th className="text-left py-2 px-2">SECTOR</th>
                  <th className="text-right py-2 px-2">Z-SCORE</th>
                  <th className="text-right py-2 px-2">HL</th>
                  <th className="text-right py-2 px-2">ADF p</th>
                  <th className="text-right py-2 px-2">CORR</th>
                  <th className="text-right py-2 px-1">H</th>
                  <th className="text-right py-2 px-1">OU Q</th>
                  <th className="text-right py-2 px-2">HEDGE (\u03B2)</th>
                  <th className="text-center py-2 px-3">DIRECTION</th>
                </tr>
              </thead>
              <tbody>
                {sortedPairs.map((pair, i) => {
                  const sColor = SECTOR_COLORS[pair.sector] || '#8888a0';
                  const isActionable =
                    pair.trade_direction === 'SHORT_A_LONG_B' ||
                    pair.trade_direction === 'LONG_A_SHORT_B';
                  const zAbs = Math.abs(pair.z_score);
                  const zColor =
                    zAbs >= 2 ? '#00e5a0' : zAbs >= 1.5 ? '#ffb347' : '#8888a0';
                  const isSelected = selectedIdx === i;

                  return (
                    <tr
                      key={`${pair.ticker_a}-${pair.ticker_b}`}
                      onClick={() => loadDetail(pair, i)}
                      className={`border-b border-[var(--border-dim)] cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#d946ef0a] border-l-2 border-l-[#d946ef]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                      style={
                        isActionable
                          ? { boxShadow: 'inset 0 0 30px rgba(0, 229, 160, 0.02)' }
                          : {}
                      }
                    >
                      <td className="py-2 px-4">
                        <span className="text-[var(--text-primary)] font-bold">
                          {pair.ticker_a}
                        </span>
                        <span className="text-[var(--text-faint)] mx-0.5">/</span>
                        <span className="text-[var(--text-primary)] font-bold">
                          {pair.ticker_b}
                        </span>
                      </td>
                      <td className="py-2 px-2">
                        <span className="flex items-center gap-1.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: sColor }}
                          />
                          <span className="text-[9px]" style={{ color: sColor }}>
                            {pair.sector.replace('Information Technology', 'IT').replace('Communication Services', 'Comm').replace('Consumer Discretionary', 'Cons Disc').replace('Consumer Staples', 'Cons Stpl').replace('Health Care', 'Health')}
                          </span>
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-bold" style={{ color: zColor }}>
                        {pair.z_score > 0 ? '+' : ''}
                        {pair.z_score.toFixed(2)}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-secondary)]">
                        {pair.half_life_days.toFixed(0)}d
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-secondary)]">
                        {pair.p_value < 0.001
                          ? pair.p_value.toExponential(1)
                          : pair.p_value.toFixed(3)}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-secondary)]">
                        {pair.correlation.toFixed(2)}
                      </td>
                      <td
                        className="py-2 px-1 text-right text-[10px]"
                        style={{
                          color:
                            pair.hurst != null
                              ? pair.hurst < 0.45
                                ? '#00e5a0'
                                : pair.hurst < 0.55
                                  ? '#ffb347'
                                  : '#ff3b5c'
                              : '#55556a',
                        }}
                      >
                        {pair.hurst != null ? pair.hurst.toFixed(2) : '—'}
                      </td>
                      <td
                        className="py-2 px-1 text-right text-[10px]"
                        style={{
                          color:
                            pair.ou_quality != null
                              ? pair.ou_quality >= 0.6
                                ? '#00e5a0'
                                : pair.ou_quality >= 0.3
                                  ? '#ffb347'
                                  : '#ff3b5c'
                              : '#55556a',
                        }}
                      >
                        {pair.ou_quality != null ? `${Math.round(pair.ou_quality * 100)}%` : '—'}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-secondary)]">
                        {pair.hedge_ratio.toFixed(3)}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {pair.trade_direction === 'SHORT_A_LONG_B' && (
                          <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-[#ff3b5c15] text-[#ff3b5c] border border-[#ff3b5c30]">
                            SHORT A
                          </span>
                        )}
                        {pair.trade_direction === 'LONG_A_SHORT_B' && (
                          <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-[#00e5a015] text-[#00e5a0] border border-[#00e5a030]">
                            LONG A
                          </span>
                        )}
                        {pair.trade_direction === 'APPROACHING_SHORT' && (
                          <span className="text-[8px] px-1.5 py-0.5 rounded bg-[#ffb34715] text-[#ffb347] border border-[#ffb34730]">
                            &rarr; SHORT
                          </span>
                        )}
                        {pair.trade_direction === 'APPROACHING_LONG' && (
                          <span className="text-[8px] px-1.5 py-0.5 rounded bg-[#ffb34715] text-[#ffb347] border border-[#ffb34730]">
                            &rarr; LONG
                          </span>
                        )}
                        {pair.trade_direction === 'NONE' && (
                          <span className="text-[8px] text-[var(--text-faint)]">&mdash;</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Right: Pair Detail Panel ── */}
        {detailPair && (
          <div className="w-[380px] bg-[var(--bg-primary)] border-l border-[var(--border-dim)] overflow-y-auto shrink-0">
            <PairDetail
              pair={detailPair}
              spreadHistory={detailPair.spread_history || null}
              loading={detailLoading}
            />
          </div>
        )}
      </div>

      {/* ── Status Bar ── */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)] shrink-0">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          COINTEGRATION &nbsp;|&nbsp; ADF p &lt; 0.05 &nbsp;|&nbsp; MIN |Z| &ge; {minZscore} &nbsp;|&nbsp; {universe.toUpperCase()}
        </span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {scanResult
            ? `${scanResult.pairs_tested} tested \u2022 ${scanResult.cointegrated_count} cointegrated \u2022 ${scanResult.scan_time_seconds}s`
            : 'Ready'}
        </span>
      </div>
    </div>
  );
}
