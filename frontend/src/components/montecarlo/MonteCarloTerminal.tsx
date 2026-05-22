'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { api, type MonteCarloResponse, type MCCone } from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  createChart,
  LineSeries,
  HistogramSeries,
  ColorType,
  LineStyle,
  type IChartApi,
} from 'lightweight-charts';

// ── Probability Cone Chart ──────────────────────────────────────

function ProbabilityConeChart({ data }: { data: MonteCarloResponse }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || !data) return;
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
        vertLines: { color: 'rgba(30,30,46,0.15)' },
        horzLines: { color: 'rgba(30,30,46,0.15)' },
      },
      rightPriceScale: {
        borderColor: '#1e1e2e',
        scaleMargins: { top: 0.05, bottom: 0.05 },
      },
      timeScale: { borderColor: '#1e1e2e', timeVisible: false },
      crosshair: {
        vertLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed },
      },
    });
    chartRef.current = chart;

    const histDates = data.history.dates;
    const futureDates = data.forward_dates;
    const lastHistDate = histDates[histDates.length - 1];

    // 1. Historical price line
    const histSeries = chart.addSeries(LineSeries, {
      color: '#e2e2e8',
      lineWidth: 2,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    histSeries.setData(
      histDates.map((d, i) => ({ time: d, value: data.history.prices[i] }))
    );

    // 2. Probability cone bands
    const CONE_BANDS: { lower: keyof MCCone; upper: keyof MCCone; opacity: number }[] = [
      { lower: 'p5', upper: 'p95', opacity: 0.08 },
      { lower: 'p10', upper: 'p90', opacity: 0.14 },
      { lower: 'p25', upper: 'p75', opacity: 0.22 },
    ];

    for (const band of CONE_BANDS) {
      const lowerData = data.cone[band.lower];
      const upperData = data.cone[band.upper];
      const lineColor = `rgba(77, 124, 255, ${band.opacity * 3})`;

      // Upper boundary
      const upperSeries = chart.addSeries(LineSeries, {
        color: lineColor,
        lineWidth: 1,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
      });
      upperSeries.setData([
        { time: lastHistDate, value: data.current_price },
        ...futureDates.map((d, i) => ({ time: d, value: upperData[i + 1] })),
      ]);

      // Lower boundary
      const lowerSeries = chart.addSeries(LineSeries, {
        color: lineColor,
        lineWidth: 1,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
      });
      lowerSeries.setData([
        { time: lastHistDate, value: data.current_price },
        ...futureDates.map((d, i) => ({ time: d, value: lowerData[i + 1] })),
      ]);
    }

    // 3. Median path (p50) — dashed cyan
    const medianSeries = chart.addSeries(LineSeries, {
      color: '#00e5ff',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      lastValueVisible: true,
      priceLineVisible: false,
    });
    medianSeries.setData([
      { time: lastHistDate, value: data.current_price },
      ...futureDates.map((d, i) => ({ time: d, value: data.cone.p50[i + 1] })),
    ]);

    // 4. Sample paths (thin, semi-transparent)
    const sampleCount = Math.min(50, data.sample_paths.length);
    for (let s = 0; s < sampleCount; s++) {
      const path = data.sample_paths[s];
      const pathSeries = chart.addSeries(LineSeries, {
        color: 'rgba(77, 124, 255, 0.04)',
        lineWidth: 1,
        lastValueVisible: false,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
      });
      pathSeries.setData([
        { time: lastHistDate, value: path[0] },
        ...futureDates.map((d, i) => ({ time: d, value: path[i + 1] })),
      ]);
    }

    // 5. Target price line
    if (data.target_analysis) {
      const tp = data.target_analysis.target_price;
      histSeries.createPriceLine({
        price: tp,
        color: '#d946ef',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Target $${tp.toFixed(2)}`,
      });
    }

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [data]);

  return <div ref={containerRef} className="w-full h-full min-h-[200px]" />;
}

// ── Distribution Histogram ──────────────────────────────────────

function DistributionHistogram({ data }: { data: MonteCarloResponse }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || !data) return;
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
        vertLines: { color: 'rgba(30,30,46,0.08)' },
        horzLines: { color: 'rgba(30,30,46,0.08)' },
      },
      rightPriceScale: { borderColor: '#1e1e2e' },
      timeScale: {
        borderColor: '#1e1e2e',
        visible: false,
      },
      crosshair: {
        vertLine: { color: 'rgba(255,255,255,0.08)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(255,255,255,0.08)', style: LineStyle.Dashed },
      },
    });
    chartRef.current = chart;

    const bins = data.distribution.histogram;
    const histSeries = chart.addSeries(HistogramSeries, {
      priceLineVisible: false,
      lastValueVisible: false,
    });

    const baseDate = new Date('2020-01-01');
    histSeries.setData(
      bins.map((bin, i) => {
        const d = new Date(baseDate);
        d.setDate(d.getDate() + i);
        const isCurrentBin =
          bin.price_low <= data.current_price && bin.price_high >= data.current_price;
        return {
          time: d.toISOString().split('T')[0],
          value: bin.count,
          color: isCurrentBin
            ? '#00e5a0'
            : bin.price_high < data.current_price
              ? 'rgba(255, 59, 92, 0.5)'
              : 'rgba(77, 124, 255, 0.5)',
        };
      })
    );

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [data]);

  return <div ref={containerRef} className="w-full h-full min-h-[150px]" />;
}

// ── Probability Gauge (SVG Arc) ─────────────────────────────────

function ProbabilityGauge({ probability, label }: { probability: number; label: string }) {
  const pct = Math.max(0, Math.min(100, probability * 100));
  const size = 120;
  const radius = size / 2 - 14;
  const cx = size / 2;
  const cy = size / 2;

  const startAngle = -135;
  const endAngle = startAngle + (pct / 100) * 270;
  const bgEnd = startAngle + 270;

  const polarToCartesian = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };

  const describeArc = (start: number, end: number) => {
    const s = polarToCartesian(start);
    const e = polarToCartesian(end);
    const largeArc = end - start > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${largeArc} 1 ${e.x} ${e.y}`;
  };

  const color =
    pct >= 70 ? '#00e5a0' : pct >= 40 ? '#ffb347' : '#ff3b5c';

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size * 0.65} viewBox={`0 0 ${size} ${size * 0.7}`}>
        <path
          d={describeArc(startAngle, bgEnd)}
          fill="none"
          stroke="#1e1e2e"
          strokeWidth="7"
          strokeLinecap="round"
        />
        {pct > 0 && (
          <path
            d={describeArc(startAngle, endAngle)}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 6px ${color})` }}
          />
        )}
      </svg>
      <span
        className="text-2xl font-bold font-mono -mt-2"
        style={{ color, textShadow: `0 0 10px ${color}40` }}
      >
        {pct.toFixed(1)}%
      </span>
      <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mt-1 text-center">
        {label}
      </span>
    </div>
  );
}

// ── Risk Card ───────────────────────────────────────────────────

function RiskCard({
  risk,
  positionValue,
}: {
  risk: MonteCarloResponse['risk_metrics'];
  positionValue: number;
}) {
  const metrics = [
    { label: 'VaR (95%)', pct: risk.var_95_pct, dollar: risk.var_95_dollar },
    { label: 'CVaR (95%)', pct: risk.cvar_95_pct, dollar: risk.cvar_95_dollar },
    { label: 'VaR (99%)', pct: risk.var_99_pct, dollar: risk.var_99_dollar },
    { label: 'CVaR (99%)', pct: risk.cvar_99_pct, dollar: risk.cvar_99_dollar },
  ];

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">
          VALUE AT RISK &mdash; ${positionValue.toLocaleString()} POSITION
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {metrics.map((m) => (
          <div key={m.label} className="flex flex-col">
            <span className="text-[8px] font-mono text-[var(--text-muted)]">{m.label}</span>
            <span
              className="text-sm font-mono font-bold text-[#ff3b5c]"
              style={{ textShadow: '0 0 6px #ff3b5c40' }}
            >
              -{m.pct.toFixed(1)}%
            </span>
            <span className="text-[9px] font-mono text-[#ff3b5c80]">
              -${m.dollar.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Stats Table ─────────────────────────────────────────────────

function StatsTable({ data }: { data: MonteCarloResponse }) {
  const d = data.distribution;
  const rows: { label: string; value: string; color: string | null }[] = [
    {
      label: 'Mean Return',
      value: `${d.mean_return_pct > 0 ? '+' : ''}${d.mean_return_pct.toFixed(2)}%`,
      color: d.mean_return_pct > 0 ? '#00e5a0' : '#ff3b5c',
    },
    {
      label: 'Median Return',
      value: `${d.median_return_pct > 0 ? '+' : ''}${d.median_return_pct.toFixed(2)}%`,
      color: d.median_return_pct > 0 ? '#00e5a0' : '#ff3b5c',
    },
    { label: 'Std Dev', value: `$${d.std_price.toFixed(2)}`, color: null },
    { label: 'Skewness', value: d.skewness.toFixed(3), color: null },
    { label: 'Kurtosis', value: d.kurtosis.toFixed(3), color: null },
    { label: 'Min', value: `$${d.min_price.toFixed(2)}`, color: null },
    { label: 'Max', value: `$${d.max_price.toFixed(2)}`, color: null },
    { label: 'P5 / P95', value: `$${d.p5.toFixed(2)} / $${d.p95.toFixed(2)}`, color: null },
    { label: 'P25 / P75', value: `$${d.p25.toFixed(2)} / $${d.p75.toFixed(2)}`, color: null },
    { label: 'Median Price', value: `$${d.median_price.toFixed(2)}`, color: null },
  ];

  return (
    <div className="grid grid-cols-5 gap-x-6 gap-y-1.5">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-2">
          <span className="text-[9px] font-mono text-[var(--text-muted)] whitespace-nowrap">
            {row.label}
          </span>
          <span
            className="text-[10px] font-mono font-bold whitespace-nowrap"
            style={{ color: row.color || '#8888a0' }}
          >
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

// ── Main Terminal Component ─────────────────────────────────────

export default function MonteCarloTerminal() {
  const { activeTicker } = useStore();

  const [results, setResults] = useState<MonteCarloResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [holdingDays, setHoldingDays] = useState(30);
  const [nSims, setNSims] = useState(10000);
  const [targetPrice, setTargetPrice] = useState<string>('');
  const [positionValue, setPositionValue] = useState(10000);
  const [model, setModel] = useState<'gbm' | 'jump_diffusion'>('gbm');
  const [driftMode, setDriftMode] = useState<'historical' | 'risk_free'>('historical');

  const runSimulation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.runMonteCarlo({
        ticker: activeTicker,
        holding_days: holdingDays,
        n_sims: nSims,
        target_price: targetPrice ? parseFloat(targetPrice) : null,
        position_value: positionValue,
        model,
        drift_mode: driftMode,
      });
      setResults(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Simulation failed');
    } finally {
      setLoading(false);
    }
  }, [activeTicker, holdingDays, nSims, targetPrice, positionValue, model, driftMode]);

  // Auto-run on ticker change if we already have results
  useEffect(() => {
    if (results && results.ticker !== activeTicker) {
      setResults(null);
    }
  }, [activeTicker, results]);

  const inputClass =
    'w-full px-2 py-1.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#d946ef] focus:outline-none focus:shadow-[0_0_6px_rgba(217,70,239,0.15)] transition-all';
  const labelClass = 'text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-20 shrink-0';

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <div
            className="w-2 h-2 rounded-full bg-[#d946ef]"
            style={{ boxShadow: '0 0 8px #d946ef' }}
          />
          <span
            className="text-[#d946ef] font-mono font-bold text-sm tracking-widest"
            style={{ textShadow: '0 0 10px rgba(217,70,239,0.3)' }}
          >
            MONTE CARLO
          </span>
        </div>
        <div className="w-px h-4 bg-[var(--border-dim)]" />
        <span className="text-[#d946ef] font-mono text-sm font-bold">{activeTicker}</span>
        {results && (
          <>
            <div className="w-px h-4 bg-[var(--border-dim)]" />
            <span className="text-[10px] font-mono text-[var(--text-muted)]">
              {results.n_simulations.toLocaleString()} paths | {results.holding_days}d |{' '}
              {results.model === 'jump_diffusion' ? 'MERTON' : 'GBM'}
            </span>
          </>
        )}
        {loading && (
          <div className="ml-auto flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-[#d946ef] animate-pulse" />
            <span className="text-[10px] font-mono text-[#d946ef] tracking-wider">
              SIMULATING...
            </span>
          </div>
        )}
      </div>

      {/* Main content */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* LEFT: Controls */}
        <div className="w-[300px] flex flex-col bg-[var(--bg-primary)] border-r border-[var(--border-dim)] overflow-y-auto">
          <div className="px-4 py-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <label className={labelClass}>DAYS</label>
              <input
                type="number"
                value={holdingDays}
                onChange={(e) => setHoldingDays(Number(e.target.value))}
                min={5}
                max={252}
                className={inputClass}
              />
            </div>

            <div className="flex items-center gap-2">
              <label className={labelClass}>SIMS</label>
              <select
                value={nSims}
                onChange={(e) => setNSims(Number(e.target.value))}
                className={inputClass}
              >
                <option value={1000}>1,000</option>
                <option value={5000}>5,000</option>
                <option value={10000}>10,000</option>
                <option value={50000}>50,000</option>
                <option value={100000}>100,000</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label className={labelClass}>TARGET $</label>
              <input
                type="number"
                step="0.01"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                placeholder="optional"
                className={inputClass}
              />
            </div>

            <div className="flex items-center gap-2">
              <label className={labelClass}>POSITION $</label>
              <input
                type="number"
                value={positionValue}
                onChange={(e) => setPositionValue(Number(e.target.value))}
                className={inputClass}
              />
            </div>

            <div className="flex items-center gap-2">
              <label className={labelClass}>MODEL</label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value as 'gbm' | 'jump_diffusion')}
                className={inputClass}
              >
                <option value="gbm">GBM</option>
                <option value="jump_diffusion">Jump-Diffusion (Merton)</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label className={labelClass}>DRIFT</label>
              <select
                value={driftMode}
                onChange={(e) => setDriftMode(e.target.value as 'historical' | 'risk_free')}
                className={inputClass}
              >
                <option value="historical">Historical</option>
                <option value="risk_free">Risk-Free</option>
              </select>
            </div>

            <button
              onClick={runSimulation}
              disabled={loading}
              className={`w-full py-2.5 rounded-lg font-mono text-xs font-bold tracking-wider transition-all ${
                loading
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)] cursor-wait'
                  : 'bg-[#d946ef20] text-[#d946ef] border border-[#d946ef40] hover:bg-[#d946ef30] hover:shadow-[0_0_12px_rgba(217,70,239,0.15)]'
              }`}
            >
              {loading ? 'SIMULATING...' : 'RUN SIMULATION'}
            </button>
          </div>

          {/* Calibrated Parameters */}
          {results && (
            <div className="px-4 py-3 border-t border-[var(--border-dim)]">
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">
                CALIBRATED PARAMETERS
              </span>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">Drift (mu)</span>
                  <span className="text-[10px] font-mono text-[var(--text-primary)]">
                    {(results.parameters.mu * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">Vol (sigma)</span>
                  <span className="text-[10px] font-mono text-[var(--text-primary)]">
                    {(results.parameters.sigma * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">Skewness</span>
                  <span className="text-[10px] font-mono text-[var(--text-primary)]">
                    {results.parameters.skewness.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">Kurtosis</span>
                  <span className="text-[10px] font-mono text-[var(--text-primary)]">
                    {results.parameters.kurtosis.toFixed(2)}
                  </span>
                </div>
                {results.model === 'jump_diffusion' && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[9px] font-mono text-[var(--text-muted)]">
                        Jump Rate
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-primary)]">
                        {results.parameters.lambda_j.toFixed(1)}/yr
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[9px] font-mono text-[var(--text-muted)]">
                        Jump Size
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-primary)]">
                        {(results.parameters.mu_j * 100).toFixed(1)}%
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* VaR/CVaR */}
          {results && (
            <div className="px-4 py-3 border-t border-[var(--border-dim)]">
              <RiskCard risk={results.risk_metrics} positionValue={positionValue} />
            </div>
          )}
        </div>

        {/* RIGHT: Charts and results */}
        <div className="flex-1 flex flex-col p-3 min-w-0 gap-3">
          {results ? (
            <>
              {/* Probability Cone Chart */}
              <div
                className="flex-[3] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 min-h-0"
                style={{ boxShadow: '0 0 30px rgba(217, 70, 239, 0.04)' }}
              >
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">
                    PROBABILITY CONE
                  </span>
                  <div className="flex items-center gap-3 ml-auto">
                    <div className="flex items-center gap-1">
                      <div className="w-3 h-0.5 bg-[#e2e2e8]" />
                      <span className="text-[8px] font-mono text-[var(--text-muted)]">History</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <div className="w-3 h-0.5 bg-[#00e5ff]" style={{ borderTop: '1px dashed #00e5ff' }} />
                      <span className="text-[8px] font-mono text-[var(--text-muted)]">Median</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <div className="w-3 h-2 bg-[rgba(77,124,255,0.2)] rounded-sm" />
                      <span className="text-[8px] font-mono text-[var(--text-muted)]">P5-P95</span>
                    </div>
                  </div>
                </div>
                <div className="h-[calc(100%-24px)]">
                  <ProbabilityConeChart data={results} />
                </div>
              </div>

              {/* Target + Distribution */}
              <div className="flex-[2] flex gap-3 min-h-0">
                {/* Target Price Analysis */}
                <div className="w-[260px] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 flex flex-col items-center justify-center">
                  <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mb-2">
                    TARGET PROBABILITY
                  </span>
                  {results.target_analysis ? (
                    <>
                      <ProbabilityGauge
                        probability={results.target_analysis.probability}
                        label={`P(${results.target_analysis.direction === 'above' ? '>' : '<'} $${results.target_analysis.target_price.toFixed(2)})`}
                      />
                      <div className="mt-3 space-y-1 text-center">
                        <div className="text-[9px] font-mono text-[var(--text-muted)]">
                          At expiry:{' '}
                          <span className="text-[var(--text-primary)] font-bold">
                            {(results.target_analysis.probability_at_expiry * 100).toFixed(1)}%
                          </span>
                        </div>
                        {results.target_analysis.expected_first_hit_day != null && (
                          <div className="text-[9px] font-mono text-[var(--text-muted)]">
                            Avg first hit:{' '}
                            <span className="text-[var(--text-primary)] font-bold">
                              day {results.target_analysis.expected_first_hit_day}
                            </span>
                          </div>
                        )}
                        <div className="text-[9px] font-mono text-[var(--text-muted)]">
                          {results.target_analysis.paths_reaching.toLocaleString()} /{' '}
                          {results.target_analysis.total_paths.toLocaleString()} paths
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="text-center py-4">
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        Enter a target price
                        <br />
                        to see probability analysis
                      </span>
                    </div>
                  )}
                </div>

                {/* Distribution Histogram */}
                <div className="flex-1 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 min-h-0">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">
                      TERMINAL PRICE DISTRIBUTION
                    </span>
                    <div className="flex items-center gap-2 ml-auto">
                      <div className="flex items-center gap-1">
                        <div className="w-2 h-2 rounded-sm bg-[rgba(255,59,92,0.5)]" />
                        <span className="text-[8px] font-mono text-[var(--text-muted)]">Below</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <div className="w-2 h-2 rounded-sm bg-[#00e5a0]" />
                        <span className="text-[8px] font-mono text-[var(--text-muted)]">Current</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <div className="w-2 h-2 rounded-sm bg-[rgba(77,124,255,0.5)]" />
                        <span className="text-[8px] font-mono text-[var(--text-muted)]">Above</span>
                      </div>
                    </div>
                  </div>
                  <div className="h-[calc(100%-24px)]">
                    <DistributionHistogram data={results} />
                  </div>
                </div>
              </div>

              {/* Stats Table */}
              <div className="h-[80px] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 flex items-center">
                <StatsTable data={results} />
              </div>
            </>
          ) : (
            /* Empty state */
            <div className="flex-1 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] flex items-center justify-center">
              {loading ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-8 h-8 border-2 border-[#d946ef] border-t-transparent rounded-full animate-spin" />
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">
                    RUNNING {nSims.toLocaleString()} SIMULATIONS...
                  </span>
                </div>
              ) : error ? (
                <div className="text-center">
                  <span className="text-[11px] font-mono text-[#ff3b5c]">{error}</span>
                </div>
              ) : (
                <div className="text-center">
                  <div className="text-4xl mb-3 opacity-15">~</div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">
                    Configure parameters and click RUN SIMULATION
                  </span>
                  <div className="mt-2 text-[9px] font-mono text-[var(--text-faint)]">
                    GBM + Merton Jump-Diffusion | Variance Reduction | VaR/CVaR
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)]">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          MONTE CARLO | {model === 'jump_diffusion' ? 'MERTON' : 'GBM'} |{' '}
          {driftMode.toUpperCase()} DRIFT | {nSims.toLocaleString()} SIMS
        </span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {results
            ? `\u03BC=${(results.parameters.mu * 100).toFixed(1)}% \u03C3=${(results.parameters.sigma * 100).toFixed(1)}% | Median: $${results.distribution.median_price.toFixed(2)}`
            : 'Ready'}
        </span>
      </div>
    </div>
  );
}
