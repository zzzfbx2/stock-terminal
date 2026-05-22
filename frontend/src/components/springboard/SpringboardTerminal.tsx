'use client';
import { useState, useMemo, useCallback } from 'react';
import { api, type SpringboardResult, type SpringboardScanResponse } from '@/lib/api';

// ── Accent: Cyan #00e5ff ──────────────────────────────────────

type SortKey = 'score' | 'bounce' | 'breakout' | 'volume' | 'ticker';
type SignalFilter = 'ALL' | 'BUY' | 'SELL';

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'score', label: 'Score' },
  { key: 'bounce', label: 'Bounce' },
  { key: 'breakout', label: 'Breakout' },
  { key: 'volume', label: 'Volume' },
  { key: 'ticker', label: 'Ticker' },
];

const UNIVERSES = [
  { key: 'dow30', label: 'DOW 30' },
  { key: 'nasdaq100', label: 'NASDAQ 100' },
  { key: 'all', label: 'ALL' },
];

const QUALITY_COLORS: Record<string, string> = {
  'A+': '#00e5ff',
  'A': '#00e5a0',
  'B': '#ffb347',
  'C': '#8888a0',
};

// ── Sub-components ──────────────────────────────────────────────

function QualityBadge({ quality }: { quality: string }) {
  const color = QUALITY_COLORS[quality] || '#8888a0';
  return (
    <span
      className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded"
      style={{ backgroundColor: `${color}15`, color, border: `1px solid ${color}30` }}
    >
      {quality}
    </span>
  );
}

function SignalBadge({ signal }: { signal: string }) {
  const isBuy = signal === 'BUY';
  const color = isBuy ? '#00e5a0' : '#ff3b5c';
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

function ScoreBar({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(0, score));
  const color =
    pct >= 80 ? '#00e5ff' : pct >= 60 ? '#00e5a0' : pct >= 40 ? '#ffb347' : '#8888a0';
  return (
    <div className="flex items-center gap-1.5">
      <div className="w-16 h-1.5 bg-[var(--border-dim)] rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-[10px] font-mono" style={{ color }}>
        {score.toFixed(1)}
      </span>
    </div>
  );
}

// ── Detail Panel ────────────────────────────────────────────────

function DetailPanel({
  data,
  onClose,
}: {
  data: SpringboardResult;
  onClose: () => void;
}) {
  const isBuy = data.signal === 'BUY';
  const monthLabel = isBuy ? 'Month Low (Support)' : 'Month High (Resistance)';
  const monthVal = isBuy ? data.prev_month_low : data.prev_month_high;
  const weekLabel = isBuy ? 'Week High (Breakout)' : 'Week Low (Breakdown)';
  const weekVal = isBuy ? data.prev_week_high : data.prev_week_low;

  return (
    <div className="w-[380px] min-w-[380px] bg-[var(--bg-primary)] border-l border-[var(--border-dim)] h-full overflow-y-auto">
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)]">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--text-primary)] font-mono">{data.ticker}</span>
            <SignalBadge signal={data.signal} />
          </div>
          <button
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-secondary)] text-xs transition-colors"
          >
            ESC
          </button>
        </div>
        <div className="text-lg font-mono font-bold text-[var(--text-primary)]">
          ${data.current_close.toFixed(2)}
        </div>
      </div>

      {/* Key Levels */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)]">
        <h4 className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
          Key Levels
        </h4>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--text-secondary)]">Prev Month High</span>
            <span className="text-[11px] font-mono text-[#ff3b5c]">
              ${data.prev_month_high.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--text-secondary)]">Prev Week High</span>
            <span className="text-[11px] font-mono text-[#ffb347]">
              ${data.prev_week_high.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--text-secondary)] font-semibold">Current Close</span>
            <span className="text-[11px] font-mono text-[var(--text-primary)] font-bold">
              ${data.current_close.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--text-secondary)]">Prev Week Low</span>
            <span className="text-[11px] font-mono text-[#ffb347]">
              ${data.prev_week_low.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--text-secondary)]">Prev Month Low</span>
            <span className="text-[11px] font-mono text-[#00e5a0]">
              ${data.prev_month_low.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {/* Setup Metrics */}
      <div className="px-4 py-3 border-b border-[var(--border-dim)]">
        <h4 className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
          Setup Metrics
        </h4>
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-[var(--bg-surface)] rounded p-2">
            <div className="text-[9px] text-[var(--text-muted)] uppercase mb-1">Bounce Proximity</div>
            <div className="text-sm font-mono font-bold text-[var(--text-primary)]">
              {data.bounce_proximity.toFixed(2)}%
            </div>
            <div className="text-[9px] text-[var(--text-muted)]">from {monthLabel.split(' ')[1].toLowerCase()}</div>
          </div>
          <div className="bg-[var(--bg-surface)] rounded p-2">
            <div className="text-[9px] text-[var(--text-muted)] uppercase mb-1">Breakout Strength</div>
            <div className="text-sm font-mono font-bold text-[var(--text-primary)]">
              {data.breakout_strength.toFixed(2)}%
            </div>
            <div className="text-[9px] text-[var(--text-muted)]">{isBuy ? 'above week high' : 'below week low'}</div>
          </div>
          <div className="bg-[var(--bg-surface)] rounded p-2">
            <div className="text-[9px] text-[var(--text-muted)] uppercase mb-1">Volume Ratio</div>
            <div
              className="text-sm font-mono font-bold"
              style={{
                color:
                  data.volume_ratio >= 1.5
                    ? '#00e5a0'
                    : data.volume_ratio >= 1.0
                    ? '#e2e2e8'
                    : '#ff3b5c',
              }}
            >
              {data.volume_ratio.toFixed(2)}x
            </div>
            <div className="text-[9px] text-[var(--text-muted)]">vs 20d avg</div>
          </div>
          <div className="bg-[var(--bg-surface)] rounded p-2">
            <div className="text-[9px] text-[var(--text-muted)] uppercase mb-1">Score</div>
            <div className="flex items-center gap-1.5">
              <span
                className="text-sm font-mono font-bold"
                style={{ color: QUALITY_COLORS[data.setup_quality] || '#8888a0' }}
              >
                {data.springboard_score.toFixed(1)}
              </span>
              <QualityBadge quality={data.setup_quality} />
            </div>
          </div>
        </div>
      </div>

      {/* Setup Narrative */}
      <div className="px-4 py-3">
        <h4 className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">
          Setup Summary
        </h4>
        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
          {isBuy ? (
            <>
              Bounced <span className="text-[#00e5ff] font-mono">{data.bounce_proximity.toFixed(1)}%</span> from
              prev month low (<span className="text-[#00e5a0] font-mono">${monthVal.toFixed(2)}</span>),
              closed <span className="text-[#00e5ff] font-mono">{data.breakout_strength.toFixed(1)}%</span> above
              prev week high (<span className="text-[#ffb347] font-mono">${weekVal.toFixed(2)}</span>)
              on <span className="text-[#00e5ff] font-mono">{data.volume_ratio.toFixed(1)}x</span> average volume.
            </>
          ) : (
            <>
              Rejected <span className="text-[#00e5ff] font-mono">{data.bounce_proximity.toFixed(1)}%</span> from
              prev month high (<span className="text-[#ff3b5c] font-mono">${monthVal.toFixed(2)}</span>),
              closed <span className="text-[#00e5ff] font-mono">{data.breakout_strength.toFixed(1)}%</span> below
              prev week low (<span className="text-[#ffb347] font-mono">${weekVal.toFixed(2)}</span>)
              on <span className="text-[#00e5ff] font-mono">{data.volume_ratio.toFixed(1)}x</span> average volume.
            </>
          )}
        </p>
      </div>
    </div>
  );
}

