'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { api, type RegimeMCResponse, type MCCone } from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  createChart,
  LineSeries,
  HistogramSeries,
  ColorType,
  LineStyle,
  type IChartApi,
} from 'lightweight-charts';

const ACCENT = '#10b981'; // emerald
const ACCENT_BG = 'rgba(16, 185, 129, 0.08)';
const ACCENT_GLOW = 'rgba(16, 185, 129, 0.15)';

// ── Regime Badge ────────────────────────────────────────────────

function RegimeBadge({ regime }: { regime: string }) {
  const cfg: Record<string, { color: string; bg: string; label: string }> = {
    MEAN_REVERTING: { color: '#f59e0b', bg: 'rgba(245,158,11,0.12)', label: 'MEAN REVERTING' },
    TRENDING: { color: '#10b981', bg: 'rgba(16,185,129,0.12)', label: 'TRENDING' },
    RANDOM_WALK: { color: '#6366f1', bg: 'rgba(99,102,241,0.12)', label: 'RANDOM WALK' },
  };
  const c = cfg[regime] || cfg.RANDOM_WALK;
  return (
    <span
      className="px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider"
      style={{ color: c.color, backgroundColor: c.bg, textShadow: `0 0 8px ${c.color}40` }}
    >
      {c.label}
    </span>
  );
}

// ── Kernel Badge ────────────────────────────────────────────────

function KernelBadge({ kernel }: { kernel: string }) {
  const labels: Record<string, string> = {
    standard_gbm: 'GBM',
    ou_euler_maruyama: 'OU EULER-MARUYAMA',
    trending_gbm: 'TRENDING GBM',
    jump_diffusion: 'MERTON JUMP',
  };
  return (
    <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold tracking-wider bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
      {labels[kernel] || kernel.toUpperCase()}
    </span>
  );
}

// ── Probability Cone Chart ──────────────────────────────────────

