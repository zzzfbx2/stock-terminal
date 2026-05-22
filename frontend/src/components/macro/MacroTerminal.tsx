'use client';

import { useEffect, useRef, useState } from 'react';
import {
  createChart,
  LineSeries,
  HistogramSeries,
  type IChartApi,
  ColorType,
  LineStyle,
} from 'lightweight-charts';
import { api, type MacroDashboard } from '@/lib/api';

// ─── Chart Helpers ──────────────────────────────────────────────

const CHART_OPTS = {
  layout: {
    background: { type: ColorType.Solid as const, color: 'transparent' },
    textColor: '#8888a0',
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: 10,
  },
  grid: {
    vertLines: { color: '#1e1e2e40' },
    horzLines: { color: '#1e1e2e40' },
  },
  rightPriceScale: {
    borderColor: '#1e1e2e',
    scaleMargins: { top: 0.08, bottom: 0.08 },
  },
  timeScale: { borderColor: '#1e1e2e', timeVisible: false },
  handleScroll: { vertTouchDrag: false },
  crosshair: {
    vertLine: { color: '#f59e0b40', style: LineStyle.Dashed },
    horzLine: { color: '#f59e0b40', style: LineStyle.Dashed },
  },
};

function removeWatermark(container: HTMLDivElement) {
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
  return observer;
}

// ─── Yield Curve Chart (snapshot, not time-based) ───────────────

function YieldCurveChart({ data }: { data: MacroDashboard['yield_curve'] }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!ref.current || !data.length) return;
    if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }

    const chart = createChart(ref.current, {
      ...CHART_OPTS,
      timeScale: { ...CHART_OPTS.timeScale, tickMarkFormatter: (t: number) => data[t]?.maturity || '' },
    });
    chartRef.current = chart;
    const obs = removeWatermark(ref.current);

    const series = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 3,
      lastValueVisible: true,
      priceLineVisible: false,
      crosshairMarkerRadius: 4,
      crosshairMarkerBorderColor: '#f59e0b',
      crosshairMarkerBackgroundColor: '#f59e0b',
    });

    series.setData(data.map((d, i) => ({
      time: i as unknown as string,
      value: d.yield_pct,
    })));

    chart.timeScale().fitContent();

    const resize = () => { if (ref.current) chart.applyOptions({ width: ref.current.clientWidth }); };
    window.addEventListener('resize', resize);
    return () => { obs.disconnect(); window.removeEventListener('resize', resize); chart.remove(); chartRef.current = null; };
  }, [data]);

  return <div ref={ref} className="w-full h-full" />;
}

// ─── Yield History Chart (10Y vs 2Y over time) ─────────────────

function YieldHistoryChart({ data }: { data: MacroDashboard['yield_history'] }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!ref.current || !data.length) return;
    if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }

    const chart = createChart(ref.current, CHART_OPTS);
    chartRef.current = chart;
    const obs = removeWatermark(ref.current);

    // 10Y line
    const s10 = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 2,
      lastValueVisible: true,
      priceLineVisible: false,
      title: '10Y',
    });
    s10.setData(data.map((d) => ({ time: d.date, value: d.yield_10y })));

    // 2Y line
    const s2 = chart.addSeries(LineSeries, {
      color: '#00e5ff',
      lineWidth: 2,
      lastValueVisible: true,
      priceLineVisible: false,
      title: '2Y',
    });
    s2.setData(data.map((d) => ({ time: d.date, value: d.yield_2y })));

    // Spread as histogram
    const sSpread = chart.addSeries(HistogramSeries, {
      priceScaleId: 'spread',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    sSpread.setData(data.map((d) => ({
      time: d.date,
      value: d.spread,
      color: d.spread >= 0 ? '#00e5a040' : '#ff3b5c40',
    })));
    chart.priceScale('spread').applyOptions({
      scaleMargins: { top: 0.7, bottom: 0 },
    });

    chart.timeScale().fitContent();

    const resize = () => { if (ref.current) chart.applyOptions({ width: ref.current.clientWidth }); };
    window.addEventListener('resize', resize);
    return () => { obs.disconnect(); window.removeEventListener('resize', resize); chart.remove(); chartRef.current = null; };
  }, [data]);

  return <div ref={ref} className="w-full h-full" />;
}

// ─── Inflation Chart ────────────────────────────────────────────

