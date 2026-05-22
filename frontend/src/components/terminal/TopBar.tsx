'use client';
import { useState, useEffect } from 'react';
import { useStore } from '@/lib/store';
import MacroBadge from '@/components/ui/MacroBadge';
import AlertBell from '@/components/ui/AlertBell';

export default function TopBar() {
  const { activeTicker, setActiveTicker, wsConnected, activePanel, setActivePanel, watchlist, addToWatchlist, theme, toggleTheme } = useStore();
  const [search, setSearch] = useState('');
  const [time, setTime] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString('en-US', { hour12: false, timeZone: 'America/New_York' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleSearch = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && search.trim()) {
      setActiveTicker(search.trim().toUpperCase());
      setSearch('');
      if (activePanel !== 'dashboard') setActivePanel('dashboard');
    }
  };

  const navItems = [
    { key: 'dashboard' as const, label: 'Dashboard' },
    { key: 'rainbow' as const, label: 'Rainbow' },
    { key: 'insider' as const, label: 'Insider Alpha' },
    { key: 'gann' as const, label: 'Gann Sq9' },
    { key: 'backtest' as const, label: 'Backtest' },
    { key: 'alpha-scanner' as const, label: 'Alpha Scanner' },
    { key: 'pairs' as const, label: 'Pairs' },
    { key: 'volume' as const, label: 'Liquidity' },
    { key: 'springboard' as const, label: 'Springboard' },
    { key: 'montecarlo' as const, label: 'Monte Carlo' },
    { key: 'regime-mc' as const, label: 'Regime MC' },
    { key: 'box-breakout' as const, label: 'Box B/O' },
    { key: 'macro' as const, label: 'Macro' },
    { key: 'settings' as const, label: 'Settings' },
  ];

  return (
    <div className="h-11 bg-[var(--bg-primary)] border-b border-[var(--border-dim)] flex items-center px-4 gap-4">
      {/* Logo */}
      <div className="flex items-center gap-2 mr-2">
        <div
          className="w-2 h-2 rounded-full bg-[#4d7cff]"
          style={{ boxShadow: '0 0 8px #4d7cff' }}
        />
        <span className="text-sm font-bold text-[var(--text-primary)] tracking-tight">$AI TERMINAL</span>
      </div>

      {/* Search */}
      <div className="relative">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value.toUpperCase())}
          onKeyDown={handleSearch}
          placeholder="Search ticker..."
          className="w-40 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded px-3 py-1 text-xs font-mono text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[#4d7cff] focus:outline-none focus:shadow-[0_0_8px_rgba(77,124,255,0.15)] transition-all"
        />
      </div>

      {/* Active Ticker */}
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-mono font-bold text-[#4d7cff]" style={{ textShadow: '0 0 8px rgba(77,124,255,0.3)' }}>
          {activeTicker}
        </span>
        {!watchlist.includes(activeTicker) && (
          <button
            onClick={() => addToWatchlist(activeTicker)}
            title="Add to watchlist"
            className="flex items-center justify-center w-5 h-5 rounded bg-[#4d7cff15] border border-[#4d7cff30] text-[#4d7cff] text-xs font-bold hover:bg-[#4d7cff25] hover:border-[#4d7cff50] transition-all"
          >
            +
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex gap-1 ml-4">
        {navItems.map((item) => (
          <button
            key={item.key}
            onClick={() => setActivePanel(item.key)}
            className={`px-3 py-1 text-xs font-medium rounded transition-all duration-200 ${
              activePanel === item.key
                ? 'bg-[#4d7cff15] text-[#4d7cff] shadow-[0_0_8px_rgba(77,124,255,0.1)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover-overlay)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Right side */}
      <div className="ml-auto flex items-center gap-4">
        {/* Macro Regime */}
        <MacroBadge />

        {/* Alerts */}
        <AlertBell />

        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          title={!mounted ? 'Toggle theme' : theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex items-center justify-center w-7 h-7 rounded-full transition-all duration-200 text-sm"
          style={{
            backgroundColor: !mounted || theme === 'dark' ? 'rgba(255,179,71,0.12)' : 'rgba(77,124,255,0.12)',
            color: !mounted || theme === 'dark' ? '#ffb347' : '#4d7cff',
          }}
        >
          {!mounted || theme === 'dark' ? '\u2600' : '\u263D'}
        </button>

        {/* Connection status */}
        <div className="flex items-center gap-1.5">
          <div
            className="w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: wsConnected ? '#00e5a0' : '#ff3b5c',
              boxShadow: `0 0 4px ${wsConnected ? '#00e5a0' : '#ff3b5c'}`,
              animation: wsConnected ? 'none' : 'pulse 2s infinite',
            }}
          />
          <span className="text-[10px] text-[var(--text-muted)] font-mono">
            {wsConnected ? 'LIVE' : 'OFFLINE'}
          </span>
        </div>

        {/* Market time */}
        <div className="text-xs font-mono text-[var(--text-secondary)]">
          <span className="text-[10px] text-[var(--text-muted)] mr-1">ET</span>
          {time}
        </div>
      </div>
    </div>
  );
}
