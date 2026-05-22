import { create } from 'zustand';
import type { AlertPayload, CompositeSignal, Snapshot } from './api';

interface TerminalState {
  activeTicker: string;
  setActiveTicker: (t: string) => void;

  watchlist: string[];
  setWatchlist: (w: string[]) => void;

  watchlistData: Record<string, Snapshot>;
  updateSnapshot: (ticker: string, data: Snapshot) => void;

  signals: Record<string, CompositeSignal>;
  updateSignal: (ticker: string, signal: CompositeSignal) => void;

  addToWatchlist: (ticker: string) => void;
  removeFromWatchlist: (ticker: string) => void;

  activePanel: 'dashboard' | 'rainbow' | 'insider' | 'gann' | 'backtest' | 'alpha-scanner' | 'pairs' | 'volume' | 'springboard' | 'montecarlo' | 'regime-mc' | 'box-breakout' | 'macro' | 'settings';
  setActivePanel: (p: 'dashboard' | 'rainbow' | 'insider' | 'gann' | 'backtest' | 'alpha-scanner' | 'pairs' | 'volume' | 'springboard' | 'montecarlo' | 'regime-mc' | 'box-breakout' | 'macro' | 'settings') => void;

  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  toggleTheme: () => void;

  wsConnected: boolean;
  setWsConnected: (c: boolean) => void;

  alerts: AlertPayload[];
  unreadAlertCount: number;
  addAlert: (alert: AlertPayload) => void;
  clearAlerts: () => void;
  markAlertsRead: () => void;
}

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem('terminal-theme');
    if (stored === 'light' || stored === 'dark') return stored;
  }
  return 'dark';
}

export const useStore = create<TerminalState>((set) => ({
  activeTicker: 'AAPL',
  setActiveTicker: (t) => set({ activeTicker: t }),

  watchlist: ['AAPL', 'MSFT', 'GOOGL', 'TSLA', 'NVDA', 'AMZN', 'META', 'SPY', 'QQQ', 'AMD'],
  setWatchlist: (w) => set({ watchlist: w }),
  addToWatchlist: (ticker) =>
    set((s) => ({
      watchlist: s.watchlist.includes(ticker) ? s.watchlist : [...s.watchlist, ticker],
    })),
  removeFromWatchlist: (ticker) =>
    set((s) => ({
      watchlist: s.watchlist.filter((t) => t !== ticker),
    })),

  watchlistData: {},
  updateSnapshot: (ticker, data) =>
    set((s) => ({ watchlistData: { ...s.watchlistData, [ticker]: data } })),

  signals: {},
  updateSignal: (ticker, signal) =>
    set((s) => ({ signals: { ...s.signals, [ticker]: signal } })),

  activePanel: 'dashboard',
  setActivePanel: (p) => set({ activePanel: p }),

  theme: getInitialTheme(),
  setTheme: (t) => {
    if (typeof window !== 'undefined') localStorage.setItem('terminal-theme', t);
    set({ theme: t });
  },
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') localStorage.setItem('terminal-theme', next);
      return { theme: next };
    }),

  wsConnected: false,
  setWsConnected: (c) => set({ wsConnected: c }),

  alerts: [],
  unreadAlertCount: 0,
  addAlert: (alert) =>
    set((s) => ({
      alerts: [alert, ...s.alerts].slice(0, 100),
      unreadAlertCount: s.unreadAlertCount + 1,
    })),
  clearAlerts: () => set({ alerts: [], unreadAlertCount: 0 }),
  markAlertsRead: () => set({ unreadAlertCount: 0 }),
}));
