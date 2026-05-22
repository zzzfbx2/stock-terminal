'use client';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  createSeriesMarkers,
  type IChartApi,
  ColorType,
  LineStyle,
} from 'lightweight-charts';
import { api, type RainbowScanResult, type RainbowScanResponse, type RainbowChartData } from '@/lib/api';
import { useStore } from '@/lib/store';

// ── Zone Colors (rainbow gradient) ──────────────────────────────

const ZONE_COLORS = [
  '#9C27B0', '#673AB7', '#2196F3', '#009688', '#4CAF50',
  '#8BC34A', '#FFEB3B', '#FF9800', '#FF5722', '#F44336',
];
const ZONE_LABELS = [
  'Dead Zone', 'Fire Sale', 'BUY!', 'Accumulate', 'Still Cheap',
  'Fair Value', 'HODL', 'Bubble?', 'FOMO', 'MAX BUBBLE',
];

const DOW30 = [
  'AAPL','AMGN','AMZN','AXP','BA','CAT','CRM','CSCO','CVX','DIS',
  'GS','HD','HON','IBM','INTC','JNJ','JPM','KO','MCD','MMM',
  'MRK','MSFT','NKE','NVDA','PG','SHW','TRV','UNH','V','WMT',
];

const NDX_TOP = [
  'AAPL','MSFT','NVDA','AMZN','META','GOOGL','GOOG','AVGO','TSLA','COST',
  'NFLX','AMD','ADBE','PEP','CSCO','INTC','QCOM','INTU','TXN','AMGN',
  'ISRG','BKNG','AMAT','MU','LRCX','PANW','KLAC','MELI','SNPS','CDNS',
];

type SortKey = 'score' | 'change' | 'ticker' | 'rr';

// ── Sub-components ──────────────────────────────────────────────

function SignalBadge({ signal }: { signal: string }) {
  const color =
    signal === 'BUY' ? '#00E5FF' : signal === 'SELL' ? '#FF1744' : '#FFD740';
  return (
    <span
      className="text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider"
      style={{
        backgroundColor: `${color}15`,
        color,
        border: `1px solid ${color}30`,
      }}
    >
      {signal}
    </span>
  );
}

