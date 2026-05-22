'use client';
import { useEffect, useRef, useState } from 'react';
import { createChart, CandlestickSeries, LineSeries, HistogramSeries, type IChartApi, ColorType, LineStyle } from 'lightweight-charts';
import { api, type Bar } from '@/lib/api';
import { colors } from '@/lib/theme';
import { useStore } from '@/lib/store';

interface PriceLevel {
  price: number;
  color: string;
  lineWidth: number;
  lineStyle: number;
  title: string;
}

interface PriceChartProps {
  ticker: string;
  priceLevels?: PriceLevel[];
  showVolume?: boolean;
  defaultChartType?: 'candle' | 'line';
  hideDefaultScale?: boolean;
  onTimespanChange?: (days: number) => void;
  defaultTimespanIndex?: number;
}

const TIMESPANS = [
  { label: '1D', timespan: 'minute', multiplier: 5, days: 1 },
  { label: '5D', timespan: 'minute', multiplier: 15, days: 5 },
  { label: '1M', timespan: 'day', multiplier: 1, days: 30 },
  { label: '6M', timespan: 'day', multiplier: 1, days: 180 },
  { label: '1Y', timespan: 'day', multiplier: 1, days: 365 },
  { label: '5Y', timespan: 'week', multiplier: 1, days: 1825 },
];

