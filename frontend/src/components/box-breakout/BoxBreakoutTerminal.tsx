'use client';
import { useState, useEffect, useCallback } from 'react';
import { api, type BoxAssessResponse, type BoxFactor, type FakeoutCheck, type BoxInsight } from '@/lib/api';
import { useStore } from '@/lib/store';

const ACCENT = '#f59e0b'; // amber

// ── Score Gauge ─────────────────────────────────────────────────

function ScoreGauge({ score, label }: { score: number; label: string }) {
  const size = 140;
  const radius = size / 2 - 16;
  const cx = size / 2;
  const cy = size / 2;
  const startAngle = -135;
  const endAngle = startAngle + (score / 100) * 270;
  const bgEnd = startAngle + 270;

  const polar = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };
  const arc = (start: number, end: number) => {
    const s = polar(start); const e = polar(end);
    return `M ${s.x} ${s.y} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${e.x} ${e.y}`;
  };

  const color = score >= 65 ? '#10b981' : score >= 45 ? '#f59e0b' : '#ff3b5c';

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size * 0.65} viewBox={`0 0 ${size} ${size * 0.7}`}>
        <path d={arc(startAngle, bgEnd)} fill="none" stroke="#1e1e2e" strokeWidth="8" strokeLinecap="round" />
        {score > 0 && <path d={arc(startAngle, endAngle)} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 8px ${color})` }} />}
      </svg>
      <span className="text-3xl font-bold font-mono -mt-3" style={{ color, textShadow: `0 0 12px ${color}40` }}>{score.toFixed(0)}</span>
      <span className="text-[10px] font-mono font-bold tracking-wider mt-1" style={{ color }}>{label}</span>
    </div>
  );
}

// ── Position Badge ──────────────────────────────────────────────

function PositionBadge({ position, pct }: { position: string; pct: number }) {
  const cfg: Record<string, { color: string; bg: string }> = {
    ABOVE_PDH: { color: '#10b981', bg: 'rgba(16,185,129,0.12)' },
    AT_PDH: { color: '#10b981', bg: 'rgba(16,185,129,0.08)' },
    INSIDE_BOX: { color: '#6366f1', bg: 'rgba(99,102,241,0.12)' },
    AT_PDL: { color: '#ff3b5c', bg: 'rgba(255,59,92,0.08)' },
    BELOW_PDL: { color: '#ff3b5c', bg: 'rgba(255,59,92,0.12)' },
  };
  const c = cfg[position] || cfg.INSIDE_BOX;
  return (
    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider" style={{ color: c.color, backgroundColor: c.bg }}>
      {position.replace(/_/g, ' ')} ({pct.toFixed(0)}%)
    </span>
  );
}

// ── Factor Bar ──────────────────────────────────────────────────

function FactorBar({ factor }: { factor: BoxFactor }) {
  const maxW = factor.weight;
  const normalized = maxW > 0 ? (factor.score / maxW) * 100 : 0;
  const isPositive = factor.score >= 0;
  const barColor = isPositive ? '#10b981' : '#ff3b5c';
  const barWidth = Math.min(Math.abs(normalized), 100);

  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between">
        <span className="text-[9px] font-mono text-[var(--text-secondary)]">{factor.name}</span>
        <span className="text-[9px] font-mono font-bold" style={{ color: barColor }}>
          {factor.score > 0 ? '+' : ''}{factor.score}/{factor.weight}
        </span>
      </div>
      <div className="h-1.5 bg-[var(--bg-primary)] rounded-full overflow-hidden relative">
        <div className="absolute top-0 left-1/2 w-px h-full bg-[var(--border-dim)]" />
        {isPositive ? (
          <div className="absolute top-0 left-1/2 h-full rounded-r-full" style={{ width: `${barWidth / 2}%`, backgroundColor: barColor, boxShadow: `0 0 4px ${barColor}` }} />
        ) : (
          <div className="absolute top-0 h-full rounded-l-full" style={{ width: `${barWidth / 2}%`, right: '50%', backgroundColor: barColor, boxShadow: `0 0 4px ${barColor}` }} />
        )}
      </div>
      <span className="text-[8px] font-mono text-[var(--text-muted)]">{factor.label}</span>
    </div>
  );
}

// ── Trade Setup Card ────────────────────────────────────────────

function TradeCard({ trade, atr }: { trade: BoxAssessResponse['assessment']['trade']; atr: number }) {
  if (trade.direction === 'NO_TRADE') {
    return (
      <div className="bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-4 flex items-center justify-center">
        <span className="text-[11px] font-mono text-[var(--text-muted)]">NO TRADE SETUP — Score outside thresholds or position unclear</span>
      </div>
    );
  }

  const isLong = trade.direction === 'LONG_BREAK' || trade.direction === 'FADE_LONG';
  const dirColor = isLong ? '#10b981' : '#ff3b5c';
  const dirLabel = trade.direction.replace(/_/g, ' ');

  return (
    <div className="bg-[var(--bg-primary)] rounded-lg border border-[var(--border-dim)] p-4">
      <div className="flex items-center gap-3 mb-3">
        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider" style={{ color: dirColor, backgroundColor: `${dirColor}15` }}>{dirLabel}</span>
        <span className="text-[9px] font-mono text-[var(--text-muted)]">ATR: {atr.toFixed(2)}</span>
        {trade.reward_risk_ratio != null && (
          <span className="text-[9px] font-mono text-[var(--text-muted)] ml-auto">R:R = {trade.reward_risk_ratio.toFixed(1)}x</span>
        )}
      </div>
      <div className="grid grid-cols-5 gap-4">
        {[
          { label: 'ENTRY', value: trade.entry, color: dirColor },
          { label: 'STOP', value: trade.stop_loss, color: '#ff3b5c' },
          { label: 'TARGET 1', value: trade.target_1, color: '#10b981' },
          { label: 'TARGET 2', value: trade.target_2, color: '#10b981' },
          { label: 'RISK', value: trade.risk, color: '#ff3b5c' },
        ].map(m => (
          <div key={m.label} className="flex flex-col items-center">
            <span className="text-[8px] font-mono text-[var(--text-muted)] tracking-wider">{m.label}</span>
            <span className="text-sm font-mono font-bold" style={{ color: m.color, textShadow: `0 0 6px ${m.color}30` }}>
              {m.value != null ? `₹${m.value.toFixed(2)}` : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Fakeout Checklist ───────────────────────────────────────────

function FakeoutPanel({ fakeout }: { fakeout: BoxAssessResponse['assessment']['fakeout'] }) {
  const riskColor = { EXTREME: '#ff3b5c', HIGH: '#f59e0b', MODERATE: '#ffb347', LOW: '#10b981' }[fakeout.risk_label] || '#8888a0';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">FAKEOUT RISK</span>
        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold" style={{ color: riskColor, backgroundColor: `${riskColor}15` }}>
          {fakeout.risk_label} ({fakeout.triggered_count}/{fakeout.total_checks})
        </span>
      </div>
      <div className="space-y-1">
        {fakeout.checklist.map((check: FakeoutCheck) => (
          <div key={check.check} className="flex items-center gap-2 py-1 px-2 rounded" style={{ backgroundColor: check.triggered ? 'rgba(255,59,92,0.06)' : 'transparent' }}>
            <div className="w-3 h-3 rounded-full flex items-center justify-center text-[8px] font-bold" style={{ backgroundColor: check.triggered ? '#ff3b5c20' : '#10b98120', color: check.triggered ? '#ff3b5c' : '#10b981' }}>
              {check.triggered ? '!' : '\u2713'}
            </div>
            <span className="text-[9px] font-mono text-[var(--text-secondary)] flex-1">{check.check}</span>
            <span className="text-[8px] font-mono text-[var(--text-muted)]">{check.rationale}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Box Visualization ───────────────────────────────────────────

function BoxDiagram({ box, position, ltp }: { box: BoxAssessResponse['assessment']['box']; position: string; ltp: number }) {
  const range = box.pdh - box.pdl;
  const margin = range * 0.3;
  const top = box.pdh + margin;
  const bottom = box.pdl - margin;
  const totalRange = top - bottom;

  const priceToPct = (p: number) => ((top - p) / totalRange) * 100;

  const pdhPct = priceToPct(box.pdh);
  const pdlPct = priceToPct(box.pdl);
  const ltpPct = priceToPct(ltp);
  const midPct = priceToPct(box.box_midpoint);

  const ltpColor = position.includes('ABOVE') || position.includes('AT_PDH') ? '#10b981' : position.includes('BELOW') || position.includes('AT_PDL') ? '#ff3b5c' : '#6366f1';

  return (
    <div className="relative w-full h-full min-h-[180px]" style={{ background: 'var(--bg-primary)' }}>
      {/* Box fill */}
      <div className="absolute left-8 right-8 border border-[var(--border-dim)] rounded" style={{ top: `${pdhPct}%`, height: `${pdlPct - pdhPct}%`, backgroundColor: 'rgba(99,102,241,0.06)' }} />

      {/* PDH line */}
      <div className="absolute left-0 right-0 flex items-center" style={{ top: `${pdhPct}%` }}>
        <span className="text-[8px] font-mono text-[#10b981] w-8 text-right pr-1">PDH</span>
        <div className="flex-1 border-t border-dashed border-[#10b98150]" />
        <span className="text-[8px] font-mono text-[#10b981] w-14 text-left pl-1">₹{box.pdh.toFixed(2)}</span>
      </div>

      {/* Midpoint */}
      <div className="absolute left-0 right-0 flex items-center" style={{ top: `${midPct}%` }}>
        <span className="text-[8px] font-mono text-[var(--text-muted)] w-8 text-right pr-1">MID</span>
        <div className="flex-1 border-t border-dotted border-[var(--border-dim)]" />
        <span className="text-[8px] font-mono text-[var(--text-muted)] w-14 text-left pl-1">₹{box.box_midpoint.toFixed(2)}</span>
      </div>

      {/* PDL line */}
      <div className="absolute left-0 right-0 flex items-center" style={{ top: `${pdlPct}%` }}>
        <span className="text-[8px] font-mono text-[#ff3b5c] w-8 text-right pr-1">PDL</span>
        <div className="flex-1 border-t border-dashed border-[#ff3b5c50]" />
        <span className="text-[8px] font-mono text-[#ff3b5c] w-14 text-left pl-1">₹{box.pdl.toFixed(2)}</span>
      </div>

      {/* LTP marker */}
      <div className="absolute left-8 right-8 flex items-center" style={{ top: `${Math.max(2, Math.min(98, ltpPct))}%` }}>
        <div className="flex-1 h-0.5 rounded" style={{ backgroundColor: ltpColor, boxShadow: `0 0 6px ${ltpColor}` }} />
        <span className="text-[10px] font-mono font-bold ml-1" style={{ color: ltpColor }}>₹{ltp.toFixed(2)}</span>
      </div>
    </div>
  );
}

// ── Insights Panel ─────────────────────────────────────────────

function InsightsPanel({ insights }: { insights: BoxInsight[] }) {
  const sentimentColors: Record<string, { color: string; bg: string; border: string }> = {
    bullish: { color: '#10b981', bg: 'rgba(16,185,129,0.06)', border: '#10b98140' },
    bearish: { color: '#ff3b5c', bg: 'rgba(255,59,92,0.06)', border: '#ff3b5c40' },
    warning: { color: '#f59e0b', bg: 'rgba(245,158,11,0.06)', border: '#f59e0b40' },
    neutral: { color: '#6366f1', bg: 'rgba(99,102,241,0.06)', border: '#6366f140' },
  };

  const iconMap: Record<string, string> = {
    arrow_upward: '↑',
    arrow_downward: '↓',
    horizontal_rule: '━',
    crop_square: '□',
    verified: '✓',
    warning: '⚠',
    help_outline: '?',
    hourglass_empty: '⏳',
    local_gas_station: '⛽',
    battery_alert: '🔋',
    trending_up: '📈',
    swap_vert: '↕',
    remove: '—',
    bar_chart: '📊',
    shield: '🛡',
    error_outline: '⚠',
    dangerous: '🚨',
    north_east: '↗',
    south_east: '↘',
    south_west: '↙',
    north_west: '↖',
    do_not_disturb: '⊘',
    hourglass_top: '⏳',
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">ACTIONABLE INSIGHTS</span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">({insights.length})</span>
      </div>
      {insights.map((insight, i) => {
        const s = sentimentColors[insight.sentiment] || sentimentColors.neutral;
        return (
          <div
            key={`${insight.type}-${i}`}
            className="rounded-lg p-3 transition-all hover:brightness-110"
            style={{
              backgroundColor: s.bg,
              borderLeft: `3px solid ${s.border}`,
            }}
          >
            <div className="flex items-center gap-2 mb-1">
              <span className="text-sm">{iconMap[insight.icon] || '•'}</span>
              <span className="text-[10px] font-mono font-bold tracking-wide" style={{ color: s.color }}>
                {insight.title}
              </span>
            </div>
            <p className="text-[10px] font-mono text-[var(--text-secondary)] leading-relaxed pl-6">
              {insight.text}
            </p>
          </div>
        );
      })}
    </div>
  );
}

// ── Main Terminal ───────────────────────────────────────────────

export default function BoxBreakoutTerminal() {
  const { activeTicker } = useStore();
  const [results, setResults] = useState<BoxAssessResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFno, setIsFno] = useState(false);

  const runAssess = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const data = await api.assessBox({ ticker: activeTicker, is_fno: isFno });
      setResults(data);
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Assessment failed'); } finally { setLoading(false); }
  }, [activeTicker, isFno]);

  useEffect(() => { if (results && results.ticker !== activeTicker) setResults(null); }, [activeTicker, results]);

  // Auto-run on ticker change
  useEffect(() => { runAssess(); }, [activeTicker]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = results?.assessment;

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#f59e0b]" style={{ boxShadow: '0 0 8px #f59e0b' }} />
          <span className="text-[#f59e0b] font-mono font-bold text-sm tracking-widest" style={{ textShadow: '0 0 10px rgba(245,158,11,0.3)' }}>BOX BREAKOUT</span>
        </div>
        <div className="w-px h-4 bg-[var(--border-dim)]" />
        <span className="text-[#f59e0b] font-mono text-sm font-bold">{activeTicker}</span>
        {results && a && (
          <>
            <div className="w-px h-4 bg-[var(--border-dim)]" />
            <span className="text-[10px] font-mono text-[var(--text-primary)]">₹{results.ltp.toFixed(2)}</span>
            <PositionBadge position={a.position.position} pct={a.position.position_pct} />
            <span className="text-[10px] font-mono text-[var(--text-muted)]">PDH ₹{a.box.pdh.toFixed(2)} | PDL ₹{a.box.pdl.toFixed(2)}</span>
          </>
        )}

        <div className="ml-auto flex items-center gap-3">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={isFno} onChange={e => setIsFno(e.target.checked)} className="w-3 h-3 accent-[#f59e0b]" />
            <span className="text-[9px] font-mono text-[var(--text-muted)]">F&O</span>
          </label>
          <button onClick={runAssess} disabled={loading} className={`px-4 py-1 rounded text-[10px] font-mono font-bold tracking-wider transition-all ${loading ? 'bg-[var(--bg-elevated)] text-[var(--text-muted)]' : 'bg-[#f59e0b20] text-[#f59e0b] border border-[#f59e0b40] hover:bg-[#f59e0b30]'}`}>
            {loading ? 'ASSESSING...' : 'ASSESS'}
          </button>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 overflow-hidden min-h-0">
        {results && a ? (
          <div className="h-full flex">
            {/* LEFT: Score + Box diagram */}
            <div className="w-[280px] flex flex-col bg-[var(--bg-primary)] border-r border-[var(--border-dim)] overflow-y-auto">
              <div className="px-4 py-4 flex flex-col items-center border-b border-[var(--border-dim)]">
                <ScoreGauge score={a.breakout_score} label={a.score_label} />
                <div className="mt-3 text-[9px] font-mono text-[var(--text-muted)]">BREAKOUT SCORE</div>
              </div>

              {/* Box diagram */}
              <div className="px-4 py-3 border-b border-[var(--border-dim)]">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">BOX LEVELS</span>
                <div className="mt-2 h-[180px]">
                  <BoxDiagram box={a.box} position={a.position.position} ltp={results.ltp} />
                </div>
              </div>

              {/* Key metrics */}
              <div className="px-4 py-3 space-y-1.5">
                {[
                  { label: 'Box Range', value: `₹${a.box.box_range.toFixed(2)}` },
                  { label: 'ADR (10)', value: `₹${a.box.adr_10.toFixed(2)}` },
                  { label: 'ADR Consumed', value: `${(a.box.adr_consumed * 100).toFixed(0)}%`, warn: a.box.adr_consumed > 1 },
                  { label: 'ATR (14)', value: `₹${a.atr.toFixed(2)}` },
                ].map(m => (
                  <div key={m.label} className="flex justify-between">
                    <span className="text-[9px] font-mono text-[var(--text-muted)]">{m.label}</span>
                    <span className={`text-[10px] font-mono font-bold ${m.warn ? 'text-[#ff3b5c]' : 'text-[var(--text-primary)]'}`}>{m.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* RIGHT: Insights + Factors + Trade + Fakeout */}
            <div className="flex-1 flex flex-col p-3 gap-3 overflow-y-auto">
              {/* Actionable Insights */}
              {a.insights && a.insights.length > 0 && (
                <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-4" style={{ boxShadow: '0 0 30px rgba(245,158,11,0.05)' }}>
                  <InsightsPanel insights={a.insights} />
                </div>
              )}

              {/* Factors */}
              <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-4" style={{ boxShadow: '0 0 30px rgba(245,158,11,0.03)' }}>
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider">SCORING FACTORS ({a.is_fno ? '8 F&O' : '6 NON-F&O'})</span>
                <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
                  {a.factors.map(f => <FactorBar key={f.name} factor={f} />)}
                </div>
              </div>

              {/* Trade setup */}
              <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-4">
                <span className="text-[9px] font-mono text-[var(--text-muted)] tracking-wider mb-3 block">TRADE SETUP</span>
                <TradeCard trade={a.trade} atr={a.atr} />
              </div>

              {/* Fakeout checklist */}
              <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-dim)] p-4">
                <FakeoutPanel fakeout={a.fakeout} />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 h-full flex items-center justify-center bg-[var(--bg-surface)]">
            {loading ? (
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 border-2 border-[#f59e0b] border-t-transparent rounded-full animate-spin" />
                <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">ANALYZING PDH/PDL...</span>
              </div>
            ) : error ? (
              <span className="text-[11px] font-mono text-[#ff3b5c]">{error}</span>
            ) : (
              <div className="text-center">
                <div className="text-4xl mb-3 opacity-15">&square;</div>
                <span className="text-[11px] font-mono text-[var(--text-muted)] tracking-wider">Loading box assessment...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Status bar */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-[var(--bg-primary)] border-t border-[var(--border-dim)]">
        <span className="text-[9px] font-mono text-[var(--text-faint)]">BOX BREAKOUT | PDH/PDL | {isFno ? '8-FACTOR F&O' : '6-FACTOR'} | FAKEOUT CHECKLIST</span>
        <span className="text-[9px] font-mono text-[var(--text-faint)]">
          {a ? `Score: ${a.breakout_score.toFixed(0)} (${a.score_label}) | ${a.position.position} | Fakeout: ${a.fakeout.risk_label}` : 'Ready'}
        </span>
      </div>
    </div>
  );
}
