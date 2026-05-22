'use client';
import { useEffect, useState } from 'react';
import { useStore } from '@/lib/store';
import { api, type Snapshot } from '@/lib/api';
import GlowCard from '@/components/ui/GlowCard';

export default function Watchlist() {
  const { watchlist, activeTicker, setActiveTicker, watchlistData, updateSnapshot, removeFromWatchlist } = useStore();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch default overview tickers
        const data = await api.getOverview();
        const fetched = new Set<string>();
        data.watchlist?.forEach((s: Snapshot) => {
          if (s.ticker) {
            updateSnapshot(s.ticker, s);
            fetched.add(s.ticker);
          }
        });

        // Fetch individual snapshots for any watchlist tickers not in overview
        const missing = watchlist.filter((t) => !fetched.has(t));
        if (missing.length > 0) {
          const results = await Promise.allSettled(
            missing.map((t) => api.getSnapshot(t))
          );
          results.forEach((r) => {
            if (r.status === 'fulfilled' && r.value?.ticker) {
              updateSnapshot(r.value.ticker, r.value);
            }
          });
        }
      } catch (e) {
        console.error('Watchlist error:', e);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 15_000);
    return () => clearInterval(interval);
  }, [updateSnapshot, watchlist]);

  return (
    <GlowCard className="h-full overflow-hidden" noPadding>
      <div className="px-3 py-2 border-b border-[var(--border-dim)] flex items-center justify-between">
        <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">Watchlist</h3>
        <span className="text-[10px] text-[var(--text-muted)]">{watchlist.length} tickers</span>
      </div>
      <div className="overflow-y-auto h-[calc(100%-36px)]">
        {watchlist.map((ticker) => {
          const snap = watchlistData[ticker];
          const isActive = ticker === activeTicker;
          const change = snap?.change_percent ?? 0;
          const isUp = change >= 0;

          return (
            <div
              key={ticker}
              className={`group relative w-full transition-all duration-150 border-l-2 ${
                isActive
                  ? 'bg-[#4d7cff0a] border-l-[#4d7cff]'
                  : 'border-l-transparent hover:bg-[var(--hover-overlay)]'
              }`}
            >
              <button
                onClick={() => setActiveTicker(ticker)}
                className="w-full px-3 py-2 flex items-center justify-between text-left"
              >
                <div>
                  <span className={`text-sm font-mono font-medium ${isActive ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
                    {ticker}
                  </span>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono text-[var(--text-primary)]">
                    {snap?.close ? `$${snap.close.toFixed(2)}` : '—'}
                  </div>
                  <div
                    className="text-xs font-mono"
                    style={{
                      color: isUp ? '#00e5a0' : '#ff3b5c',
                      textShadow: `0 0 6px ${isUp ? 'rgba(0,229,160,0.3)' : 'rgba(255,59,92,0.3)'}`,
                    }}
                  >
                    {isUp ? '+' : ''}{change.toFixed(2)}%
                  </div>
                </div>
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); removeFromWatchlist(ticker); }}
                className="absolute right-1 top-1 w-4 h-4 rounded flex items-center justify-center text-[10px] text-[var(--text-muted)] hover:text-[#ff3b5c] hover:bg-[#ff3b5c15] opacity-0 group-hover:opacity-100 transition-all"
                title="Remove from watchlist"
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </GlowCard>
  );
}
