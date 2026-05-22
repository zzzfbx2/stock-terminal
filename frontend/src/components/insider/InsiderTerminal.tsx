'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import {
  api,
  type InsiderAlphaScore,
  type InsiderPurchase,
  type InsiderCluster,
  type InsiderStats,
} from '@/lib/api';

const SECTORS = [
  'All Sectors',
  'Communication Services',
  'Consumer Discretionary',
  'Consumer Staples',
  'Energy',
  'Financials',
  'Health Care',
  'Industrials',
  'Information Technology',
  'Materials',
  'Real Estate',
  'Utilities',
];

function formatValue(val: number): string {
  if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
  if (val >= 1e3) return `$${(val / 1e3).toFixed(0)}K`;
  return `$${val.toFixed(0)}`;
}

function formatDate(d: string): string {
  if (!d) return '—';
  const parts = d.split('-');
  if (parts.length !== 3) return d;
  return `${parts[0].slice(2)}-${parts[1]}-${parts[2]}`;
}

function timeAgo(dateStr: string): string {
  if (!dateStr) return '';
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return '1d ago';
  if (diffDays < 30) return `${diffDays}d ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

function AlphaBar({ score }: { score: number }) {
  const width = Math.max(0, Math.min(100, score));
  const getColor = (s: number) => {
    if (s >= 80) return '#00e5a0';
    if (s >= 60) return '#7ddf64';
    if (s >= 40) return '#c8e600';
    if (s >= 20) return '#ffb347';
    return '#ff3b5c';
  };
  return (
    <div className="flex items-center gap-2">
      <div className="w-24 h-3 bg-[var(--bg-primary)] rounded-sm overflow-hidden border border-[var(--border-dim)]">
        <div
          className="h-full rounded-sm transition-all duration-500"
          style={{
            width: `${width}%`,
            background: `linear-gradient(90deg, ${getColor(score)}88, ${getColor(score)})`,
            boxShadow: `0 0 8px ${getColor(score)}40`,
          }}
        />
      </div>
      <span
        className="font-mono text-xs font-bold min-w-[28px]"
        style={{ color: getColor(score) }}
      >
        {score.toFixed(0)}
      </span>
    </div>
  );
}

function TickerBadge({ ticker }: { ticker: string }) {
  return (
    <span className="inline-block px-2 py-0.5 bg-[#4dd8e815] border border-[#4dd8e830] rounded text-[#4dd8e8] font-mono text-xs font-bold tracking-wider">
      {ticker}
    </span>
  );
}

export default function InsiderTerminal() {
  const [leaderboard, setLeaderboard] = useState<InsiderAlphaScore[]>([]);
  const [feed, setFeed] = useState<InsiderPurchase[]>([]);
  const [clusters, setClusters] = useState<InsiderCluster[]>([]);
  const [conviction, setConviction] = useState<InsiderPurchase[]>([]);
  const [stats, setStats] = useState<InsiderStats | null>(null);
  const [activeSector, setActiveSector] = useState('All Sectors');
  const [feedFilter, setFeedFilter] = useState('');
  const [timer, setTimer] = useState(0);
  const [loading, setLoading] = useState(true);
  const [bottomTab, setBottomTab] = useState<'conviction' | 'clusters'>('conviction');
  const timerRef = useRef<ReturnType<typeof setInterval>>(undefined);

  const fetchData = useCallback(async () => {
    try {
      const [lb, fd, cl, cv, st] = await Promise.allSettled([
        api.getInsiderLeaderboard(
          activeSector === 'All Sectors' ? undefined : activeSector
        ),
        api.getInsiderFeed(50),
        api.getInsiderClusters(14),
        api.getInsiderConviction(20),
        api.getInsiderStats(),
      ]);
      if (lb.status === 'fulfilled') setLeaderboard(lb.value.results);
      if (fd.status === 'fulfilled') setFeed(fd.value.results);
      if (cl.status === 'fulfilled') setClusters(cl.value.results);
      if (cv.status === 'fulfilled') setConviction(cv.value.results);
      if (st.status === 'fulfilled') setStats(st.value);
      setLoading(false);
    } catch {
      setLoading(false);
    }
  }, [activeSector]);

  useEffect(() => {
    fetchData();
    // Auto-refresh every 30 seconds
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // Refresh timer
  useEffect(() => {
    setTimer(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setTimer((t) => t + 1), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [leaderboard]);

  const pipelineProgress = stats
    ? stats.fetch_total > 0
      ? Math.round((stats.fetch_done / stats.fetch_total) * 100)
      : 0
    : 0;

  return (
    <div className="h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <span className="text-[#4dd8e8] font-mono font-bold text-sm tracking-widest">
            [ INSIDER ALPHA ]
          </span>
          <span className="text-[#6a6a80] font-mono text-xs tracking-wider">
            TERMINAL
          </span>
          <span className="flex items-center gap-1 px-2 py-0.5 bg-[#00e5a020] border border-[#00e5a040] rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00e5a0] animate-pulse" />
            <span className="text-[#00e5a0] text-[10px] font-mono font-bold tracking-wider">
              LIVE
            </span>
          </span>
        </div>

        <div className="flex items-center gap-4 ml-4 text-[10px] font-mono text-[var(--text-muted)] tracking-wider">
          <span>DATA: SEC FORM 4 FILINGS</span>
          <span className="text-[var(--text-secondary)]">|</span>
          <span>
            <span className="text-[var(--text-primary)]">
              {stats?.total_purchases?.toLocaleString() || '—'}
            </span>{' '}
            PURCHASES
          </span>
          <span className="text-[var(--text-secondary)]">|</span>
          <span>
            <span className="text-[var(--text-primary)]">
              {stats?.total_stocks || '—'}
            </span>{' '}
            S&P 500 STOCKS
          </span>
          <span className="text-[var(--text-secondary)]">|</span>
          <span>5-YEAR LOOKBACK</span>
        </div>

        {pipelineProgress > 0 && pipelineProgress < 100 && (
          <div className="ml-auto flex items-center gap-2">
            <div className="w-20 h-1.5 bg-[var(--border-dim)] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#4d7cff] rounded-full transition-all"
                style={{ width: `${pipelineProgress}%` }}
              />
            </div>
            <span className="text-[10px] font-mono text-[#4d7cff]">
              {pipelineProgress}%
            </span>
          </div>
        )}
      </div>

      {/* Sector Filter Bar */}
      <div className="flex items-center gap-1 px-4 py-1.5 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] overflow-x-auto">
        {SECTORS.map((s) => (
          <button
            key={s}
            onClick={() => setActiveSector(s)}
            className={`px-3 py-1 text-[10px] font-mono tracking-wider rounded whitespace-nowrap transition-all ${
              activeSector === s
                ? 'bg-[#4dd8e820] text-[#4dd8e8] border border-[#4dd8e840] shadow-[0_0_8px_rgba(77,216,232,0.15)]'
                : 'text-[var(--text-muted)] border border-transparent hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {s.toUpperCase()}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Leaderboard (left ~70%) */}
        <div className="flex-1 flex flex-col border-r border-[var(--border-dim)] min-w-0">
          {/* Leaderboard Header */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-[var(--border-dim)]">
            <div className="flex items-center gap-2">
              <span className="text-[#4d7cff] font-mono text-[10px] font-bold">
                01
              </span>
              <span className="text-[var(--text-primary)] font-mono text-xs tracking-wider font-bold">
                INSIDER ALPHA LEADERBOARD
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 bg-[var(--bg-elevated)] border border-[#2a2a40] rounded text-[10px] font-mono text-[#00e5a0]">
                {leaderboard.length} STOCKS
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">
                CLICK ROW TO FOCUS
              </span>
            </div>
          </div>

          {/* Table */}
          <div className="flex-1 overflow-y-auto">
            {loading && leaderboard.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <div className="text-center">
                  <div className="text-[#4d7cff] font-mono text-sm mb-2 animate-pulse">
                    FETCHING SEC FORM 4 DATA...
                  </div>
                  <div className="text-[var(--text-muted)] font-mono text-[10px]">
                    Scanning S&P 500 insider purchases
                  </div>
                  {stats && stats.fetch_total > 0 && (
                    <div className="mt-3">
                      <div className="w-48 h-1.5 bg-[var(--border-dim)] rounded-full overflow-hidden mx-auto">
                        <div
                          className="h-full bg-[#4d7cff] rounded-full transition-all"
                          style={{ width: `${pipelineProgress}%` }}
                        />
                      </div>
                      <div className="text-[10px] font-mono text-[#4d7cff] mt-1">
                        {stats.fetch_done}/{stats.fetch_total} tickers
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <table className="w-full text-xs font-mono">
                <thead className="sticky top-0 bg-[var(--bg-primary)] z-10">
                  <tr className="text-[var(--text-muted)] text-[10px] tracking-wider border-b border-[var(--border-dim)]">
                    <th className="text-left py-2 px-3 w-8">#</th>
                    <th className="text-left py-2 px-2">TICKER</th>
                    <th className="text-left py-2 px-2">SECTOR</th>
                    <th className="text-left py-2 px-2">CONVICTION</th>
                    <th className="text-right py-2 px-2">BUYS</th>
                    <th className="text-right py-2 px-2">TOTAL VALUE</th>
                    <th className="text-right py-2 px-2">WIN RATE</th>
                    <th className="text-right py-2 px-2">AVG RETURN</th>
                    <th className="text-right py-2 px-3">LAST BUY</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row, idx) => (
                    <tr
                      key={row.ticker}
                      className="border-b border-[var(--border-dim)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer group"
                    >
                      <td className="py-2 px-3 text-[var(--text-muted)]">{idx + 1}</td>
                      <td className="py-2 px-2">
                        <TickerBadge ticker={row.ticker} />
                      </td>
                      <td className="py-2 px-2 text-[#6a6a80] text-[10px]">
                        {row.sector}
                      </td>
                      <td className="py-2 px-2">
                        <div
                          className="flex items-center gap-1.5"
                          title={`Base: ${row.alpha_score?.toFixed(1) ?? '—'} × Cluster: ${row.cluster_multiplier ?? 1}x × GC: ${row.golden_cross_multiplier ?? 1}x = ${(row.conviction_score ?? row.alpha_score)?.toFixed(1)}`}
                        >
                          <AlphaBar score={row.conviction_score ?? row.alpha_score} />
                          {row.has_cluster === 1 && (
                            <span
                              className="px-1 py-0.5 rounded text-[7px] font-mono font-bold whitespace-nowrap"
                              style={{
                                backgroundColor: '#a855f720',
                                border: '1px solid #a855f740',
                                color: '#a855f7',
                              }}
                              title="Multiple insiders bought within 7 days"
                            >
                              2× CLU
                            </span>
                          )}
                          {row.has_golden_cross === 1 && (
                            <span
                              className="px-1 py-0.5 rounded text-[7px] font-mono font-bold whitespace-nowrap"
                              style={{
                                backgroundColor: '#00e5ff20',
                                border: '1px solid #00e5ff40',
                                color: '#00e5ff',
                              }}
                              title="SMA(50) above SMA(200) — Golden Cross active"
                            >
                              1.5× GC
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-primary)]">
                        {row.buy_count}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-primary)]">
                        {formatValue(row.total_value)}
                      </td>
                      <td className="py-2 px-2 text-right">
                        <span
                          className={`${
                            row.win_rate >= 80
                              ? 'text-[#00e5a0]'
                              : row.win_rate >= 50
                                ? 'text-[#c8e600]'
                                : 'text-[#ff3b5c]'
                          }`}
                        >
                          {row.win_rate > 0 ? `${row.win_rate.toFixed(0)}%` : '—'}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right">
                        <span
                          className={
                            row.avg_return > 0
                              ? 'text-[#00e5a0]'
                              : row.avg_return < 0
                                ? 'text-[#ff3b5c]'
                                : 'text-[var(--text-secondary)]'
                          }
                        >
                          {row.avg_return
                            ? `${row.avg_return > 0 ? '+' : ''}${row.avg_return.toFixed(1)}%`
                            : '—'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right text-[#6a6a80]">
                        {formatDate(row.last_buy_date)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Bottom: Conviction Buys / Clusters */}
          <div className="border-t border-[var(--border-dim)]">
            <div className="flex items-center justify-between px-4 py-1.5 border-b border-[var(--border-dim)]">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => setBottomTab('conviction')}
                  className={`flex items-center gap-1 text-[10px] font-mono tracking-wider ${
                    bottomTab === 'conviction'
                      ? 'text-[#4dd8e8]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="text-[#4d7cff] font-bold">04</span>
                  TOP CONVICTION BUYS
                </button>
                <button
                  onClick={() => setBottomTab('clusters')}
                  className={`flex items-center gap-1 text-[10px] font-mono tracking-wider ${
                    bottomTab === 'clusters'
                      ? 'text-[#4dd8e8]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="text-[#4d7cff] font-bold">05</span>
                  CLUSTER BUYS (14D)
                </button>
              </div>
              <span className="px-2 py-0.5 bg-[var(--bg-elevated)] border border-[#2a2a40] rounded text-[10px] font-mono text-[#ffb347]">
                $1M+ PURCHASES
              </span>
            </div>

            <div className="h-32 overflow-y-auto">
              {bottomTab === 'conviction' ? (
                <table className="w-full text-[10px] font-mono">
                  <thead className="sticky top-0 bg-[var(--bg-primary)]">
                    <tr className="text-[var(--text-muted)] tracking-wider">
                      <th className="text-left py-1 px-3">TICKER</th>
                      <th className="text-left py-1 px-2">INSIDER</th>
                      <th className="text-left py-1 px-2">TITLE</th>
                      <th className="text-right py-1 px-2">VALUE</th>
                      <th className="text-right py-1 px-2">SHARES</th>
                      <th className="text-right py-1 px-2">PRICE</th>
                      <th className="text-right py-1 px-2">RETURN</th>
                      <th className="text-right py-1 px-3">DATE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conviction.map((p) => (
                      <tr
                        key={p.id}
                        className="border-b border-[var(--bg-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <td className="py-1 px-3">
                          <TickerBadge ticker={p.ticker} />
                        </td>
                        <td className="py-1 px-2 text-[var(--text-secondary)] max-w-[120px] truncate">
                          {p.insider_name}
                        </td>
                        <td className="py-1 px-2 text-[var(--text-muted)] max-w-[100px] truncate">
                          {p.insider_title || '—'}
                        </td>
                        <td className="py-1 px-2 text-right text-[#ffb347] font-bold">
                          {formatValue(p.total_value)}
                        </td>
                        <td className="py-1 px-2 text-right text-[var(--text-primary)]">
                          {p.shares?.toLocaleString()}
                        </td>
                        <td className="py-1 px-2 text-right text-[var(--text-primary)]">
                          ${p.price_per_share?.toFixed(2)}
                        </td>
                        <td className="py-1 px-2 text-right">
                          {p.forward_return != null ? (
                            <span
                              className={
                                p.forward_return > 0
                                  ? 'text-[#00e5a0]'
                                  : 'text-[#ff3b5c]'
                              }
                            >
                              {p.forward_return > 0 ? '+' : ''}
                              {p.forward_return.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                        <td className="py-1 px-3 text-right text-[#6a6a80]">
                          {formatDate(p.filing_date)}
                        </td>
                      </tr>
                    ))}
                    {conviction.length === 0 && (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-4 text-center text-[var(--text-muted)]"
                        >
                          Loading conviction buys...
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-[10px] font-mono">
                  <thead className="sticky top-0 bg-[var(--bg-primary)]">
                    <tr className="text-[var(--text-muted)] tracking-wider">
                      <th className="text-left py-1 px-3">TICKER</th>
                      <th className="text-left py-1 px-2">SECTOR</th>
                      <th className="text-right py-1 px-2">INSIDERS</th>
                      <th className="text-right py-1 px-2">CLUSTER VALUE</th>
                      <th className="text-left py-1 px-2">NAMES</th>
                      <th className="text-right py-1 px-2">FIRST BUY</th>
                      <th className="text-right py-1 px-3">LAST BUY</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clusters.map((c) => (
                      <tr
                        key={c.ticker}
                        className="border-b border-[var(--bg-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <td className="py-1 px-3">
                          <TickerBadge ticker={c.ticker} />
                        </td>
                        <td className="py-1 px-2 text-[#6a6a80]">
                          {c.sector}
                        </td>
                        <td className="py-1 px-2 text-right text-[#a855f7] font-bold">
                          {c.insider_count}
                        </td>
                        <td className="py-1 px-2 text-right text-[#ffb347]">
                          {formatValue(c.cluster_value)}
                        </td>
                        <td className="py-1 px-2 text-[var(--text-secondary)] max-w-[200px] truncate">
                          {c.insiders}
                        </td>
                        <td className="py-1 px-2 text-right text-[#6a6a80]">
                          {formatDate(c.first_buy)}
                        </td>
                        <td className="py-1 px-3 text-right text-[#6a6a80]">
                          {formatDate(c.last_buy)}
                        </td>
                      </tr>
                    ))}
                    {clusters.length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-4 text-center text-[var(--text-muted)]"
                        >
                          No cluster buys detected in last 14 days
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        {/* Live Purchase Feed (right ~30%) */}
        <div className="w-80 flex flex-col bg-[var(--bg-primary)]">
          <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border-dim)]">
            <div className="flex items-center gap-2">
              <span className="text-[#4d7cff] font-mono text-[10px] font-bold">
                02
              </span>
              <span className="text-[var(--text-primary)] font-mono text-[10px] tracking-wider font-bold">
                LIVE PURCHASE FEED
              </span>
            </div>
            <span className="text-[#00e5a0] font-mono text-[10px] font-bold">
              {feed.length > 0
                ? feed.length.toLocaleString()
                : '—'}
            </span>
          </div>

          {/* Feed Filter */}
          <div className="px-3 py-1.5 border-b border-[var(--border-dim)]">
            <input
              type="text"
              placeholder="FILTER FEED..."
              value={feedFilter}
              onChange={(e) => setFeedFilter(e.target.value.toUpperCase())}
              className="w-full px-2 py-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none focus:border-[#4d7cff40]"
            />
          </div>

          {/* Feed Items */}
          <div className="flex-1 overflow-y-auto">
            {feed
              .filter(
                (p) =>
                  !feedFilter ||
                  p.ticker.includes(feedFilter) ||
                  p.insider_name.toUpperCase().includes(feedFilter)
              )
              .map((p) => (
                <div
                  key={p.id}
                  className="flex items-start gap-2 px-3 py-1.5 border-b border-[var(--bg-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <span className="text-[9px] font-mono text-[var(--text-muted)] whitespace-nowrap min-w-[56px]">
                    {formatDate(p.filing_date)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <TickerBadge ticker={p.ticker} />
                      <span className="text-[10px] font-mono text-[#ffb347]">
                        {formatValue(p.total_value)}
                      </span>
                    </div>
                    <div className="text-[9px] font-mono text-[var(--text-muted)] truncate mt-0.5">
                      {p.insider_name}
                      {p.insider_title ? `, ${p.insider_title}` : ''}
                    </div>
                  </div>
                  {p.forward_return != null && (
                    <span
                      className={`text-[9px] font-mono font-bold ${
                        p.forward_return > 0
                          ? 'text-[#00e5a0]'
                          : 'text-[#ff3b5c]'
                      }`}
                    >
                      {p.forward_return > 0 ? '+' : ''}
                      {p.forward_return.toFixed(0)}%
                    </span>
                  )}
                </div>
              ))}
            {feed.length === 0 && (
              <div className="flex items-center justify-center h-32">
                <span className="text-[var(--text-muted)] font-mono text-xs animate-pulse">
                  Loading feed...
                </span>
              </div>
            )}
          </div>

          {/* Sector Stats Mini */}
          <div className="border-t border-[var(--border-dim)] px-3 py-2">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[#4d7cff] font-mono text-[10px] font-bold">
                03
              </span>
              <span className="text-[var(--text-primary)] font-mono text-[10px] tracking-wider font-bold">
                OVERALL STATS
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div className="bg-[var(--bg-primary)] rounded px-2 py-1.5 border border-[var(--border-dim)]">
                <div className="text-[9px] font-mono text-[var(--text-muted)]">
                  WIN RATE
                </div>
                <div className="text-sm font-mono font-bold text-[#00e5a0]">
                  {stats?.overall_win_rate
                    ? `${stats.overall_win_rate.toFixed(0)}%`
                    : '—'}
                </div>
              </div>
              <div className="bg-[var(--bg-primary)] rounded px-2 py-1.5 border border-[var(--border-dim)]">
                <div className="text-[9px] font-mono text-[var(--text-muted)]">
                  AVG RETURN
                </div>
                <div
                  className={`text-sm font-mono font-bold ${
                    (stats?.avg_return || 0) > 0
                      ? 'text-[#00e5a0]'
                      : 'text-[#ff3b5c]'
                  }`}
                >
                  {stats?.avg_return
                    ? `${stats.avg_return > 0 ? '+' : ''}${stats.avg_return.toFixed(1)}%`
                    : '—'}
                </div>
              </div>
              <div className="bg-[var(--bg-primary)] rounded px-2 py-1.5 border border-[var(--border-dim)]">
                <div className="text-[9px] font-mono text-[var(--text-muted)]">
                  TOTAL VALUE
                </div>
                <div className="text-sm font-mono font-bold text-[#ffb347]">
                  {stats?.total_value
                    ? formatValue(stats.total_value)
                    : '—'}
                </div>
              </div>
              <div className="bg-[var(--bg-primary)] rounded px-2 py-1.5 border border-[var(--border-dim)]">
                <div className="text-[9px] font-mono text-[var(--text-muted)]">
                  PURCHASES
                </div>
                <div className="text-sm font-mono font-bold text-[var(--text-primary)]">
                  {stats?.total_purchases?.toLocaleString() || '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Status Bar */}
      <div className="flex items-center justify-between px-4 py-1 bg-[var(--bg-primary)] border-t border-[var(--border-dim)]">
        <div className="flex items-center gap-2">
          <span className="bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-2 py-0.5 text-[10px] font-mono text-[#4dd8e8]">
            {Math.floor(timer / 60)}:{(timer % 60).toString().padStart(2, '0')}
          </span>
          <span className="text-[9px] font-mono text-[var(--text-faint)]">
            since last refresh
          </span>
        </div>
        <div className="text-[9px] font-mono text-[var(--text-faint)]">
          SEC EDGAR | POLYGON.IO | REAL-TIME DATA
        </div>
      </div>
    </div>
  );
}
