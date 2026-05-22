'use client';

import { useEffect, useState, useMemo } from 'react';
import { useStore } from '@/lib/store';
import { api, type GannPriceRange } from '@/lib/api';
import {
  calcAllLevels,
  levelsToChartLines,
  generateSignal,
  type GannLevel,
  type GannSignal,
} from '@/lib/gann';
import PriceChart from '@/components/chart/PriceChart';

// ─── Constants ──────────────────────────────────────────────────

const STEP_PRESETS = [0.25, 0.5, 1.0, 2.0];
const DEFAULT_TIMESPAN_INDEX = 4; // 1Y in PriceChart TIMESPANS

// ─── Signal Zone Badge ──────────────────────────────────────────

function ZoneBadge({ signal }: { signal: GannSignal }) {
  const config = {
    near_support: { bg: '#00e5a015', border: '#00e5a040', text: '#00e5a0', label: 'NEAR SUPPORT' },
    near_resistance: { bg: '#ff3b5c15', border: '#ff3b5c40', text: '#ff3b5c', label: 'NEAR RESISTANCE' },
    at_confluence: { bg: '#d946ef15', border: '#d946ef40', text: '#d946ef', label: 'CONFLUENCE' },
    between_levels: { bg: '#4d7cff10', border: '#4d7cff30', text: '#4d7cff', label: 'BETWEEN LEVELS' },
  }[signal.zone];

  return (
    <div
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-mono text-[10px] tracking-wider font-bold"
      style={{
        backgroundColor: config.bg,
        borderColor: config.border,
        color: config.text,
        textShadow: `0 0 10px ${config.text}40`,
      }}
    >
      <div
        className="w-1.5 h-1.5 rounded-full"
        style={{ backgroundColor: config.text, boxShadow: `0 0 6px ${config.text}` }}
      />
      {config.label}
    </div>
  );
}

// ─── Strength Bar ───────────────────────────────────────────────

