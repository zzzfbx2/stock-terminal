'use client';
import { useState, useEffect } from 'react';
import { api, type Snapshot } from '@/lib/api';
import { useStore } from '@/lib/store';
import GlowCard from '@/components/ui/GlowCard';

const PRESETS = [
  { key: 'top_gainers', label: 'Gainers', icon: '▲' },
  { key: 'top_losers', label: 'Losers', icon: '▼' },
  { key: 'high_volume', label: 'High Vol', icon: '◆' },
  { key: 'gap_up', label: 'Gap Up', icon: '⬆' },
  { key: 'gap_down', label: 'Gap Down', icon: '⬇' },
];

export default function ScannerPanel() {
  const [activeScan, setActiveScan] = useState('top_gainers');
  const [results, setResults] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const { setActiveTicker } = useStore();

  useEffect(() => {
    const runScan = async () => {
      setLoading(true);
      try {
        const data = await api.runScan(activeScan);
        setResults(data.results || []);
      } catch (e) {
        console.error('Scan error:', e);
        setResults([]);
      } finally {
        setLoading(false);
      }
    };

    runScan();
    const interval = setInterval(runScan, 30_000);
    return () => clearInterval(interval);
  }, [activeScan]);

  return (
    <GlowCard className="h-full overflow-hidden" noPadding>
      <div className="px-3 py-2 border-b border-[var(--border-dim)]">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">Scanner</h3>
        <div className="flex gap-1 flex-wrap">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => setActiveScan(p.key)}
              className={`px-2 py-1 text-[10px] font-mono rounded transition-all duration-200 ${
                activeScan === p.key
                  ? 'bg-[#4d7cff20] text-[#4d7cff] shadow-[0_0_6px_rgba(77,124,255,0.2)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {p.icon} {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-y-auto h-[calc(100%-76px)]">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <div className="w-4 h-4 border-2 border-[#4d7cff] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : results.length === 0 ? (
          <div className="text-center py-8 text-xs text-[var(--text-muted)]">No results</div>
        ) : (
          <table className="w-full text-xs font-mono">
            <thead className="sticky top-0 bg-[var(--bg-surface)]">
              <tr className="text-[var(--text-muted)] border-b border-[var(--border-dim)]">
                <th className="text-left px-3 py-1.5">Ticker</th>
                <th className="text-right px-3 py-1.5">Price</th>
                <th className="text-right px-3 py-1.5">Chg%</th>
                <th className="text-right px-3 py-1.5">Vol</th>
              </tr>
            </thead>
            <tbody>
              {results.slice(0, 20).map((r) => {
                const isUp = (r.change_percent ?? 0) >= 0;
                return (
                  <tr
                    key={r.ticker}
                    onClick={() => setActiveTicker(r.ticker)}
                    className="border-b border-[#1e1e2e10] cursor-pointer hover:bg-[var(--hover-overlay)] transition-colors"
                  >
                    <td className="px-3 py-1.5 text-[var(--text-primary)] font-medium">{r.ticker}</td>
                    <td className="px-3 py-1.5 text-right text-[var(--text-primary)]">
                      ${r.close?.toFixed(2) ?? '—'}
                    </td>
                    <td
                      className="px-3 py-1.5 text-right"
                      style={{ color: isUp ? '#00e5a0' : '#ff3b5c' }}
                    >
                      {isUp ? '+' : ''}{r.change_percent?.toFixed(2) ?? '0.00'}%
                    </td>
                    <td className="px-3 py-1.5 text-right text-[var(--text-secondary)]">
                      {r.volume ? `${(r.volume / 1e6).toFixed(1)}M` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </GlowCard>
  );
}