function ConeChart({ data }: { data: RegimeMCResponse }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || !data) return;
    if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }

    const chart = createChart(containerRef.current, {
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8888a0', fontFamily: "'JetBrains Mono', monospace", fontSize: 10 },
      grid: { vertLines: { color: 'rgba(30,30,46,0.15)' }, horzLines: { color: 'rgba(30,30,46,0.15)' } },
      rightPriceScale: { borderColor: '#1e1e2e', scaleMargins: { top: 0.05, bottom: 0.05 } },
      timeScale: { borderColor: '#1e1e2e', timeVisible: false },
      crosshair: { vertLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed }, horzLine: { color: 'rgba(255,255,255,0.1)', style: LineStyle.Dashed } },
    });
    chartRef.current = chart;

    const histDates = data.history.dates;
    const futureDates = data.forward_dates;
    const lastHistDate = histDates[histDates.length - 1];

    const histSeries = chart.addSeries(LineSeries, { color: '#e2e2e8', lineWidth: 2, lastValueVisible: false, priceLineVisible: false });
    histSeries.setData(histDates.map((d, i) => ({ time: d, value: data.history.prices[i] })));

    const bands: { lower: keyof MCCone; upper: keyof MCCone; opacity: number }[] = [
      { lower: 'p5', upper: 'p95', opacity: 0.08 },
      { lower: 'p10', upper: 'p90', opacity: 0.14 },
      { lower: 'p25', upper: 'p75', opacity: 0.22 },
    ];

    for (const band of bands) {
      const lower = data.cone[band.lower];
      const upper = data.cone[band.upper];
      const lineColor = `rgba(16, 185, 129, ${band.opacity * 3})`;

      const uSeries = chart.addSeries(LineSeries, { color: lineColor, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      uSeries.setData([{ time: lastHistDate, value: data.current_price }, ...futureDates.map((d, i) => ({ time: d, value: upper[i + 1] }))]);

      const lSeries = chart.addSeries(LineSeries, { color: lineColor, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      lSeries.setData([{ time: lastHistDate, value: data.current_price }, ...futureDates.map((d, i) => ({ time: d, value: lower[i + 1] }))]);
    }

    const medianSeries = chart.addSeries(LineSeries, { color: '#00e5ff', lineWidth: 2, lineStyle: LineStyle.Dashed, lastValueVisible: true, priceLineVisible: false });
    medianSeries.setData([{ time: lastHistDate, value: data.current_price }, ...futureDates.map((d, i) => ({ time: d, value: data.cone.p50[i + 1] }))]);

    const sampleCount = Math.min(40, data.sample_paths.length);
    for (let s = 0; s < sampleCount; s++) {
      const path = data.sample_paths[s];
      const ps = chart.addSeries(LineSeries, { color: 'rgba(16, 185, 129, 0.04)', lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      ps.setData([{ time: lastHistDate, value: path[0] }, ...futureDates.map((d, i) => ({ time: d, value: path[i + 1] }))]);
    }

    if (data.target_analysis) {
      histSeries.createPriceLine({ price: data.target_analysis.target_price, color: '#f59e0b', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `Target $${data.target_analysis.target_price.toFixed(2)}` });
    }

    chart.timeScale().fitContent();
    const handleResize = () => { if (containerRef.current) chart.applyOptions({ width: containerRef.current.clientWidth }); };
    window.addEventListener('resize', handleResize);
    return () => { window.removeEventListener('resize', handleResize); chart.remove(); chartRef.current = null; };
  }, [data]);

  return <div ref={containerRef} className="w-full h-full min-h-[200px]" />;
}

// ── Distribution Histogram ──────────────────────────────────────

function DistHistogram({ data }: { data: RegimeMCResponse }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || !data) return;
    if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }

    const chart = createChart(containerRef.current, {
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8888a0', fontFamily: "'JetBrains Mono', monospace", fontSize: 10 },
      grid: { vertLines: { color: 'rgba(30,30,46,0.08)' }, horzLines: { color: 'rgba(30,30,46,0.08)' } },
      rightPriceScale: { borderColor: '#1e1e2e' },
      timeScale: { borderColor: '#1e1e2e', visible: false },
      crosshair: { vertLine: { color: 'rgba(255,255,255,0.08)', style: LineStyle.Dashed }, horzLine: { color: 'rgba(255,255,255,0.08)', style: LineStyle.Dashed } },
    });
    chartRef.current = chart;

    const bins = data.distribution.histogram;
    const histSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false });

    const baseDate = new Date('2020-01-01');
    histSeries.setData(bins.map((bin, i) => {
      const d = new Date(baseDate); d.setDate(d.getDate() + i);
      const isCurrent = bin.price_low <= data.current_price && bin.price_high >= data.current_price;
      return { time: d.toISOString().split('T')[0], value: bin.count, color: isCurrent ? '#10b981' : bin.price_high < data.current_price ? 'rgba(255,59,92,0.5)' : 'rgba(16,185,129,0.4)' };
    }));

    chart.timeScale().fitContent();
    const handleResize = () => { if (containerRef.current) chart.applyOptions({ width: containerRef.current.clientWidth }); };
    window.addEventListener('resize', handleResize);
    return () => { window.removeEventListener('resize', handleResize); chart.remove(); chartRef.current = null; };
  }, [data]);

  return <div ref={containerRef} className="w-full h-full min-h-[150px]" />;
}

// ── Probability Gauge ───────────────────────────────────────────

function ProbGauge({ pct, label }: { pct: number; label: string }) {
  const size = 110;
  const radius = size / 2 - 14;
  const cx = size / 2;
  const cy = size / 2;
  const startAngle = -135;
  const endAngle = startAngle + (pct / 100) * 270;
  const bgEnd = startAngle + 270;

  const polar = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };
  const arc = (start: number, end: number) => {
    const s = polar(start); const e = polar(end);
    return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${e.x} ${e.y}`;
  };
  const color = pct >= 60 ? '#10b981' : pct >= 40 ? '#ffb347' : '#ff3b5c';

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size * 0.65} viewBox={`0 0 ${size} ${size * 0.7}`}>
        <path d={arc(startAngle, bgEnd)} fill="none" stroke="#1e1e2e" strokeWidth="6" strokeLinecap="round" />
        {pct > 0 && <path d={arc(startAngle, endAngle)} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 6px ${color})` }} />}
      </svg>
      <span className="text-xl font-bold font-mono -mt-2" style={{ color, textShadow: `0 0 10px ${color}40` }}>{pct.toFixed(1)}%</span>
      <span className="text-[8px] font-mono text-[var(--text-muted)] tracking-wider mt-0.5 text-center">{label}</span>
    </div>
  );
}