function InflationChart({ data }: { data: MacroDashboard['inflation_history'] }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!ref.current || !data.length) return;
    if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }

    const chart = createChart(ref.current, CHART_OPTS);
    chartRef.current = chart;
    const obs = removeWatermark(ref.current);

    // CPI YoY
    const cpiData = data.filter((d) => d.cpi_yoy != null);
    if (cpiData.length > 0) {
      const s = chart.addSeries(LineSeries, {
        color: '#ff3b5c',
        lineWidth: 2,
        lastValueVisible: true,
        priceLineVisible: false,
        title: 'CPI YoY',
      });
      s.setData(cpiData.map((d) => ({ time: d.date, value: d.cpi_yoy! })));

      // 2% target line
      const target = chart.addSeries(LineSeries, {
        color: '#00e5a060',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
      });
      target.setData([
        { time: cpiData[0].date, value: 2.0 },
        { time: cpiData[cpiData.length - 1].date, value: 2.0 },
      ]);
    }

    chart.timeScale().fitContent();

    const resize = () => { if (ref.current) chart.applyOptions({ width: ref.current.clientWidth }); };
    window.addEventListener('resize', resize);
    return () => { obs.disconnect(); window.removeEventListener('resize', resize); chart.remove(); chartRef.current = null; };
  }, [data]);

  return <div ref={ref} className="w-full h-full" />;
}

// ─── Regime colors ──────────────────────────────────────────────

const REGIME_STYLE: Record<string, { color: string; bg: string; border: string }> = {
  'RISK-ON':  { color: '#00e5a0', bg: '#00e5a010', border: '#00e5a030' },
  'RISK-OFF': { color: '#ff3b5c', bg: '#ff3b5c10', border: '#ff3b5c30' },
  'CAUTIOUS': { color: '#ffb347', bg: '#ffb34710', border: '#ffb34730' },
  'NEUTRAL':  { color: '#8888a0', bg: '#8888a010', border: '#8888a030' },
};

const CURVE_SHAPE_STYLE: Record<string, { color: string; label: string }> = {
  INVERTED: { color: '#ff3b5c', label: 'Inverted' },
  FLAT:     { color: '#ffb347', label: 'Flat' },
  NORMAL:   { color: '#00e5a0', label: 'Normal' },
  STEEP:    { color: '#4d7cff', label: 'Steep' },
};

// ─── Main Component ─────────────────────────────────────────────