// ── Main Terminal ───────────────────────────────────────────────

export default function SpringboardTerminal() {
  const [scanResult, setScanResult] = useState<SpringboardScanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [universe, setUniverse] = useState('dow30');
  const [sortBy, setSortBy] = useState<SortKey>('score');
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('ALL');
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [manualTicker, setManualTicker] = useState('');
  const [manualResult, setManualResult] = useState<SpringboardResult | null>(null);
  const [manualLoading, setManualLoading] = useState(false);

  const runScan = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSelectedTicker(null);
    setManualResult(null);
    try {
      const data = await api.scanSpringboard(universe);
      setScanResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setLoading(false);
    }
  }, [universe]);

  const lookupTicker = useCallback(async () => {
    if (!manualTicker.trim()) return;
    setManualLoading(true);
    setManualResult(null);
    try {
      const data = await api.getSpringboardTicker(manualTicker.trim().toUpperCase());
      if (data.error) {
        setManualResult(null);
        setError(data.error);
      } else {
        setManualResult(data);
        setSelectedTicker(data.ticker);
        setError(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lookup failed');
    } finally {
      setManualLoading(false);
    }
  }, [manualTicker]);

  // Filter + sort
  const filteredResults = useMemo(() => {
    if (!scanResult) return [];
    let results = [...scanResult.results];
    if (signalFilter !== 'ALL') {
      results = results.filter((r) => r.signal === signalFilter);
    }
    switch (sortBy) {
      case 'score':
        results.sort((a, b) => b.springboard_score - a.springboard_score);
        break;
      case 'bounce':
        results.sort((a, b) => a.bounce_proximity - b.bounce_proximity);
        break;
      case 'breakout':
        results.sort((a, b) => b.breakout_strength - a.breakout_strength);
        break;
      case 'volume':
        results.sort((a, b) => b.volume_ratio - a.volume_ratio);
        break;
      case 'ticker':
        results.sort((a, b) => a.ticker.localeCompare(b.ticker));
        break;
    }
    return results;
  }, [scanResult, sortBy, signalFilter]);

  // Detail data from scan results or manual lookup
  const detailData = useMemo(() => {
    if (manualResult && selectedTicker === manualResult.ticker) return manualResult;
    if (!scanResult || !selectedTicker) return null;
    return scanResult.results.find((r) => r.ticker === selectedTicker) || null;
  }, [scanResult, selectedTicker, manualResult]);

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-[var(--border-dim)] flex items-center gap-4">
        {/* Title */}
        <div className="flex items-center gap-2 mr-2">
          <div
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: '#00e5ff', boxShadow: '0 0 8px #00e5ff' }}
          />
          <span
            className="text-xs font-bold tracking-wider"
            style={{ color: '#00e5ff', textShadow: '0 0 10px rgba(0,229,255,0.3)' }}
          >
            SPRINGBOARD SCANNER
          </span>
        </div>

        {/* Universe selector */}
        <div className="flex gap-1">
          {UNIVERSES.map((u) => (
            <button
              key={u.key}
              onClick={() => setUniverse(u.key)}
              className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                universe === u.key
                  ? 'bg-[#00e5ff20] text-[#00e5ff] border border-[#00e5ff40]'
                  : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {u.label}
            </button>
          ))}
        </div>

        {/* Scan button */}
        <button
          onClick={runScan}
          disabled={loading}
          className="px-3 py-1 text-[10px] font-bold rounded transition-all"
          style={{
            backgroundColor: loading ? '#1a1a2e' : '#00e5ff20',
            color: loading ? '#555570' : '#00e5ff',
            border: `1px solid ${loading ? '#1a1a2e' : '#00e5ff40'}`,
          }}
        >
          {loading ? 'SCANNING...' : 'SCAN'}
        </button>

        {/* Manual ticker input */}
        <div className="flex items-center gap-1 ml-auto">
          <input
            type="text"
            value={manualTicker}
            onChange={(e) => setManualTicker(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && lookupTicker()}
            placeholder="Ticker..."
            className="w-24 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded px-2 py-0.5 text-[10px] font-mono text-[var(--text-primary)] placeholder-[#55556a] focus:border-[#00e5ff] focus:outline-none transition-all"
          />
          <button
            onClick={lookupTicker}
            disabled={manualLoading || !manualTicker.trim()}
            className="px-2 py-0.5 text-[9px] font-mono rounded text-[#00e5ff] border border-[#00e5ff30] hover:bg-[#00e5ff10] transition-all disabled:opacity-30"
          >
            {manualLoading ? '...' : 'CHECK'}
          </button>
        </div>
      </div>

      {/* Summary bar + filters */}
      {scanResult && !loading && (
        <div className="px-4 py-1.5 border-b border-[var(--border-dim)] flex items-center gap-4">
          {/* Stats */}
          <div className="flex items-center gap-3 text-[9px] font-mono text-[var(--text-muted)]">
            <span>
              SCANNED{' '}
              <span className="text-[var(--text-secondary)]">{scanResult.tickers_scanned}</span>
            </span>
            <span>
              SIGNALS{' '}
              <span className="text-[#00e5ff]">{scanResult.tickers_with_signal}</span>
            </span>
            <span>
              BUY <span className="text-[#00e5a0]">{scanResult.buy_count}</span>
            </span>
            <span>
              SELL <span className="text-[#ff3b5c]">{scanResult.sell_count}</span>
            </span>
            <span>{scanResult.scan_time_seconds}s</span>
          </div>

          {/* Signal filter */}
          <div className="flex gap-1 ml-4">
            {(['ALL', 'BUY', 'SELL'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setSignalFilter(f)}
                className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                  signalFilter === f
                    ? f === 'BUY'
                      ? 'bg-[#00e5a020] text-[#00e5a0] border border-[#00e5a040]'
                      : f === 'SELL'
                      ? 'bg-[#ff3b5c20] text-[#ff3b5c] border border-[#ff3b5c40]'
                      : 'bg-[#00e5ff20] text-[#00e5ff] border border-[#00e5ff40]'
                    : 'text-[var(--text-muted)] border border-[var(--border-dim)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {/* Sort options */}
          <div className="flex gap-1 ml-auto">
            {SORT_OPTIONS.map((s) => (
              <button
                key={s.key}
                onClick={() => setSortBy(s.key)}
                className={`px-2 py-0.5 text-[9px] font-mono rounded transition-all ${
                  sortBy === s.key
                    ? 'bg-[#00e5ff15] text-[#00e5ff]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Loading state */}
        {loading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3">
            <div
              className="w-6 h-6 border-2 rounded-full animate-spin"
              style={{ borderColor: '#00e5ff', borderTopColor: 'transparent' }}
            />
            <span className="text-[10px] font-mono text-[var(--text-muted)] tracking-widest">
              SCANNING FOR SPRINGBOARD SETUPS...
            </span>
          </div>
        )}

        {/* Error state */}
        {error && !loading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-2">
            <span className="text-[#ff3b5c] text-xs font-mono">{error}</span>
            <button
              onClick={runScan}
              className="text-[10px] font-mono text-[#00e5ff] hover:underline"
            >
              Retry Scan
            </button>
          </div>
        )}

        {/* Empty state (before first scan) */}
        {!scanResult && !loading && !error && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
            <div className="text-4xl opacity-20">&#x21F1;</div>
            <div>
              <h2
                className="text-sm font-bold tracking-wider mb-1"
                style={{ color: '#00e5ff', textShadow: '0 0 10px rgba(0,229,255,0.2)' }}
              >
                SPRINGBOARD SCANNER
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Month-low bounce + week-high breakout detector
              </p>
              <p className="text-[10px] text-[var(--text-faint)] mt-1">
                Finds stocks bouncing off support with momentum confirmation
              </p>
            </div>
            <button
              onClick={runScan}
              className="mt-2 px-4 py-1.5 text-[10px] font-bold rounded transition-all"
              style={{
                backgroundColor: '#00e5ff20',
                color: '#00e5ff',
                border: '1px solid #00e5ff40',
              }}
            >
              RUN SCAN
            </button>
          </div>
        )}

        {/* Results table */}
        {scanResult && !loading && (
          <>
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-[11px] font-mono">
                <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                  <tr className="text-[9px] text-[var(--text-muted)] uppercase tracking-wider border-b border-[var(--border-dim)]">
                    <th className="px-3 py-2 text-left">Ticker</th>
                    <th className="px-2 py-2 text-center">Signal</th>
                    <th className="px-2 py-2 text-center">Score</th>
                    <th className="px-2 py-2 text-center">Grade</th>
                    <th className="px-2 py-2 text-right">Bounce</th>
                    <th className="px-2 py-2 text-right">Breakout</th>
                    <th className="px-2 py-2 text-right">Vol Ratio</th>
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
                    filteredResults.map((r) => (
                      <tr
                        key={r.ticker}
                        onClick={() => setSelectedTicker(r.ticker)}
                        className={`border-b border-[#1e1e2e10] cursor-pointer transition-all duration-150 ${
                          selectedTicker === r.ticker
                            ? 'bg-[#00e5ff08] border-l-2 border-l-[#00e5ff]'
                            : 'hover:bg-[var(--hover-overlay)]'
                        }`}
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[var(--text-primary)] font-bold">{r.ticker}</span>
                            <span className="text-[9px] text-[var(--text-muted)]">
                              ${r.current_close.toFixed(2)}
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-2 text-center">
                          <SignalBadge signal={r.signal} />
                        </td>
                        <td className="px-2 py-2">
                          <ScoreBar score={r.springboard_score} />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <QualityBadge quality={r.setup_quality} />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <span
                            className="text-[10px]"
                            style={{
                              color:
                                r.bounce_proximity <= 0.5
                                  ? '#00e5a0'
                                  : r.bounce_proximity <= 1.0
                                  ? '#00e5ff'
                                  : '#8888a0',
                            }}
                          >
                            {r.bounce_proximity.toFixed(2)}%
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <span
                            className="text-[10px]"
                            style={{
                              color:
                                r.breakout_strength >= 2.0
                                  ? '#00e5a0'
                                  : r.breakout_strength >= 1.0
                                  ? '#00e5ff'
                                  : '#8888a0',
                            }}
                          >
                            {r.breakout_strength.toFixed(2)}%
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <span
                            className="text-[10px]"
                            style={{
                              color:
                                r.volume_ratio >= 1.5
                                  ? '#00e5a0'
                                  : r.volume_ratio >= 1.0
                                  ? '#e2e2e8'
                                  : '#ff3b5c',
                            }}
                          >
                            {r.volume_ratio.toFixed(2)}x
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Detail panel */}
            {detailData && (
              <DetailPanel
                data={detailData}
                onClose={() => setSelectedTicker(null)}
              />
            )}
          </>
        )}
      </div>

      {/* Status bar */}
      <div className="px-4 py-1 border-t border-[var(--border-dim)] flex items-center justify-between text-[9px] font-mono text-[var(--text-faint)]">
        <span>
          SPRINGBOARD | Bounce &le; 2% from month low/high | Close vs prev week high/low |{' '}
          {universe.toUpperCase()}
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