// ── Main Terminal ───────────────────────────────────────────────

export default function RegimeMCTerminal() {
  const { activeTicker } = useStore();
  const [results, setResults] = useState<RegimeMCResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [holdingDays, setHoldingDays] = useState(30);
  const [nSims, setNSims] = useState(2000);
  const [targetPrice, setTargetPrice] = useState<string>('');
  const [positionValue, setPositionValue] = useState(10000);
  const [model, setModel] = useState<'regime_aware' | 'jump_diffusion'>('regime_aware');

  const runSim = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const data = await api.runRegimeMC({ ticker: activeTicker, holding_days: holdingDays, n_sims: nSims, target_price: targetPrice ? parseFloat(targetPrice) : null, position_value: positionValue, model });
      setResults(data);
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Simulation failed'); } finally { setLoading(false); }
  }, [activeTicker, holdingDays, nSims, targetPrice, positionValue, model]);

  useEffect(() => { if (results && results.ticker !== activeTicker) setResults(null); }, [activeTicker, results]);

  const inputClass = 'w-full px-2 py-1.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#10b981] focus:outline-none focus:shadow-[0_0_6px_rgba(16,185,129,0.15)] transition-all';
  const labelClass = 'text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-20 shrink-0';

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#10b981]" style={{ boxShadow: '0 0 8px #10b981' }} />
          <span className="text-[#10b981] font-mono font-bold text-sm tracking-widest" style={{ textShadow: '0 0 10px rgba(16,185,129,0.3)' }}>REGIME MC</span>
        </div>
        <div className="w-px h-4 bg-[var(--border-dim)]" />
        <span className="text-[#10b981] font-mono text-sm font-bold">{activeTicker}</span>
        {results && (
          <>
            <div className="w-px h-4 bg-[var(--border-dim)]" />
            <RegimeBadge regime={results.regime.regime} />
            <KernelBadge kernel={results.kernel_used} />
            <span className="text-[10px] font-mono text-[var(--text-muted)]">H={results.regime.hurst} | {results.n_simulations.toLocaleString()} paths</span>
          </>
        )}
        {loading && (
          <div className="ml-auto flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-[#10b981] animate-pulse" />
            <span className="text-[10px] font-mono text-[#10b981] tracking-wider">CLASSIFYING...</span>
          </div>
        )}
      </div>

      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* LEFT: Controls */}
        <div className="w-[300px] flex flex-col bg-[var(--bg-primary)] border-r border-[var(--border-dim)] overflow-y-auto">
          <div className="px-4 py-3 space-y-2.5">
            <div className="flex items-center gap-2"><label className={labelClass}>DAYS</label><input type="number" value={holdingDays} onChange={e => setHoldingDays(Number(e.target.value))} min={5} max={252} className={inputClass} /></div>
            <div className="flex items-center gap-2"><label className={labelClass}>SIMS</label><select value={nSims} onChange={e => setNSims(Number(e.target.value))} className={inputClass}><option value={500}>500</option><option value={1000}>1,000</option><option value={2000}>2,000</option><option value={5000}>5,000</option><option value={10000}>10,000</option></select></div>
            <div className="flex items-center gap-2"><label className={labelClass}>TARGET $</label><input type="number" step="0.01" value={targetPrice} onChange={e => setTargetPrice(e.target.value)} placeholder="optional" className={inputClass} /></div>
            <div className="flex items-center gap-2"><label className={labelClass}>POSITION $</label><input type="number" value={positionValue} onChange={e => setPositionValue(Number(e.target.value))} className={inputClass} /></div>
            <div className="flex items-center gap-2"><label className={labelClass}>MODEL</label><select value={model} onChange={e => setModel(e.target.value as 'regime_aware' | 'jump_diffusion')} className={inputClass}><option value="regime_aware">Regime-Aware (Auto)</option><option value="jump_diffusion">Jump-Diffusion</option></select></div>

            <button onClick={runSim} disabled={loading} className={`w-full py-2.5 rounded-lg font-mono text-xs font-bold tracking-wider transition-all ${loading ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)] cursor-wait' : 'bg-[#10b98120] text-[#10b981] border border-[#10b98140] hover:bg-[#10b98130] hover:shadow-[0_0_12px_rgba(16,185,129,0.15)]'}`}>
              {loading ? 'CLASSIFYING...' : 'RUN REGIME MC'}
            </button>
          </div>

          {/* Regime Details */}
          {results && (
            <div className="px-4 py-3 border-t border-[var(--border-dim)] space-y-3">
              <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">REGIME CLASSIFICATION</span>
              <div className="mt-2 space-y-1.5">
                {[
                  { label: 'Hurst', value: results.regime.hurst.toFixed(4) },
                  { label: 'OU Slope', value: results.regime.ou_slope.toFixed(6) },
                  { label: 'OU p-value', value: results.regime.ou_pvalue.toFixed(4) },
                  { label: 'Trend t-stat', value: results.regime.trend_tstat.toFixed(2) },
                  { label: 'Trend Dir', value: results.regime.trend_direction },
                ].map(r => (
                  <div key={r.label} className="flex justify-between">
                    <span className="text-[9px] font-mono text-[var(--text-muted)]">{r.label}</span>
                    <span className="text-[10px] font-mono text-[var(--text-primary)]">{r.value}</span>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-[var(--border-dim)]">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">VOLATILITY</span>
                <div className="mt-1 flex justify-between">
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">Ann. Vol</span>
                  <span className="text-[10px] font-mono text-[var(--text-primary)]">{(results.volatility.volatility * 100).toFixed(1)}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[9px] font-mono text-[var(--text-muted)]">Source</span>
                  <span className="text-[10px] font-mono text-[var(--text-primary)] uppercase">{results.volatility.source}</span>
                </div>
              </div>

              {/* Risk Metrics */}
              <div className="pt-2 border-t border-[var(--border-dim)]">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">RISK — ${positionValue.toLocaleString()}</span>
                <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
                  {[
                    { label: 'VaR 95%', value: results.risk_metrics.var_95_pct },
                    { label: 'CVaR 95%', value: results.risk_metrics.cvar_95_pct },
                    { label: 'Max DD Med', value: results.risk_metrics.max_drawdown_median_pct },
                    { label: 'Max DD P95', value: results.risk_metrics.max_drawdown_p95_pct },
                  ].map(m => (
                    <div key={m.label} className="flex flex-col">
                      <span className="text-[8px] font-mono text-[var(--text-muted)]">{m.label}</span>
                      <span className="text-xs font-mono font-bold text-[#ff3b5c]" style={{ textShadow: '0 0 6px #ff3b5c40' }}>-{m.value.toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: Charts */}
        <div className="flex-1 flex flex-col p-3 min-w-0 gap-3">
          {results ? (
            <>
              <div className="flex-[3] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 min-h-0" style={{ boxShadow: '0 0 30px rgba(16,185,129,0.04)' }}>
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">PROBABILITY CONE</span>
                  <div className="flex items-center gap-3 ml-auto">
                    <div className="flex items-center gap-1"><div className="w-3 h-0.5 bg-[#e2e2e8]" /><span className="text-[8px] font-mono text-[var(--text-muted)]">History</span></div>
                    <div className="flex items-center gap-1"><div className="w-3 h-0.5 bg-[#00e5ff]" /><span className="text-[8px] font-mono text-[var(--text-muted)]">Median</span></div>
                    <div className="flex items-center gap-1"><div className="w-3 h-2 rounded-sm" style={{ backgroundColor: 'rgba(16,185,129,0.2)' }} /><span className="text-[8px] font-mono text-[var(--text-muted)]">P5-P95</span></div>
                  </div>
                </div>
                <div className="h-[calc(100%-24px)]"><ConeChart data={results} /></div>
              </div>

              <div className="flex-[2] flex gap-3 min-h-0">
                {/* Probabilities */}
                <div className="w-[280px] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 flex flex-col">
                  <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mb-2">OUTCOME PROBABILITIES</span>
                  <div className="flex-1 flex flex-wrap items-center justify-center gap-2">
                    <ProbGauge pct={results.probabilities.prob_profit * 100} label="P(PROFIT)" />
                    <ProbGauge pct={results.probabilities.prob_up_5pct * 100} label="P(+5%)" />
                  </div>
                  {results.target_analysis && (
                    <div className="mt-2 pt-2 border-t border-[var(--border-dim)] text-center">
                      <span className="text-[9px] font-mono text-[var(--text-muted)]">Target ${results.target_analysis.target_price.toFixed(2)}: </span>
                      <span className="text-[10px] font-mono font-bold text-[#10b981]">{(results.target_analysis.prob_ever * 100).toFixed(1)}% ever</span>
                      <span className="text-[9px] font-mono text-[var(--text-muted)]"> | </span>
                      <span className="text-[10px] font-mono font-bold text-[#10b981]">{(results.target_analysis.prob_at_expiry * 100).toFixed(1)}% at expiry</span>
                    </div>
                  )}
                </div>

                {/* Distribution */}
                <div className="flex-1 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 min-h-0">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">TERMINAL DISTRIBUTION</span>
                  </div>
                  <div className="h-[calc(100%-24px)]"><DistHistogram data={results} /></div>
                </div>
              </div>

              {/* Stats row */}
              <div className="h-[70px] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 flex items-center">
                <div className="grid grid-cols-6 gap-x-6 w-full">
                  {[
                    { label: 'Mean Return', value: `${results.distribution.mean_return_pct > 0 ? '+' : ''}${results.distribution.mean_return_pct.toFixed(2)}%`, color: results.distribution.mean_return_pct > 0 ? '#10b981' : '#ff3b5c' },
                    { label: 'Median Price', value: `$${results.distribution.median_price.toFixed(2)}`, color: null },
                    { label: 'P5 / P95', value: `$${results.distribution.p5.toFixed(0)} / $${results.distribution.p95.toFixed(0)}`, color: null },
                    { label: 'Skewness', value: results.distribution.skewness.toFixed(3), color: null },
                    { label: 'Kurtosis', value: results.distribution.kurtosis.toFixed(3), color: null },
                    { label: 'Std Dev', value: `$${results.distribution.std_price.toFixed(2)}`, color: null },
                  ].map(r => (
                    <div key={r.label} className="flex items-center justify-between gap-2">
                      <span className="text-[9px] font-mono text-[var(--text-muted)] whitespace-nowrap">{r.label}</span>
                      <span className="text-[10px] font-mono font-bold whitespace-nowrap" style={{ color: r.color || '#8888a0' }}>{r.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] flex items-center justify-center">
              {loading ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-8 h-8 border-2 border-[#10b981] border-t-transparent rounded-full animate-spin" />
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">CLASSIFYING REGIME & SIMULATING...</span>
                </div>
              ) : error ? (
                <span className="text-[11px] font-mono text-[#ff3b5c]">{error}</span>
              ) : (
                <div className="text-center">
                  <div className="text-4xl mb-3 opacity-15">&psi;</div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">Configure parameters and click RUN REGIME MC</span>
                  <div className="mt-2 text-[9px] font-mono text-[var(--text-faint)]">Hurst + OU + Trend → Auto Kernel Selection | Cornish-Fisher Fat Tails</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)]">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">REGIME MC | {model === 'jump_diffusion' ? 'MERTON' : 'AUTO-REGIME'} | {nSims.toLocaleString()} SIMS</span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {results ? `${results.regime.regime} → ${results.kernel_used} | Vol=${(results.volatility.volatility * 100).toFixed(1)}% (${results.volatility.source}) | Median: $${results.distribution.median_price.toFixed(2)}` : 'Ready'}
        </span>
      </div>
    </div>
  );
}