export default function MacroTerminal() {
  const [data, setData] = useState<MacroDashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const d = await api.getMacroDashboard();
        if (!cancelled) setData(d);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load macro data');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  const regime = data?.regime;
  const rs = regime ? REGIME_STYLE[regime.regime] || REGIME_STYLE.NEUTRAL : REGIME_STYLE.NEUTRAL;
  const cs = data ? CURVE_SHAPE_STYLE[data.curve_shape] || CURVE_SHAPE_STYLE.NORMAL : CURVE_SHAPE_STYLE.NORMAL;

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#f59e0b]" style={{ boxShadow: '0 0 8px #f59e0b' }} />
          <span className="text-[#f59e0b] font-mono font-bold text-sm tracking-widest" style={{ textShadow: '0 0 10px rgba(245,158,11,0.3)' }}>
            MACRO REGIME
          </span>
        </div>
        {loading && (
          <div className="flex items-center gap-2 ml-4">
            <div className="w-2 h-2 rounded-full bg-[#f59e0b] animate-pulse" style={{ boxShadow: '0 0 6px #f59e0b' }} />
            <span className="text-[10px] font-mono text-[#f59e0b] tracking-wider">LOADING...</span>
          </div>
        )}
        {error && <span className="text-[10px] font-mono text-[#ff3b5c] ml-4">{error}</span>}
      </div>

      {/* Main content */}
      {!data && !loading && !error && (
        <div className="flex-1 flex items-center justify-center">
          <span className="text-[11px] font-mono text-[var(--text-muted)]">Loading macro data...</span>
        </div>
      )}

      {loading && !data && (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-[#f59e0b] border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {data && (
        <div className="flex-1 grid grid-cols-12 gap-3 p-3 min-h-0">
          {/* Left: Regime + Metrics */}
          <div className="col-span-3 flex flex-col gap-3 overflow-y-auto">
            {/* Regime Card */}
            <div
              className="p-4 rounded-lg border"
              style={{ backgroundColor: rs.bg, borderColor: rs.border, boxShadow: `0 0 20px ${rs.color}10` }}
            >
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">REGIME</span>
              <span className="text-2xl font-mono font-bold block mb-1" style={{ color: rs.color, textShadow: `0 0 12px ${rs.color}40` }}>
                {regime?.regime || 'NEUTRAL'}
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">
                {regime?.regime === 'RISK-ON' && 'Steep curve + cooling inflation'}
                {regime?.regime === 'RISK-OFF' && 'Inverted yield curve'}
                {regime?.regime === 'CAUTIOUS' && 'Flat curve + rising inflation'}
                {regime?.regime === 'NEUTRAL' && 'Mixed signals'}
              </span>
            </div>

            {/* Curve Shape */}
            <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-dim)]">
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-1.5">CURVE SHAPE</span>
              <span className="text-lg font-mono font-bold" style={{ color: cs.color }}>
                {cs.label}
              </span>
            </div>

            {/* Key Metrics */}
            <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-dim)]">
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">KEY METRICS</span>
              <div className="flex flex-col gap-2">
                {[
                  {
                    label: '10Y-2Y Spread',
                    value: data.spread_10y_2y != null ? `${data.spread_10y_2y > 0 ? '+' : ''}${data.spread_10y_2y.toFixed(3)}%` : '—',
                    color: data.spread_10y_2y != null ? (data.spread_10y_2y < 0 ? '#ff3b5c' : '#00e5a0') : '#8888a0',
                  },
                  {
                    label: '10Y-3M Spread',
                    value: data.spread_10y_3m != null ? `${data.spread_10y_3m > 0 ? '+' : ''}${data.spread_10y_3m.toFixed(3)}%` : '—',
                    color: data.spread_10y_3m != null ? (data.spread_10y_3m < 0 ? '#ff3b5c' : '#00e5a0') : '#8888a0',
                  },
                  {
                    label: '10Y Yield',
                    value: regime?.yield_10y != null ? `${regime.yield_10y.toFixed(3)}%` : '—',
                    color: '#f59e0b',
                  },
                  {
                    label: '2Y Yield',
                    value: regime?.yield_2y != null ? `${regime.yield_2y.toFixed(3)}%` : '—',
                    color: '#00e5ff',
                  },
                  {
                    label: 'CPI Latest',
                    value: regime?.cpi_latest != null ? `${regime.cpi_latest.toFixed(2)}%` : '—',
                    color: '#ff3b5c',
                  },
                  {
                    label: 'CPI Trend (3mo)',
                    value: regime?.cpi_trend != null ? `${regime.cpi_trend > 0 ? '+' : ''}${regime.cpi_trend.toFixed(3)}%` : '—',
                    color: regime?.cpi_trend != null ? (regime.cpi_trend > 0 ? '#ff3b5c' : '#00e5a0') : '#8888a0',
                  },
                ].map((m) => (
                  <div key={m.label} className="flex items-center justify-between">
                    <span className="text-[9px] font-mono text-[var(--text-muted)]">{m.label}</span>
                    <span className="text-[11px] font-mono font-bold" style={{ color: m.color }}>{m.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Center: Charts */}
          <div className="col-span-6 flex flex-col gap-3 min-h-0">
            {/* Yield Curve */}
            <div className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg p-3 min-h-0" style={{ boxShadow: '0 0 20px rgba(245,158,11,0.04)' }}>
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
                YIELD CURVE
                <span className="ml-2 text-[#f59e0b]">{data.yield_curve.length > 0 ? data.yield_curve.map(d => `${d.maturity}: ${d.yield_pct}%`).join(' | ') : ''}</span>
              </span>
              <div className="h-[calc(100%-24px)]">
                <YieldCurveChart data={data.yield_curve} />
              </div>
            </div>

            {/* Yield History */}
            <div className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg p-3 min-h-0" style={{ boxShadow: '0 0 20px rgba(245,158,11,0.04)' }}>
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
                YIELD HISTORY
                <span className="ml-2 text-[#f59e0b]">10Y</span>
                <span className="ml-2 text-[#00e5ff]">2Y</span>
                <span className="ml-2 text-[var(--text-faint)]">spread</span>
              </span>
              <div className="h-[calc(100%-24px)]">
                <YieldHistoryChart data={data.yield_history} />
              </div>
            </div>
          </div>

          {/* Right: Inflation */}
          <div className="col-span-3 flex flex-col gap-3 min-h-0">
            <div className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg p-3 min-h-0" style={{ boxShadow: '0 0 20px rgba(245,158,11,0.04)' }}>
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
                INFLATION TREND
                <span className="ml-2 text-[#ff3b5c]">CPI YoY</span>
                <span className="ml-2 text-[#00e5a060]">2% target</span>
              </span>
              <div className="h-[calc(100%-24px)]">
                <InflationChart data={data.inflation_history} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Status Bar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)] shrink-0">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          MACRO REGIME &nbsp;|&nbsp; TREASURY YIELDS &nbsp;|&nbsp; INFLATION
        </span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {data ? `${data.yield_history.length} yield points \u2022 ${data.inflation_history.length} CPI points` : 'Loading...'}
        </span>
      </div>
    </div>
  );
}