export default function PriceChart({ ticker, priceLevels, showVolume = true, defaultChartType = 'candle', hideDefaultScale = false, onTimespanChange, defaultTimespanIndex }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const seriesRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const volumeRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const priceLinesRef = useRef<any[]>([]);
  const [activeTimespan, setActiveTimespan] = useState(defaultTimespanIndex ?? 2);
  const [chartType, setChartType] = useState<'candle' | 'line'>(defaultChartType);
  const theme = useStore((s) => s.theme);

  // Rebuild chart when type or volume changes
  useEffect(() => {
    if (!containerRef.current) return;

    const isDark = theme === 'dark';
    const gridColor = isDark ? 'rgba(30,30,46,0.25)' : 'rgba(0,0,0,0.06)';
    const textColor = isDark ? '#8888a0' : '#5a5a72';
    const borderColor = isDark ? '#1e1e2e' : '#d0d2dc';
    const buyColor = isDark ? '#00e5a0' : '#00b37e';
    const sellColor = isDark ? '#ff3b5c' : '#d9234a';

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: {
        vertLine: { color: '#4d7cff40', style: LineStyle.Dashed },
        horzLine: { color: '#4d7cff40', style: LineStyle.Dashed, ...(hideDefaultScale ? { labelVisible: false } : {}) },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.1, bottom: showVolume ? 0.25 : 0.05 },
        ...(hideDefaultScale ? { textColor: 'transparent', drawTicks: false } : {}),
      },
      timeScale: {
        borderColor,
        timeVisible: true,
      },
      handleScroll: { vertTouchDrag: false },
    });

    // Remove the TradingView watermark logo
    const container = containerRef.current;
    const observer = new MutationObserver(() => {
      const anchors = container.querySelectorAll('a[href*="tradingview"]');
      anchors.forEach((a) => {
        (a as HTMLElement).style.display = 'none';
      });
      const tables = container.querySelectorAll('table');
      tables.forEach((t) => {
        const links = t.querySelectorAll('a');
        if (links.length > 0 && t.querySelector('svg')) {
          (t as HTMLElement).style.display = 'none';
        }
      });
    });
    observer.observe(container, { childList: true, subtree: true });

    // Hide last-value label on Y-axis when using Gann overlay
    const hideOpts = hideDefaultScale ? { lastValueVisible: false } : {};

    // Create main series based on chart type
    let mainSeries;
    if (chartType === 'line') {
      mainSeries = chart.addSeries(LineSeries, {
        color: isDark ? '#e2e2e8' : '#1a1a2e',
        lineWidth: 2,
        crosshairMarkerRadius: 4,
        crosshairMarkerBorderColor: '#4d7cff',
        crosshairMarkerBackgroundColor: '#4d7cff',
        ...hideOpts,
      });
    } else {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: buyColor,
        downColor: sellColor,
        borderUpColor: buyColor,
        borderDownColor: sellColor,
        wickUpColor: buyColor,
        wickDownColor: sellColor,
        ...hideOpts,
      });
    }

    let volumeSeries = null;
    if (showVolume) {
      volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
      });
      chart.priceScale('volume').applyOptions({
        scaleMargins: { top: 0.8, bottom: 0 },
      });
    }

    chartRef.current = chart;
    seriesRef.current = mainSeries;
    volumeRef.current = volumeSeries;
    priceLinesRef.current = [];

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
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showVolume, chartType, theme]);

  // Load data
  useEffect(() => {
    let disposed = false;

    const loadData = async () => {
      const ts = TIMESPANS[activeTimespan];
      const toDate = new Date().toISOString().split('T')[0];
      const fromDate = new Date(Date.now() - ts.days * 86400000).toISOString().split('T')[0];

      try {
        const data = await api.getAggs(ticker, ts.timespan, fromDate, toDate);
        if (disposed || !data.bars?.length) return;

        if (chartType === 'line') {
          const lineData = data.bars.map((b: Bar) => ({
            time: (b.timestamp / 1000) as number,
            value: b.close,
          }));
          seriesRef.current?.setData(lineData);
        } else {
          const candles = data.bars.map((b: Bar) => ({
            time: (b.timestamp / 1000) as number,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
          }));
          seriesRef.current?.setData(candles);
        }

        if (!disposed && showVolume) {
          const volumes = data.bars.map((b: Bar) => ({
            time: (b.timestamp / 1000) as number,
            value: b.volume,
            color: b.close >= b.open ? 'rgba(0,229,160,0.3)' : 'rgba(255,59,92,0.3)',
          }));
          volumeRef.current?.setData(volumes);
        }

        if (!disposed) chartRef.current?.timeScale().fitContent();
      } catch {
        // Chart may have been disposed during async fetch — safe to ignore
      }
    };

    loadData();
    return () => { disposed = true; };
  }, [ticker, activeTimespan, showVolume, chartType]);

  // Draw custom price levels (Gann lines, etc.)
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    // Remove existing price lines
    priceLinesRef.current.forEach((line) => {
      try { series.removePriceLine(line); } catch { /* disposed */ }
    });
    priceLinesRef.current = [];

    // Add new price lines
    if (priceLevels?.length) {
      priceLevels.forEach((level) => {
        try {
          const line = series.createPriceLine({
            price: level.price,
            color: level.color,
            lineWidth: level.lineWidth,
            lineStyle: level.lineStyle,
            lineVisible: true,
            axisLabelVisible: true,
            axisLabelColor: level.color,
            title: '',
          });
          priceLinesRef.current.push(line);
        } catch { /* disposed */ }
      });
    }
  }, [priceLevels]);

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-2 mb-2">
        <div className="flex gap-1">
          {TIMESPANS.map((ts, i) => (
            <button
              key={ts.label}
              onClick={() => { setActiveTimespan(i); onTimespanChange?.(TIMESPANS[i].days); }}
              className={`px-2.5 py-1 text-xs font-mono rounded transition-all duration-200 ${
                i === activeTimespan
                  ? 'bg-[#4d7cff20] text-[#4d7cff] shadow-[0_0_8px_rgba(77,124,255,0.2)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {ts.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-1">
          <button
            onClick={() => setChartType('candle')}
            className={`px-2 py-1 text-xs font-mono rounded transition-all ${
              chartType === 'candle' ? 'bg-[#4d7cff20] text-[#4d7cff]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Candle
          </button>
          <button
            onClick={() => setChartType('line')}
            className={`px-2 py-1 text-xs font-mono rounded transition-all ${
              chartType === 'line' ? 'bg-[#4d7cff20] text-[#4d7cff]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Line
          </button>
        </div>
      </div>
      <div ref={containerRef} className="flex-1 min-h-[300px]" />
    </div>
  );
}
