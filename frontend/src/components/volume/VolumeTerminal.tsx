'use client';

import { useState, useMemo, useCallback } from 'react';
import {
  api,
  type VolumeTickerAnalysis,
  type VoidScanResponse,
  type VolumeProfileBin,
  type LiquidityVoid,
  type FairValueGap,
  type VoidTradeSetup,
} from '@/lib/api';

// ─── Volume Profile Chart (CSS Horizontal Bars) ─────────────────

function VolumeProfileChart({
  bins,
  poc,
  vah,
  val,
  currentPrice,
  voids,
}: {
  bins: VolumeProfileBin[];
  poc: number;
  vah: number;
  val: number;
  currentPrice: number;
  voids: LiquidityVoid[];
}) {
  const maxVol = Math.max(...bins.map((b) => b.volume), 1);
  const voidZones = voids.map((v) => [v.zone_low, v.zone_high]);

  const isInVoid = (priceLow: number, priceHigh: number) =>
    voidZones.some(([vl, vh]) => priceLow < vh && priceHigh > vl);

  // Render bins from top (highest price) to bottom (lowest)
  const sortedBins = [...bins].sort((a, b) => b.price_mid - a.price_mid);

  return (
    <div className="flex flex-col gap-[1px] w-full">
      {sortedBins.map((bin) => {
        const pct = (bin.volume / maxVol) * 100;
        const isVoid = isInVoid(bin.price_low, bin.price_high);
        const isPoc = bin.is_poc;
        const isVA = bin.in_value_area;
        const isPriceHere =
          currentPrice >= bin.price_low && currentPrice < bin.price_high;

        let barColor = '#4d7cff30'; // normal
        if (isPoc) barColor = '#4d7cff';
        else if (bin.node_type === 'HVN') barColor = '#4d7cff80';
        else if (isVoid) barColor = '#ff3b5c20';
        else if (isVA) barColor = '#4d7cff50';

        return (
          <div key={bin.index} className="flex items-center gap-1.5 h-[18px]">
            {/* Price label */}
            <span
              className={`w-14 text-right text-[8px] font-mono shrink-0 ${
                isPriceHere
                  ? 'text-[#ffb347] font-bold'
                  : isPoc
                    ? 'text-[#4d7cff]'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              ${bin.price_mid.toFixed(0)}
            </span>

            {/* Bar */}
            <div className="flex-1 h-full relative">
              {/* Value Area background */}
              {isVA && (
                <div className="absolute inset-0 bg-[#4d7cff08] rounded-sm" />
              )}

              {/* Volume bar */}
              <div
                className="h-full rounded-sm transition-all duration-300 relative"
                style={{
                  width: `${Math.max(pct, 1)}%`,
                  backgroundColor: barColor,
                  boxShadow: isPoc
                    ? '0 0 8px rgba(77,124,255,0.3)'
                    : isVoid
                      ? '0 0 6px rgba(255,59,92,0.15)'
                      : 'none',
                }}
              />

              {/* Current price marker */}
              {isPriceHere && (
                <div
                  className="absolute right-0 top-0 h-full w-full border-t border-dashed border-[#ffb34760]"
                  style={{ borderTopWidth: '1px' }}
                />
              )}
            </div>

            {/* Volume label */}
            <span
              className={`w-12 text-[8px] font-mono shrink-0 ${
                isPoc
                  ? 'text-[#4d7cff] font-bold'
                  : isVoid
                    ? 'text-[#ff3b5c50]'
                    : 'text-[var(--text-faint)]'
              }`}
            >
              {bin.volume >= 1e6
                ? `${(bin.volume / 1e6).toFixed(0)}M`
                : bin.volume >= 1e3
                  ? `${(bin.volume / 1e3).toFixed(0)}K`
                  : `${bin.volume}`}
            </span>

            {/* Labels */}
            <span className="w-10 text-[7px] font-mono shrink-0">
              {isPoc && (
                <span className="text-[#4d7cff] font-bold">POC</span>
              )}
              {isVoid && !isPoc && (
                <span className="text-[#ff3b5c]">VOID</span>
              )}
              {bin.node_type === 'HVN' && !isPoc && (
                <span className="text-[#4d7cff60]">HVN</span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Void Card ──────────────────────────────────────────────────

function VoidCard({ v, idx }: { v: LiquidityVoid; idx: number }) {
  const scoreColor =
    v.classification === 'HIGH_PROBABILITY'
      ? '#00e5a0'
      : v.classification === 'MODERATE'
        ? '#ffb347'
        : '#8888a0';

  return (
    <div
      className="p-2.5 rounded-lg border bg-[var(--bg-primary)] transition-all"
      style={{
        borderColor: `${scoreColor}30`,
        boxShadow:
          v.classification === 'HIGH_PROBABILITY'
            ? `0 0 12px ${scoreColor}15`
            : 'none',
      }}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[10px] font-mono text-[var(--text-secondary)]">
          #{idx + 1} &mdash;{' '}
          <span className="text-[var(--text-primary)]">
            ${v.zone_low.toFixed(0)}-${v.zone_high.toFixed(0)}
          </span>
        </span>
        <span
          className="text-[10px] font-mono font-bold"
          style={{ color: scoreColor }}
        >
          {v.final_score.toFixed(0)}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-x-3 gap-y-1 text-[9px] font-mono">
        <div>
          <span className="text-[var(--text-muted)]">Dir</span>{' '}
          <span
            className={
              v.direction === 'BELOW'
                ? 'text-[#00e5a0]'
                : v.direction === 'ABOVE'
                  ? 'text-[#ff3b5c]'
                  : 'text-[#ffb347]'
            }
          >
            {v.direction === 'BELOW'
              ? '\u2191 FILL'
              : v.direction === 'ABOVE'
                ? '\u2193 FILL'
                : 'AT'}
          </span>
        </div>
        <div>
          <span className="text-[var(--text-muted)]">Dist</span>{' '}
          <span className="text-[var(--text-secondary)]">{v.distance_pct.toFixed(1)}%</span>
        </div>
        <div>
          <span className="text-[var(--text-muted)]">Age</span>{' '}
          <span className="text-[var(--text-secondary)]">{v.age_days}d</span>
        </div>
      </div>
    </div>
  );
}

// ─── Trade Setup Card ───────────────────────────────────────────

function TradeSetupCard({ setup }: { setup: VoidTradeSetup }) {
  const isLong = setup.side === 'LONG';
  const color = isLong ? '#00e5a0' : '#ff3b5c';

  return (
    <div
      className="p-3 rounded-lg border"
      style={{
        borderColor: `${color}30`,
        backgroundColor: `${color}05`,
        boxShadow: `0 0 12px ${color}10`,
      }}
    >
      <div className="flex items-center gap-2 mb-2">
        <span
          className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
          style={{ backgroundColor: `${color}15`, color }}
        >
          {setup.side}
        </span>
        <span
          className="text-[8px] font-mono px-1.5 py-0.5 rounded"
          style={{
            backgroundColor:
              setup.classification === 'HIGH_PROBABILITY'
                ? '#00e5a015'
                : '#ffb34715',
            color:
              setup.classification === 'HIGH_PROBABILITY'
                ? '#00e5a0'
                : '#ffb347',
          }}
        >
          {setup.classification.replace('_', ' ')}
        </span>
      </div>
      <div className="space-y-1 text-[10px] font-mono">
        <div className="flex justify-between">
          <span className="text-[var(--text-secondary)]">Entry</span>
          <span className="text-[var(--text-primary)]">${setup.entry.toFixed(2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#ff3b5c]">Stop</span>
          <span className="text-[#ff3b5c]">${setup.stop.toFixed(2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#00e5a0]">Target (POC)</span>
          <span className="text-[#00e5a0]">${setup.target.toFixed(2)}</span>
        </div>
        <div className="flex justify-between border-t border-[var(--border-dim)] pt-1 mt-1">
          <span className="text-[var(--text-secondary)]">R:R</span>
          <span
            className="font-bold"
            style={{ color: setup.rr_ratio >= 2 ? '#00e5a0' : '#ffb347' }}
          >
            {setup.rr_ratio.toFixed(1)}:1
          </span>
        </div>
      </div>
      <div className="mt-2 text-[8px] font-mono text-[var(--text-faint)]">
        {setup.basis}
      </div>
    </div>
  );
}

// ─── Ticker Detail Panel ────────────────────────────────────────

function TickerDetail({
  data,
  loading,
}: {
  data: VolumeTickerAnalysis;
  loading: boolean;
}) {
  const regimeColor =
    data.garch_regime === 'contracting'
      ? '#00e5a0'
      : data.garch_regime === 'expanding'
        ? '#ff3b5c'
        : '#ffb347';

  const trendArrow =
    data.garch_trend === 'decreasing' ? '\u2198' : '\u2197';

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)] shrink-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-sm font-mono font-bold text-[var(--text-primary)]">
            {data.ticker}
          </span>
          <span className="text-[10px] font-mono text-[var(--text-secondary)]">
            ${data.price.toFixed(2)}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[9px] font-mono text-[var(--text-muted)]">
          <span>
            POC: <span className="text-[#4d7cff]">${data.poc.toFixed(2)}</span>
          </span>
          <span>
            VA: ${data.val.toFixed(0)}-${data.vah.toFixed(0)}
          </span>
        </div>
      </div>

      {/* Volume Profile Chart */}
      {data.profile_bins && data.profile_bins.length > 0 && (
        <div className="px-4 py-3 border-b border-[var(--border-dim)] shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">
              VOLUME PROFILE
            </span>
            <span className="text-[7px] font-mono text-[#4d7cff50]">
              POC
            </span>
            <span className="text-[7px] font-mono text-[#ff3b5c50]">
              VOID
            </span>
            <span className="text-[7px] font-mono text-[#ffb34750]">
              PRICE
            </span>
          </div>
          <div className="bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-2">
            {loading ? (
              <div className="h-[300px] flex items-center justify-center">
                <div className="w-5 h-5 border-2 border-[#ffb347] border-t-transparent rounded-full animate-spin" />
              </div>
            ) : (
              <VolumeProfileChart
                bins={data.profile_bins}
                poc={data.poc}
                vah={data.vah}
                val={data.val}
                currentPrice={data.price}
                voids={data.voids}
              />
            )}
          </div>
        </div>
      )}

      {/* Voids */}
      {data.voids.length > 0 && (
        <div className="px-4 py-3 border-b border-[var(--border-dim)] shrink-0">
          <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
            LIQUIDITY VOIDS ({data.void_count})
          </span>
          <div className="space-y-1.5">
            {data.voids.map((v, i) => (
              <VoidCard key={i} v={v} idx={i} />
            ))}
          </div>
        </div>
      )}

      {/* GARCH Regime */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)] shrink-0">
        <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
          GARCH REGIME
        </span>
        <div className="bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-3">
          <div className="flex items-center gap-2 mb-2">
            <span
              className="text-[10px] font-mono font-bold px-2 py-0.5 rounded"
              style={{
                backgroundColor: `${regimeColor}15`,
                color: regimeColor,
                boxShadow: `0 0 6px ${regimeColor}20`,
              }}
            >
              {data.garch_regime.toUpperCase()} {trendArrow}
            </span>
            {data.garch_regime === 'contracting' && (
              <span className="text-[8px] font-mono text-[#00e5a080]">
                ideal for reversion
              </span>
            )}
            {data.garch_regime === 'expanding' && (
              <span className="text-[8px] font-mono text-[#ff3b5c80]">
                breakout risk
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 text-[9px] font-mono">
            <div>
              <span className="text-[var(--text-muted)]">20d Vol</span>
              <div className="text-[var(--text-secondary)]">{data.vol_20d.toFixed(1)}%</div>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">60d Vol</span>
              <div className="text-[var(--text-secondary)]">{data.vol_60d.toFixed(1)}%</div>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Ratio</span>
              <div style={{ color: regimeColor }}>{data.vol_ratio.toFixed(2)}</div>
            </div>
          </div>
        </div>
      </div>

      {/* FVGs */}
      {data.fvgs.length > 0 && (
        <div className="px-4 py-3 border-b border-[var(--border-dim)] shrink-0">
          <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
            FAIR VALUE GAPS ({data.fvg_count} unfilled)
          </span>
          <div className="space-y-1">
            {data.fvgs.slice(0, 5).map((fvg: FairValueGap, i: number) => (
              <div
                key={i}
                className="flex items-center gap-2 text-[9px] font-mono"
              >
                <span
                  className={
                    fvg.direction === 'BULLISH'
                      ? 'text-[#00e5a0]'
                      : 'text-[#ff3b5c]'
                  }
                >
                  {fvg.direction === 'BULLISH' ? '\u25B2' : '\u25BC'}
                </span>
                <span className="text-[var(--text-secondary)]">
                  ${fvg.gap_low.toFixed(2)}-${fvg.gap_high.toFixed(2)}
                </span>
                <span className="text-[var(--text-muted)]">
                  {fvg.gap_size_pct.toFixed(1)}%
                </span>
                <span className="text-[var(--text-faint)] ml-auto">
                  {fvg.age_days}d ago
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trade Setups */}
      {data.trade_setups.length > 0 && (
        <div className="px-4 py-3 shrink-0">
          <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider block mb-2">
            TRADE SETUPS
          </span>
          <div className="space-y-2">
            {data.trade_setups.map((setup: VoidTradeSetup, i: number) => (
              <TradeSetupCard key={i} setup={setup} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────

type SortKey = 'score' | 'voids' | 'vol_ratio' | 'ticker';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'score', label: 'Void Score' },
  { key: 'voids', label: 'Void Count' },
  { key: 'vol_ratio', label: 'GARCH Ratio' },
  { key: 'ticker', label: 'Ticker' },
];

export default function VolumeTerminal() {
  const [scanResult, setScanResult] = useState<VoidScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [universe, setUniverse] = useState<string>('dow30');
  const [minScore, setMinScore] = useState(40);
  const [sortBy, setSortBy] = useState<SortKey>('score');
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<VolumeTickerAnalysis | null>(
    null,
  );
  const [detailLoading, setDetailLoading] = useState(false);

  // Manual ticker input
  const [manualTicker, setManualTicker] = useState('');

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    setScanResult(null);
    setSelectedTicker(null);
    setDetailData(null);
    try {
      const data = await api.scanVoids(universe, minScore);
      setScanResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setLoading(false);
    }
  }, [universe, minScore]);

  const sortedTickers = useMemo(() => {
    if (!scanResult) return [];
    const tickers = [...scanResult.tickers];
    switch (sortBy) {
      case 'score':
        tickers.sort((a, b) => b.top_void_score - a.top_void_score);
        break;
      case 'voids':
        tickers.sort((a, b) => b.void_count - a.void_count);
        break;
      case 'vol_ratio':
        tickers.sort((a, b) => a.vol_ratio - b.vol_ratio);
        break;
      case 'ticker':
        tickers.sort((a, b) => a.ticker.localeCompare(b.ticker));
        break;
    }
    return tickers;
  }, [scanResult, sortBy]);

  const loadDetail = useCallback(async (ticker: string) => {
    setSelectedTicker(ticker);
    setDetailLoading(true);
    try {
      const full = await api.getVolumeProfile(ticker);
      if (!full.error) {
        setDetailData(full);
      }
    } catch {
      // keep scan data
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const testManualTicker = useCallback(async () => {
    if (!manualTicker.trim()) return;
    setDetailLoading(true);
    setSelectedTicker(manualTicker.toUpperCase());
    setDetailData(null);
    try {
      const full = await api.getVolumeProfile(manualTicker.trim().toUpperCase());
      if (full.error) {
        setError(full.error);
      } else {
        setDetailData(full);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Analysis failed');
    } finally {
      setDetailLoading(false);
    }
  }, [manualTicker]);

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* ── Header ── */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] shrink-0">
        <div className="flex items-center gap-2">
          <div
            className="w-2 h-2 rounded-full bg-[#ffb347]"
            style={{ boxShadow: '0 0 8px #ffb347' }}
          />
          <span
            className="text-[#ffb347] font-mono font-bold text-sm tracking-widest"
            style={{ textShadow: '0 0 10px rgba(255,179,71,0.3)' }}
          >
            LIQUIDITY VOIDS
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
                  ? 'bg-[#ffb34720] text-[#ffb347] border border-[#ffb34740]'
                  : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {u === 'dow30' ? 'DOW30' : u === 'nasdaq100' ? 'NDX100' : 'ALL'}
            </button>
          ))}
        </div>

        {/* Min score input */}
        <div className="flex items-center gap-1.5">
          <span className="text-[9px] font-mono text-[var(--text-muted)]">MIN SCORE</span>
          <input
            type="number"
            step="10"
            min="10"
            max="100"
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            className="w-14 px-1.5 py-0.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center focus:border-[#ffb34740] outline-none transition-all"
          />
        </div>

        {/* Scan button */}
        <button
          onClick={runScan}
          disabled={loading}
          className={`px-4 py-1 rounded text-[10px] font-mono font-bold tracking-wider transition-all ${
            loading
              ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)] cursor-wait'
              : 'bg-[#ffb34720] text-[#ffb347] border border-[#ffb34740] hover:bg-[#ffb34730] hover:shadow-[0_0_12px_rgba(255,179,71,0.2)]'
          }`}
        >
          {loading ? 'SCANNING...' : 'SCAN'}
        </button>

        <div className="w-px h-4 bg-[var(--border-dim)]" />

        {/* Manual ticker test */}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            placeholder="AAPL"
            value={manualTicker}
            onChange={(e) => setManualTicker(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && testManualTicker()}
            className="w-16 px-1.5 py-0.5 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center placeholder-[var(--text-faint)] focus:border-[#ffb34740] outline-none transition-all"
          />
          <button
            onClick={testManualTicker}
            disabled={detailLoading || !manualTicker}
            className="px-2.5 py-0.5 text-[9px] font-mono font-bold text-[#4d7cff] bg-[#4d7cff15] border border-[#4d7cff30] rounded hover:bg-[#4d7cff25] transition-all disabled:opacity-40"
          >
            ANALYZE
          </button>
        </div>

        {/* Status */}
        <div className="ml-auto flex items-center gap-2">
          {loading && (
            <div className="flex items-center gap-2">
              <div
                className="w-2 h-2 rounded-full bg-[#ffb347] animate-pulse"
                style={{ boxShadow: '0 0 6px #ffb347' }}
              />
              <span className="text-[10px] font-mono text-[#ffb347] tracking-wider">
                SCANNING...
              </span>
            </div>
          )}
          {error && (
            <span className="text-[10px] font-mono text-[#ff3b5c]">
              {error}
            </span>
          )}
        </div>
      </div>

      {/* ── Summary Bar ── */}
      {scanResult && (
        <div className="flex items-center gap-4 px-4 py-1.5 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] shrink-0">
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[var(--text-secondary)]">{scanResult.tickers_scanned}</span>{' '}
            scanned
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[#ffb347]">{scanResult.tickers_with_voids}</span>{' '}
            with voids
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            <span className="text-[#00e5a0]">{scanResult.high_prob_count}</span>{' '}
            high-prob (&ge;70)
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            {scanResult.scan_time_seconds}s
          </span>
        </div>
      )}

      {/* ── Sort Bar ── */}
      {scanResult && sortedTickers.length > 0 && (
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
                  ? 'bg-[#ffb34720] text-[#ffb347] border border-[#ffb34740]'
                  : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {opt.label}
              {sortBy === opt.key && (opt.key === 'vol_ratio' ? ' \u25B2' : ' \u25BC')}
            </button>
          ))}
          <span className="ml-auto text-[9px] font-mono text-[var(--text-faint)]">
            {sortedTickers.length} tickers
          </span>
        </div>
      )}

      {/* ── Main Content ── */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* ── Left: Ticker Table ── */}
        <div className="flex-1 overflow-y-auto min-w-0">
          {!scanResult && !loading && !detailData && (
            <div className="h-full flex items-center justify-center">
              <div className="text-center">
                <div className="text-[40px] mb-3 opacity-20">&#x2B24;</div>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider block mb-1">
                  LIQUIDITY VOID DETECTOR
                </span>
                <span className="text-[10px] font-mono text-[var(--text-faint)] block">
                  Volume Profile + GARCH convergence scanner
                </span>
                <span className="text-[10px] font-mono text-[var(--text-faint)] block mt-1">
                  Finds institutional voids where price tends to return
                </span>
              </div>
            </div>
          )}

          {loading && (
            <div className="h-full flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 border-2 border-[#ffb347] border-t-transparent rounded-full animate-spin" />
                <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">
                  BUILDING VOLUME PROFILES...
                </span>
              </div>
            </div>
          )}

          {scanResult && !loading && sortedTickers.length === 0 && (
            <div className="h-full flex items-center justify-center">
              <div className="text-center">
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  No tickers with voids matching criteria.
                </span>
                <span className="text-[10px] font-mono text-[var(--text-faint)] block mt-1">
                  Try lowering the min score or scanning a larger universe.
                </span>
              </div>
            </div>
          )}

          {sortedTickers.length > 0 && (
            <table className="w-full text-[10px] font-mono">
              <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                <tr className="text-[var(--text-muted)] text-[9px] tracking-wider border-b border-[var(--border-dim)]">
                  <th className="text-left py-2 px-4">TICKER</th>
                  <th className="text-right py-2 px-2">SCORE</th>
                  <th className="text-right py-2 px-2">VOIDS</th>
                  <th className="text-right py-2 px-2">FVGs</th>
                  <th className="text-center py-2 px-2">GARCH</th>
                  <th className="text-right py-2 px-2">VOL RATIO</th>
                  <th className="text-center py-2 px-2">POC</th>
                  <th className="text-center py-2 px-3">DIRECTION</th>
                </tr>
              </thead>
              <tbody>
                {sortedTickers.map((t) => {
                  const isSelected = selectedTicker === t.ticker;
                  const scoreColor =
                    t.top_void_score >= 70
                      ? '#00e5a0'
                      : t.top_void_score >= 50
                        ? '#ffb347'
                        : '#8888a0';
                  const regimeColor =
                    t.garch_regime === 'contracting'
                      ? '#00e5a0'
                      : t.garch_regime === 'expanding'
                        ? '#ff3b5c'
                        : '#8888a0';
                  const trendArrow =
                    t.garch_trend === 'decreasing' ? '\u2198' : '\u2197';

                  return (
                    <tr
                      key={t.ticker}
                      onClick={() => loadDetail(t.ticker)}
                      className={`border-b border-[var(--border-dim)] cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#ffb3470a] border-l-2 border-l-[#ffb347]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <td className="py-2 px-4">
                        <span className="text-[var(--text-primary)] font-bold">
                          {t.ticker}
                        </span>
                        <span className="text-[var(--text-muted)] ml-1.5 text-[9px]">
                          ${t.price.toFixed(2)}
                        </span>
                      </td>
                      <td
                        className="py-2 px-2 text-right font-bold"
                        style={{ color: scoreColor }}
                      >
                        {t.top_void_score.toFixed(0)}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-secondary)]">
                        {t.void_count}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-secondary)]">
                        {t.fvg_count}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <span
                          className="text-[8px] font-bold px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: `${regimeColor}15`,
                            color: regimeColor,
                          }}
                        >
                          {trendArrow}VOL
                        </span>
                      </td>
                      <td
                        className="py-2 px-2 text-right"
                        style={{ color: regimeColor }}
                      >
                        {t.vol_ratio.toFixed(2)}
                      </td>
                      <td className="py-2 px-2 text-center text-[#4d7cff]">
                        ${t.poc.toFixed(0)}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {t.top_void_direction === 'BELOW' && (
                          <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-[#00e5a015] text-[#00e5a0] border border-[#00e5a030]">
                            LONG
                          </span>
                        )}
                        {t.top_void_direction === 'ABOVE' && (
                          <span className="text-[8px] font-bold px-1.5 py-0.5 rounded bg-[#ff3b5c15] text-[#ff3b5c] border border-[#ff3b5c30]">
                            SHORT
                          </span>
                        )}
                        {t.top_void_direction === 'AT_VOID' && (
                          <span className="text-[8px] px-1.5 py-0.5 rounded bg-[#ffb34715] text-[#ffb347] border border-[#ffb34730]">
                            AT VOID
                          </span>
                        )}
                        {t.top_void_direction === 'NONE' && (
                          <span className="text-[8px] text-[var(--text-faint)]">
                            &mdash;
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Right: Detail Panel ── */}
        {detailData && (
          <div className="w-[400px] bg-[var(--bg-primary)] border-l border-[var(--border-dim)] overflow-hidden shrink-0">
            <TickerDetail data={detailData} loading={detailLoading} />
          </div>
        )}
      </div>

      {/* ── Status Bar ── */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)] shrink-0">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          VOLUME PROFILE &nbsp;|&nbsp; LVN &lt; mean - 0.5\u03C3 &nbsp;|&nbsp;
          MIN SCORE &ge; {minScore} &nbsp;|&nbsp; {universe.toUpperCase()}
        </span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {scanResult
            ? `${scanResult.tickers_scanned} scanned \u2022 ${scanResult.tickers_with_voids} with voids \u2022 ${scanResult.scan_time_seconds}s`
            : 'Ready'}
        </span>
      </div>
    </div>
  );
}