function ScoreGauge({ score, zone, zoneColor }: { score: number; zone: string; zoneColor: string }) {
  return (
    <div className="flex items-center gap-2">
      {/* Mini bar */}
      <div className="w-14 h-1.5 bg-[var(--border-dim)] rounded-full overflow-hidden relative">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${score}%`, backgroundColor: zoneColor }}
        />
      </div>
      <span className="text-[10px] font-mono font-bold" style={{ color: zoneColor }}>
        {score.toFixed(0)}
      </span>
    </div>
  );
}

// ── Rainbow Band Chart (candles + 10 bands + center + markers) ──

function RainbowBandChart({ data }: { data: RainbowChartData }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    if (!containerRef.current || !data.timestamps?.length) return;

    const isDark = theme === 'dark';
    const gridColor = isDark ? 'rgba(30,30,46,0.15)' : 'rgba(0,0,0,0.04)';
    const textColor = isDark ? '#8888a0' : '#5a5a72';
    const borderColor = isDark ? '#1e1e2e' : '#d0d2dc';

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 10,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: {
        vertLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.05, bottom: 0.22 },
      },
      timeScale: { borderColor, timeVisible: false },
      handleScroll: { vertTouchDrag: false },
    });

    // Remove TradingView logo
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

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parseTime = (d: string) => d as any;

    // ── Add 10 rainbow band lines (bottom to top) ────────
    for (let bi = 0; bi < 10; bi++) {
      const key = `band_${bi}`;
      if (!data.bands[key]) continue;

      const bandSeries = chart.addSeries(LineSeries, {
        color: ZONE_COLORS[bi] + '60',   // 60 = ~38% alpha
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });

      bandSeries.setData(
        data.bands[key].map((val, idx) => ({
          time: parseTime(data.timestamps[idx]),
          value: val,
        }))
      );
    }

    // ── Center regression line (white dashed) ────────────
    if (data.center_line.length > 0) {
      const centerSeries = chart.addSeries(LineSeries, {
        color: isDark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)',
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      centerSeries.setData(
        data.center_line.map((val, idx) => ({
          time: parseTime(data.timestamps[idx]),
          value: val,
        }))
      );
    }

    // ── Candlestick series (on top) ──────────────────────
    const buyColor = isDark ? '#00e5a0' : '#00b37e';
    const sellColor = isDark ? '#ff3b5c' : '#d9234a';

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: buyColor,
      downColor: sellColor,
      borderUpColor: buyColor,
      borderDownColor: sellColor,
      wickUpColor: buyColor,
      wickDownColor: sellColor,
    });

    candleSeries.setData(
      data.timestamps.map((ts, idx) => ({
        time: parseTime(ts),
        open: data.ohlc.open[idx],
        high: data.ohlc.high[idx],
        low: data.ohlc.low[idx],
        close: data.ohlc.close[idx],
      }))
    );

    // ── Volume (behind candles) ──────────────────────────
    if (data.volume?.length) {
      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
      });
      volumeSeries.setData(
        data.timestamps.map((ts, idx) => ({
          time: parseTime(ts),
          value: data.volume[idx],
          color: data.ohlc.close[idx] >= data.ohlc.open[idx]
            ? 'rgba(0,229,160,0.2)'
            : 'rgba(255,59,92,0.2)',
        }))
      );
    }

    // ── Buy/Sell markers ─────────────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const markers: any[] = [];
    data.buy_signals?.forEach((idx) => {
      if (idx < data.timestamps.length) {
        markers.push({
          time: parseTime(data.timestamps[idx]),
          position: 'belowBar',
          color: '#00E5FF',
          shape: 'arrowUp',
          text: 'BUY',
          size: 1,
        });
      }
    });
    data.sell_signals?.forEach((idx) => {
      if (idx < data.timestamps.length) {
        markers.push({
          time: parseTime(data.timestamps[idx]),
          position: 'aboveBar',
          color: '#FF1744',
          shape: 'arrowDown',
          text: 'SELL',
          size: 1,
        });
      }
    });
    if (markers.length > 0) {
      markers.sort((a, b) => (a.time > b.time ? 1 : -1));
      createSeriesMarkers(candleSeries, markers);
    }

    chart.timeScale().fitContent();
    chartRef.current = chart;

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
  }, [data, theme]);

  return <div ref={containerRef} className="w-full h-full" />;
}

// ── Score History Chart (0-100 area chart with zone backgrounds) ─

function ScoreHistoryChart({ data }: { data: RainbowChartData }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    if (!containerRef.current || !data.scores?.length) return;

    const isDark = theme === 'dark';
    const gridColor = isDark ? 'rgba(30,30,46,0.15)' : 'rgba(0,0,0,0.04)';
    const textColor = isDark ? '#8888a0' : '#5a5a72';
    const borderColor = isDark ? '#1e1e2e' : '#d0d2dc';

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.05, bottom: 0.05 },
      },
      timeScale: { borderColor, timeVisible: false },
      handleScroll: { vertTouchDrag: false },
      crosshair: {
        vertLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed },
      },
    });

    // Remove TradingView logo
    const container = containerRef.current;
    const obs = new MutationObserver(() => {
      container.querySelectorAll('a[href*="tradingview"]').forEach((a) => {
        (a as HTMLElement).style.display = 'none';
      });
      container.querySelectorAll('table').forEach((t) => {
        if (t.querySelectorAll('a').length > 0 && t.querySelector('svg')) {
          (t as HTMLElement).style.display = 'none';
        }
      });
    });
    obs.observe(container, { childList: true, subtree: true });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parseTime = (d: string) => d as any;

    // Buy threshold line (25)
    const buyLine = chart.addSeries(LineSeries, {
      color: '#00E5FF40',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      crosshairMarkerVisible: false,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    buyLine.setData(data.timestamps.map((ts) => ({ time: parseTime(ts), value: 25 })));

    // Sell threshold line (75)
    const sellLine = chart.addSeries(LineSeries, {
      color: '#FF174440',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      crosshairMarkerVisible: false,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    sellLine.setData(data.timestamps.map((ts) => ({ time: parseTime(ts), value: 75 })));

    // Score line
    const scoreSeries = chart.addSeries(LineSeries, {
      color: '#d946ef',
      lineWidth: 2,
      lastValueVisible: true,
      priceLineVisible: false,
      crosshairMarkerRadius: 3,
    });
    scoreSeries.setData(
      data.scores.map((s, idx) => ({
        time: parseTime(data.timestamps[idx]),
        value: s,
      }))
    );

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      obs.disconnect();
      window.removeEventListener('resize', handleResize);
      chart.remove();
    };
  }, [data, theme]);

  return <div ref={containerRef} className="w-full h-full" />;
}

// ── Swing Trade Detail Panel ────────────────────────────────────

function SwingPanel({ data }: { data: RainbowScanResult }) {
  const zoneIdx = Math.min(Math.floor(data.score / 10), 9);
  const zoneColor = ZONE_COLORS[zoneIdx];

  return (
    <div className="space-y-3">
      {/* Score gauge */}
      <div className="text-center p-3 rounded-lg bg-[var(--bg-surface)]">
        <div
          className="text-3xl font-mono font-black"
          style={{ color: zoneColor, textShadow: `0 0 20px ${zoneColor}40` }}
        >
          {data.score.toFixed(1)}
        </div>
        <div className="text-[10px] font-bold tracking-widest mt-1" style={{ color: zoneColor }}>
          {data.zone}
        </div>
        {/* Score bar */}
        <div className="mt-2 h-2 rounded-full bg-[var(--border-dim)] overflow-hidden relative">
          {/* Zone gradient background */}
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: `linear-gradient(90deg, ${ZONE_COLORS.join(', ')})`,
              opacity: 0.3,
            }}
          />
          {/* Pointer */}
          <div
            className="absolute top-0 h-full w-1 rounded-full transition-all duration-700"
            style={{
              left: `${data.score}%`,
              backgroundColor: 'white',
              boxShadow: `0 0 6px ${zoneColor}`,
            }}
          />
        </div>
        <div className="flex justify-between text-[8px] text-[var(--text-faint)] font-mono mt-0.5">
          <span>0 (BUY)</span>
          <span>50</span>
          <span>100 (SELL)</span>
        </div>
      </div>

      {/* Signal + R² */}
      <div className="flex items-center justify-between px-1">
        <SignalBadge signal={data.signal} />
        <span className="text-[9px] font-mono text-[var(--text-muted)]">
          R² = {data.r_squared.toFixed(4)}
        </span>
      </div>

      {/* Swing levels */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-[var(--bg-surface)] rounded p-2">
          <div className="text-[8px] text-[var(--text-muted)] uppercase tracking-wider mb-0.5">Entry Zone</div>
          <div className="text-[12px] font-mono font-bold text-[#00E5FF]">
            &le; ${data.entry_zone_top.toFixed(2)}
          </div>
        </div>
        <div className="bg-[var(--bg-surface)] rounded p-2">
          <div className="text-[8px] text-[var(--text-muted)] uppercase tracking-wider mb-0.5">Target (Center)</div>
          <div className="text-[12px] font-mono font-bold text-[#4CAF50]">
            ${data.target_price.toFixed(2)}
          </div>
        </div>
        <div className="bg-[var(--bg-surface)] rounded p-2">
          <div className="text-[8px] text-[var(--text-muted)] uppercase tracking-wider mb-0.5">Stop Loss</div>
          <div className="text-[12px] font-mono font-bold text-[#FF1744]">
            ${data.stop_loss.toFixed(2)}
          </div>
        </div>
        <div className="bg-[var(--bg-surface)] rounded p-2">
          <div className="text-[8px] text-[var(--text-muted)] uppercase tracking-wider mb-0.5">Risk : Reward</div>
          <div
            className="text-[12px] font-mono font-bold"
            style={{
              color: data.risk_reward >= 2 ? '#00E5FF' : data.risk_reward >= 1 ? '#FFD740' : '#FF1744',
            }}
          >
            1 : {data.risk_reward.toFixed(1)}
          </div>
        </div>
      </div>

      {/* Regression stats */}
      <div className="px-1 space-y-1">
        <div className="flex justify-between text-[9px] font-mono">
          <span className="text-[var(--text-muted)]">Center Price</span>
          <span className="text-[var(--text-secondary)]">${data.center_price.toFixed(2)}</span>
        </div>
        <div className="flex justify-between text-[9px] font-mono">
          <span className="text-[var(--text-muted)]">Current</span>
          <span className="text-[var(--text-primary)] font-bold">${data.price.toFixed(2)}</span>
        </div>
        <div className="flex justify-between text-[9px] font-mono">
          <span className="text-[var(--text-muted)]">Sigma</span>
          <span className="text-[var(--text-secondary)]">{data.sigma.toFixed(6)}</span>
        </div>
        <div className="flex justify-between text-[9px] font-mono">
          <span className="text-[var(--text-muted)]">Strength</span>
          <span className="text-[var(--text-secondary)]">{data.strength.toFixed(1)}%</span>
        </div>
      </div>
    </div>
  );
}

// ── Main Terminal ───────────────────────────────────────────────

export default function RainbowTerminal() {
  const { setActiveTicker } = useStore();
  const [tickerInput, setTickerInput] = useState('');
  const [scanResult, setScanResult] = useState<RainbowScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>('score');
  const [signalFilter, setSignalFilter] = useState<'ALL' | 'BUY' | 'SELL' | 'HOLD'>('ALL');
  const [detailData, setDetailData] = useState<RainbowScanResult | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const parseTickers = useCallback((input: string): string[] => {
    return input
      .split(/[,\s;]+/)
      .map((t) => t.trim().toUpperCase())
      .filter((t) => t.length > 0 && t.length <= 10);
  }, []);

  const runScan = useCallback(
    async (tickers?: string[]) => {
      const list = tickers || parseTickers(tickerInput);
      if (list.length === 0) return;
      setLoading(true);
      setError(null);
      setSelectedTicker(null);
      setDetailData(null);
      try {
        const data = await api.scanRainbow(list);
        setScanResult(data);
        if (data.results.length > 0) {
          setSelectedTicker(data.results[0].ticker);
          setActiveTicker(data.results[0].ticker);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Scan failed');
      } finally {
        setLoading(false);
      }
    },
    [tickerInput, parseTickers, setActiveTicker],
  );

  const quickAdd = useCallback(
    (tickers: string[]) => {
      setTickerInput(tickers.join(', '));
      runScan(tickers);
    },
    [runScan],
  );

  // Filter + sort
  const filteredResults = useMemo(() => {
    if (!scanResult) return [];
    let results = [...scanResult.results];
    if (signalFilter !== 'ALL') {
      results = results.filter((r) => r.signal === signalFilter);
    }
    switch (sortBy) {
      case 'score':
        results.sort((a, b) => a.score - b.score);  // lowest score (strongest BUY) first
        break;
      case 'change':
        results.sort((a, b) => b.change_pct - a.change_pct);
        break;
      case 'rr':
        results.sort((a, b) => b.risk_reward - a.risk_reward);
        break;
      case 'ticker':
        results.sort((a, b) => a.ticker.localeCompare(b.ticker));
        break;
    }
    return results;
  }, [scanResult, sortBy, signalFilter]);

  // Fetch detail when selecting a ticker
  useEffect(() => {
    if (!selectedTicker) {
      setDetailData(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    (async () => {
      try {
        const detail = await api.getRainbowTicker(selectedTicker);
        if (!cancelled && !detail.error) {
          setDetailData(detail);
        } else if (!cancelled) {
          // Fallback to scan data (no chart)
          const scanItem = scanResult?.results.find((r) => r.ticker === selectedTicker);
          if (scanItem) setDetailData(scanItem);
        }
      } catch {
        if (!cancelled) {
          const scanItem = scanResult?.results.find((r) => r.ticker === selectedTicker);
          if (scanItem) setDetailData(scanItem);
        }
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedTicker, scanResult]);

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-[var(--border-dim)] flex items-center gap-3 flex-wrap">
        {/* Title */}
        <div className="flex items-center gap-2 mr-1">
          <div
            className="w-2 h-2 rounded-full"
            style={{
              background: 'linear-gradient(135deg, #9C27B0, #2196F3, #4CAF50, #FFEB3B, #F44336)',
              boxShadow: '0 0 8px rgba(156,39,176,0.5)',
            }}
          />
          <span
            className="text-xs font-bold tracking-wider"
            style={{
              background: 'linear-gradient(90deg, #9C27B0, #2196F3, #4CAF50, #FFEB3B, #FF9800, #F44336)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            RAINBOW SCANNER
          </span>
        </div>

        {/* Ticker input */}
        <div className="flex items-center gap-1.5 flex-1 min-w-[300px] max-w-[500px]">
          <input
            type="text"
            value={tickerInput}
            onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && runScan()}
            placeholder="Enter tickers: AAPL, MSFT, GOOGL..."
            className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded px-3 py-1 text-[10px] font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[#9C27B0] focus:outline-none focus:shadow-[0_0_8px_rgba(156,39,176,0.15)] transition-all"
          />
          <button
            onClick={() => runScan()}
            disabled={loading || parseTickers(tickerInput).length === 0}
            className="px-3 py-1 text-[10px] font-bold rounded transition-all disabled:opacity-30"
            style={{
              backgroundColor: loading ? 'var(--bg-surface)' : 'rgba(156,39,176,0.15)',
              color: loading ? 'var(--text-muted)' : '#9C27B0',
              border: `1px solid ${loading ? 'var(--border-dim)' : 'rgba(156,39,176,0.4)'}`,
            }}
          >
            {loading ? 'SCANNING...' : 'SCAN'}
          </button>
        </div>

        {/* Quick-add */}
        <div className="flex gap-1">
          <button
            onClick={() => quickAdd(DOW30)}
            disabled={loading}
            className="px-2 py-0.5 text-[9px] font-mono rounded text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[#2196F3] hover:border-[#2196F340] transition-all disabled:opacity-30"
          >
            DOW 30
          </button>
          <button
            onClick={() => quickAdd(NDX_TOP)}
            disabled={loading}
            className="px-2 py-0.5 text-[9px] font-mono rounded text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[#2196F3] hover:border-[#2196F340] transition-all disabled:opacity-30"
          >
            NDX 30
          </button>
        </div>
      </div>

      {/* Filter bar */}
      {scanResult && !loading && (
        <div className="px-4 py-1.5 border-b border-[var(--border-dim)] flex items-center gap-4">
          <div className="flex items-center gap-3 text-[9px] font-mono text-[var(--text-muted)]">
            <span>SCANNED <span className="text-[var(--text-secondary)]">{scanResult.tickers_scanned}</span></span>
            <span>BUY <span className="text-[#00E5FF]">{scanResult.buy_count}</span></span>
            <span>SELL <span className="text-[#FF1744]">{scanResult.sell_count}</span></span>
            <span>HOLD <span className="text-[#FFD740]">{scanResult.hold_count}</span></span>
            <span>{scanResult.scan_time_seconds}s</span>
          </div>

          <div className="flex gap-1 ml-4">
            {(['ALL', 'BUY', 'SELL', 'HOLD'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setSignalFilter(f)}
                className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                  signalFilter === f
                    ? f === 'BUY'
                      ? 'bg-[#00E5FF20] text-[#00E5FF] border border-[#00E5FF40]'
                      : f === 'SELL'
                      ? 'bg-[#FF174420] text-[#FF1744] border border-[#FF174440]'
                      : f === 'HOLD'
                      ? 'bg-[#FFD74020] text-[#FFD740] border border-[#FFD74040]'
                      : 'bg-[#9C27B020] text-[#9C27B0] border border-[#9C27B040]'
                    : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex gap-1 ml-auto">
            {([
              { key: 'score' as SortKey, label: 'Score' },
              { key: 'rr' as SortKey, label: 'R:R' },
              { key: 'change' as SortKey, label: 'Change' },
              { key: 'ticker' as SortKey, label: 'Ticker' },
            ]).map((s) => (
              <button
                key={s.key}
                onClick={() => setSortBy(s.key)}
                className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                  sortBy === s.key
                    ? 'bg-[#9C27B015] text-[#9C27B0]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Loading */}
        {loading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3">
            <div
              className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{
                borderImage: 'linear-gradient(135deg, #9C27B0, #2196F3, #4CAF50, #FFEB3B, #F44336) 1',
                borderTopColor: 'transparent',
              }}
            />
            <span className="text-[10px] font-mono text-[var(--text-muted)] tracking-widest">
              RUNNING LOG-REGRESSION ANALYSIS...
            </span>
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2">
            <span className="text-[#FF1744] text-xs font-mono">{error}</span>
            <button onClick={() => runScan()} className="text-[10px] font-mono text-[#9C27B0] hover:underline">
              Retry
            </button>
          </div>
        )}

        {/* Empty state */}
        {!scanResult && !loading && !error && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
            <div className="text-4xl opacity-30">{'\uD83C\uDF08'}</div>
            <div>
              <h2
                className="text-sm font-bold tracking-wider mb-1"
                style={{
                  background: 'linear-gradient(90deg, #9C27B0, #2196F3, #4CAF50, #FFEB3B, #F44336)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                }}
              >
                RAINBOW REGRESSION SCANNER
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] max-w-lg">
                Power-law log-regression with 10 sigma-based bands.
                Scores 0 (deep value) to 100 (max bubble) with swing trade levels.
              </p>
            </div>
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => quickAdd(DOW30)}
                className="px-4 py-1.5 text-[10px] font-bold rounded transition-all"
                style={{
                  background: 'linear-gradient(135deg, rgba(156,39,176,0.2), rgba(33,150,243,0.2))',
                  color: '#9C27B0',
                  border: '1px solid rgba(156,39,176,0.4)',
                }}
              >
                SCAN DOW 30
              </button>
              <button
                onClick={() => quickAdd(NDX_TOP)}
                className="px-4 py-1.5 text-[10px] font-bold rounded transition-all"
                style={{
                  background: 'linear-gradient(135deg, rgba(33,150,243,0.2), rgba(76,175,80,0.2))',
                  color: '#2196F3',
                  border: '1px solid rgba(33,150,243,0.4)',
                }}
              >
                SCAN NDX 30
              </button>
            </div>
          </div>
        )}

        {/* Results: Table (left) + Charts (right) */}
        {scanResult && !loading && (
          <>
            {/* Left: Ticker table */}
            <div className="w-[420px] min-w-[420px] border-r border-[var(--border-dim)] overflow-y-auto">
              <table className="w-full text-[11px] font-mono">
                <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                  <tr className="text-[9px] text-[var(--text-muted)] uppercase tracking-wider border-b border-[var(--border-dim)]">
                    <th className="px-2 py-2 text-left w-8">#</th>
                    <th className="px-2 py-2 text-left">Ticker</th>
                    <th className="px-2 py-2 text-center">Signal</th>
                    <th className="px-2 py-2 text-center">Score</th>
                    <th className="px-2 py-2 text-left">Zone</th>
                    <th className="px-2 py-2 text-right">R:R</th>
                    <th className="px-2 py-2 text-right">Chg%</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredResults.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-[var(--text-muted)] text-xs">
                        No {signalFilter !== 'ALL' ? signalFilter + ' ' : ''}signals found
                      </td>
                    </tr>
                  ) : (
                    filteredResults.map((r, idx) => {
                      const zoneIdx = Math.min(Math.floor(r.score / 10), 9);
                      return (
                        <tr
                          key={r.ticker}
                          onClick={() => {
                            setSelectedTicker(r.ticker);
                            setActiveTicker(r.ticker);
                          }}
                          className={`border-b border-[var(--border-dim)] cursor-pointer transition-all duration-150 ${
                            selectedTicker === r.ticker
                              ? 'bg-[#9C27B008] border-l-2 border-l-[#9C27B0]'
                              : 'hover:bg-[var(--hover-overlay)]'
                          }`}
                        >
                          <td className="px-2 py-1.5 text-[var(--text-faint)]">{idx + 1}</td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[var(--text-primary)] font-bold">{r.ticker}</span>
                              <span className="text-[9px] text-[var(--text-muted)]">
                                ${r.price.toFixed(2)}
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <SignalBadge signal={r.signal} />
                          </td>
                          <td className="px-2 py-1.5">
                            <ScoreGauge score={r.score} zone={r.zone} zoneColor={ZONE_COLORS[zoneIdx]} />
                          </td>
                          <td className="px-2 py-1.5">
                            <span className="text-[9px] font-mono" style={{ color: ZONE_COLORS[zoneIdx] }}>
                              {r.zone}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <span
                              className="text-[10px] font-mono"
                              style={{
                                color: r.risk_reward >= 2 ? '#00E5FF' : r.risk_reward >= 1 ? '#FFD740' : '#FF1744',
                              }}
                            >
                              {r.risk_reward.toFixed(1)}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <span
                              className="text-[10px]"
                              style={{
                                color: r.change_pct > 0 ? '#00e5a0' : r.change_pct < 0 ? '#ff3b5c' : 'var(--text-muted)',
                              }}
                            >
                              {r.change_pct > 0 ? '+' : ''}{r.change_pct.toFixed(2)}%
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Right: Charts + Detail */}
            <div className="flex-1 flex overflow-hidden">
              {selectedTicker && detailData ? (
                <>
                  {/* Charts area */}
                  <div className="flex-1 flex flex-col overflow-hidden">
                    {/* Rainbow band chart (top ~65%) */}
                    <div className="flex-[65] min-h-0 p-2 border-b border-[var(--border-dim)]">
                      <div className="h-full bg-[var(--bg-surface)] rounded-lg overflow-hidden flex flex-col">
                        <div className="px-3 py-1 border-b border-[var(--border-dim)] flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold tracking-wider" style={{ color: ZONE_COLORS[Math.min(Math.floor(detailData.score / 10), 9)] }}>
                              {detailData.ticker}
                            </span>
                            <span className="text-[9px] text-[var(--text-muted)] font-mono">
                              ${detailData.price.toFixed(2)}
                            </span>
                            <SignalBadge signal={detailData.signal} />
                          </div>
                          <div className="flex items-center gap-2 text-[8px] font-mono text-[var(--text-faint)]">
                            {ZONE_COLORS.slice(0, 5).map((c, i) => (
                              <span key={i} className="flex items-center gap-0.5">
                                <span className="w-2 h-0.5 rounded inline-block" style={{ backgroundColor: c }} />
                                <span>{ZONE_LABELS[i]}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="flex-1 min-h-0 p-1">
                          {detailData.chart ? (
                            <RainbowBandChart data={detailData.chart} />
                          ) : detailLoading ? (
                            <div className="flex items-center justify-center h-full text-[var(--text-muted)] text-xs">Loading chart...</div>
                          ) : (
                            <div className="flex items-center justify-center h-full text-[var(--text-muted)] text-xs">No chart data</div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Score history chart (bottom ~35%) */}
                    <div className="flex-[35] min-h-0 p-2">
                      <div className="h-full bg-[var(--bg-surface)] rounded-lg overflow-hidden flex flex-col">
                        <div className="px-3 py-1 border-b border-[var(--border-dim)] flex items-center justify-between">
                          <span className="text-[9px] font-bold text-[#d946ef] tracking-wider">
                            RAINBOW SCORE (0-100)
                          </span>
                          <div className="flex items-center gap-2 text-[8px] font-mono">
                            <span className="text-[#00E5FF]">&le;25 BUY</span>
                            <span className="text-[#FFD740]">25-75 HOLD</span>
                            <span className="text-[#FF1744]">&ge;75 SELL</span>
                          </div>
                        </div>
                        <div className="flex-1 min-h-0 p-1">
                          {detailData.chart ? (
                            <ScoreHistoryChart data={detailData.chart} />
                          ) : (
                            <div className="flex items-center justify-center h-full text-[var(--text-muted)] text-xs">Loading...</div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right sidebar: Swing panel */}
                  <div className="w-[220px] min-w-[220px] border-l border-[var(--border-dim)] p-3 overflow-y-auto">
                    <SwingPanel data={detailData} />
                  </div>
                </>
              ) : detailLoading ? (
                <div className="flex-1 flex items-center justify-center">
                  <div
                    className="w-5 h-5 border-2 rounded-full animate-spin"
                    style={{ borderColor: '#9C27B0', borderTopColor: 'transparent' }}
                  />
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-[var(--text-muted)] text-xs font-mono">
                  Select a ticker to view Rainbow chart
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Status bar */}
      <div className="px-4 py-1 border-t border-[var(--border-dim)] flex items-center justify-between text-[9px] font-mono text-[var(--text-faint)]">
        <span>
          RAINBOW | Power-law log-regression | 10 sigma bands | Score 0 (deep value) → 100 (max bubble) | Swing: 15d–1mo
        </span>
        {scanResult && (
          <span>
            {filteredResults.length} results | {scanResult.scan_time_seconds}s
          </span>
        )}
      </div>
    </div>
  );
}