function StrengthBar({ value }: { value: number }) {
  const color = value > 70 ? '#d946ef' : value > 40 ? '#ffb347' : '#4d7cff';
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-[var(--bg-primary)] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${value}%`,
            backgroundColor: color,
            boxShadow: `0 0 8px ${color}60`,
          }}
        />
      </div>
      <span className="text-[10px] font-mono font-bold" style={{ color }}>
        {value}
      </span>
    </div>
  );
}

// ─── Level Row ──────────────────────────────────────────────────

function KeyLevel({
  level,
  currentPrice,
  isNearest,
}: {
  level: GannLevel;
  currentPrice: number;
  isNearest: boolean;
}) {
  const dist = ((level.price - currentPrice) / currentPrice) * 100;
  const absDist = Math.abs(dist);
  const isClose = absDist < 2;

  return (
    <div
      className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition-all ${
        isNearest
          ? 'bg-[#d946ef08] border-[#d946ef30]'
          : isClose
            ? 'bg-[var(--bg-primary)] border-[var(--border-dim)]'
            : 'bg-[var(--bg-primary)] border-[var(--border-dim)]'
      }`}
    >
      {/* Color dot */}
      <div
        className="w-2 h-2 rounded-full shrink-0"
        style={{
          backgroundColor: level.color,
          boxShadow: isNearest ? `0 0 8px ${level.color}` : 'none',
        }}
      />

      {/* Label + type */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[11px] font-bold" style={{ color: level.color }}>
            {level.label}
          </span>
          <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider uppercase">
            {level.type === 'degree' ? 'DEG' : level.type === 'multiplier' ? 'MULT' : 'RET'}
          </span>
          {isNearest && (
            <span className="text-[8px] font-mono text-[#d946ef] bg-[#d946ef15] px-1.5 py-0.5 rounded tracking-wider">
              NEAREST
            </span>
          )}
        </div>
      </div>

      {/* Price */}
      <span className="font-mono text-[11px] text-[var(--text-primary)] font-medium">
        ${level.price.toFixed(2)}
      </span>

      {/* Distance */}
      <span
        className="font-mono text-[10px] w-14 text-right"
        style={{ color: dist > 0 ? '#00e5a080' : '#ff3b5c80' }}
      >
        {dist > 0 ? '+' : ''}
        {dist.toFixed(1)}%
      </span>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────

export default function GannTerminal() {
  const { activeTicker } = useStore();

  const [priceData, setPriceData] = useState<GannPriceRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [userPrice, setUserPrice] = useState('');
  const [step, setStep] = useState(2);
  const [periodDays, setPeriodDays] = useState(365);

  // Fetch price data
  useEffect(() => {
    setLoading(true);
    setUserPrice('');
    api
      .getGannPriceRange(activeTicker, periodDays)
      .then((data) => { if (!('error' in data)) setPriceData(data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [activeTicker, periodDays]);

  const currentPrice = priceData?.current_price ?? 0;
  const referencePrice = userPrice ? parseFloat(userPrice) || currentPrice : currentPrice;
  const high = priceData?.period_high ?? 0;
  const low = priceData?.period_low ?? 0;

  // All Gann levels
  const levels: GannLevel[] = useMemo(
    () => (referencePrice > 0 ? calcAllLevels(referencePrice, step, high, low) : []),
    [referencePrice, step, high, low],
  );

  // Signal
  const signal: GannSignal = useMemo(
    () => generateSignal(currentPrice, levels),
    [currentPrice, levels],
  );

  // Chart lines (only nearest 8)
  const chartLines = useMemo(
    () => levelsToChartLines(levels),
    [levels],
  );

  // Split levels for display: nearest 4 supports + 4 resistances
  const { supports, resistances } = useMemo(() => {
    const sup = levels.filter((l) => l.price < currentPrice).sort((a, b) => b.price - a.price).slice(0, 4);
    const res = levels.filter((l) => l.price >= currentPrice).sort((a, b) => a.price - b.price).slice(0, 4);
    return { supports: sup, resistances: res };
  }, [levels, currentPrice]);

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* ── Header ── */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#d946ef]" style={{ boxShadow: '0 0 8px #d946ef' }} />
          <span
            className="text-[#d946ef] font-mono font-bold text-sm tracking-widest"
            style={{ textShadow: '0 0 10px rgba(217,70,239,0.3)' }}
          >
            GANN SQ9
          </span>
        </div>
        <div className="w-px h-4 bg-[var(--border-dim)]" />
        <span className="text-[#4d7cff] font-mono text-sm font-bold" style={{ textShadow: '0 0 8px rgba(77,124,255,0.3)' }}>
          {activeTicker}
        </span>
        {currentPrice > 0 && (
          <span className="text-[var(--text-secondary)] font-mono text-xs">${currentPrice.toFixed(2)}</span>
        )}
        <div className="ml-auto">
          <ZoneBadge signal={signal} />
        </div>
      </div>

      {/* ── Main ── */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* ── Chart ── */}
        <div className="flex-1 flex flex-col p-3 min-w-0">
          <div
            className="flex-1 bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-3 min-h-0"
            style={{ boxShadow: '0 0 30px rgba(77, 124, 255, 0.04)' }}
          >
            <PriceChart
              ticker={activeTicker}
              priceLevels={chartLines}
              showVolume={false}
              defaultChartType="line"
              hideDefaultScale
              defaultTimespanIndex={DEFAULT_TIMESPAN_INDEX}
              onTimespanChange={(days) => setPeriodDays(days)}
            />
          </div>
        </div>

        {/* ── Right Panel ── */}
        <div className="w-[360px] flex flex-col bg-[var(--bg-primary)] border-l border-[var(--border-dim)] overflow-y-auto">
          {/* Controls */}
          <div className="px-4 py-3 border-b border-[var(--border-dim)]">
            <div className="flex items-center gap-2 mb-3">
              <label className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-12 shrink-0">STEP</label>
              <div className="flex gap-1">
                {STEP_PRESETS.map((s) => (
                  <button
                    key={s}
                    onClick={() => setStep(s)}
                    className={`px-2 py-1 text-[10px] font-mono rounded border transition-all ${
                      step === s
                        ? 'bg-[#d946ef20] text-[#d946ef] border-[#d946ef40]'
                        : 'text-[var(--text-muted)] border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider w-12 shrink-0">PRICE</label>
              <input
                type="number"
                value={userPrice}
                onChange={(e) => setUserPrice(e.target.value)}
                placeholder={currentPrice > 0 ? `${currentPrice.toFixed(2)} (auto)` : '—'}
                className="flex-1 px-2 py-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[11px] font-mono text-[var(--text-primary)] placeholder-[var(--text-faint)] focus:border-[#d946ef40] outline-none transition-all"
                step="0.01"
              />
              {userPrice && (
                <button
                  onClick={() => setUserPrice('')}
                  className="px-2 py-1 text-[9px] font-mono text-[var(--text-muted)] hover:text-[#d946ef] border border-[var(--border-dim)] rounded transition-all"
                >
                  RESET
                </button>
              )}
            </div>
          </div>

          {/* Signal Card */}
          {!loading && currentPrice > 0 && (
            <div className="px-4 py-3 border-b border-[var(--border-dim)]">
              <div className="bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">PROXIMITY STRENGTH</span>
                </div>
                <StrengthBar value={signal.strength} />
                <p className="text-[11px] font-mono text-[var(--text-secondary)] mt-2.5 leading-relaxed">
                  {signal.label}
                </p>
                <p className="text-[10px] font-mono text-[var(--text-secondary)] mt-1.5 leading-relaxed italic">
                  {signal.action}
                </p>
                {signal.confluenceLevels.length >= 2 && (
                  <div className="mt-2 flex items-center gap-1 flex-wrap">
                    <span className="text-[9px] font-mono text-[#d946ef] tracking-wider">CONFLUENCE:</span>
                    {signal.confluenceLevels.map((l, i) => (
                      <span
                        key={i}
                        className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#d946ef10] text-[#d946ef] border border-[#d946ef20]"
                      >
                        {l.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Period Range */}
          <div className="px-4 py-3 border-b border-[var(--border-dim)]">
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-[var(--bg-primary)] rounded-lg px-3 py-2 border border-[var(--border-dim)]">
                <div className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mb-0.5">HIGH</div>
                <div className="text-xs font-mono font-bold text-[#00e5a0]" style={{ textShadow: '0 0 8px #00e5a040' }}>
                  ${high.toFixed(2)}
                </div>
                <div className="text-[9px] font-mono text-[var(--text-faint)]">{priceData?.period_high_date || '—'}</div>
              </div>
              <div className="bg-[var(--bg-primary)] rounded-lg px-3 py-2 border border-[var(--border-dim)]">
                <div className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mb-0.5">LOW</div>
                <div className="text-xs font-mono font-bold text-[#ff3b5c]" style={{ textShadow: '0 0 8px #ff3b5c40' }}>
                  ${low.toFixed(2)}
                </div>
                <div className="text-[9px] font-mono text-[var(--text-faint)]">{priceData?.period_low_date || '—'}</div>
              </div>
            </div>
          </div>

          {/* Loading */}
          {loading && (
            <div className="px-4 py-8 flex items-center justify-center">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#d946ef] animate-pulse" style={{ boxShadow: '0 0 6px #d946ef' }} />
                <span className="text-[10px] font-mono text-[var(--text-muted)] tracking-wider">LOADING...</span>
              </div>
            </div>
          )}

          {/* Key Resistance Levels */}
          {resistances.length > 0 && (
            <div className="px-4 py-3 border-b border-[var(--border-dim)]">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">▲ RESISTANCE</span>
                <span className="text-[9px] font-mono text-[var(--text-faint)]">{resistances.length} levels above</span>
              </div>
              <div className="space-y-1">
                {resistances.map((l, i) => (
                  <KeyLevel
                    key={`r-${i}`}
                    level={l}
                    currentPrice={currentPrice}
                    isNearest={i === 0}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Key Support Levels */}
          {supports.length > 0 && (
            <div className="px-4 py-3">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">▼ SUPPORT</span>
                <span className="text-[9px] font-mono text-[var(--text-faint)]">{supports.length} levels below</span>
              </div>
              <div className="space-y-1">
                {supports.map((l, i) => (
                  <KeyLevel
                    key={`s-${i}`}
                    level={l}
                    currentPrice={currentPrice}
                    isNearest={i === 0}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Status Bar ── */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)]">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          GANN SQ9 &nbsp;|&nbsp; STEP {step} &nbsp;|&nbsp; {periodDays >= 365 ? `${Math.round(periodDays / 365)}Y` : periodDays >= 30 ? `${Math.round(periodDays / 30)}M` : `${periodDays}D`} LOOKBACK
        </span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {levels.length} levels computed
        </span>
      </div>
    </div>
  );
}
