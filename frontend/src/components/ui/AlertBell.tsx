'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useStore } from '@/lib/store';
import { api, type AlertRule } from '@/lib/api';

function timeAgo(ts: number): string {
  const diff = Math.floor(Date.now() / 1000 - ts);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export default function AlertBell() {
  const { alerts, unreadAlertCount, markAlertsRead, clearAlerts } = useStore();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'alerts' | 'rules'>('alerts');
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const toggleOpen = () => {
    setOpen((v) => !v);
    if (!open) {
      markAlertsRead();
      api.listAlerts().then((d) => setRules(d.rules)).catch(() => {});
    }
  };

  const handleDeleteRule = async (id: string) => {
    await api.deleteAlert(id);
    setRules((r) => r.filter((rule) => rule.id !== id));
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        onClick={toggleOpen}
        className="relative flex items-center justify-center w-7 h-7 rounded-full transition-all"
        style={{
          backgroundColor: unreadAlertCount > 0 ? 'rgba(255,59,92,0.15)' : 'rgba(136,136,160,0.1)',
          color: unreadAlertCount > 0 ? '#ff3b5c' : '#8888a0',
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadAlertCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] flex items-center justify-center text-[8px] font-mono font-bold rounded-full bg-[#ff3b5c] text-white px-0.5"
            style={{ boxShadow: '0 0 6px #ff3b5c' }}
          >
            {unreadAlertCount > 99 ? '99+' : unreadAlertCount}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div
          className="absolute right-0 top-9 w-[340px] max-h-[420px] bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded-lg shadow-xl z-50 flex flex-col overflow-hidden"
          style={{ boxShadow: '0 8px 32px rgba(0,0,0,0.4)' }}
        >
          {/* Tabs */}
          <div className="flex items-center border-b border-[var(--border-dim)] shrink-0">
            <button
              onClick={() => setTab('alerts')}
              className={`flex-1 py-2 text-[10px] font-mono tracking-wider transition-all ${
                tab === 'alerts' ? 'text-[#ff3b5c] bg-[#ff3b5c08] border-b-2 border-[#ff3b5c]' : 'text-[var(--text-muted)]'
              }`}
            >
              ALERTS ({alerts.length})
            </button>
            <button
              onClick={() => { setTab('rules'); api.listAlerts().then((d) => setRules(d.rules)).catch(() => {}); }}
              className={`flex-1 py-2 text-[10px] font-mono tracking-wider transition-all ${
                tab === 'rules' ? 'text-[#4d7cff] bg-[#4d7cff08] border-b-2 border-[#4d7cff]' : 'text-[var(--text-muted)]'
              }`}
            >
              RULES ({rules.length})
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto min-h-0">
            {tab === 'alerts' && (
              <>
                {alerts.length === 0 ? (
                  <div className="p-6 text-center">
                    <span className="text-[10px] font-mono text-[var(--text-faint)]">No alerts yet</span>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-dim)]">
                    {alerts.map((a, i) => (
                      <div key={`${a.id}-${i}`} className="px-3 py-2.5 hover:bg-[var(--bg-hover)] transition-all">
                        <div className="flex items-center gap-2 mb-0.5">
                          <div
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: a.severity === 'HIGH' ? '#ff3b5c' : '#ffb347',
                              boxShadow: `0 0 4px ${a.severity === 'HIGH' ? '#ff3b5c' : '#ffb347'}`,
                            }}
                          />
                          <span className="text-[10px] font-mono font-bold text-[var(--text-primary)]">{a.ticker}</span>
                          <span className="text-[8px] font-mono text-[var(--text-faint)] ml-auto">{timeAgo(a.timestamp)}</span>
                        </div>
                        <span className="text-[9px] font-mono text-[var(--text-secondary)] block pl-3.5">{a.message}</span>
                        <span className="text-[8px] font-mono text-[var(--text-faint)] block pl-3.5 mt-0.5">
                          {a.type === 'signal_threshold' ? 'Signal' : 'Price'}: {a.value} {a.type === 'signal_threshold' ? (a.value > a.threshold ? '>' : '<') : (a.value > a.threshold ? '>' : '<')} {a.threshold}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {tab === 'rules' && (
              <>
                {rules.length === 0 ? (
                  <div className="p-6 text-center">
                    <span className="text-[10px] font-mono text-[var(--text-faint)]">No active rules</span>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-dim)]">
                    {rules.map((r) => (
                      <div key={r.id} className="px-3 py-2.5 flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-mono font-bold text-[var(--text-primary)]">{r.ticker}</span>
                            <span
                              className="text-[8px] font-mono px-1 py-0.5 rounded border"
                              style={{
                                color: r.fired ? '#00e5a0' : '#4d7cff',
                                borderColor: r.fired ? '#00e5a030' : '#4d7cff30',
                                backgroundColor: r.fired ? '#00e5a008' : '#4d7cff08',
                              }}
                            >
                              {r.fired ? 'FIRED' : 'ACTIVE'}
                            </span>
                          </div>
                          <span className="text-[9px] font-mono text-[var(--text-muted)] block truncate">
                            {r.alert_type === 'signal_threshold' ? 'Signal' : 'Price'} {r.condition} {r.threshold}
                          </span>
                        </div>
                        <button
                          onClick={() => handleDeleteRule(r.id)}
                          className="text-[10px] text-[#ff3b5c] hover:text-[#ff3b5c] opacity-50 hover:opacity-100 transition-all px-1"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-3 py-2 border-t border-[var(--border-dim)] shrink-0">
            {tab === 'alerts' && alerts.length > 0 && (
              <button onClick={clearAlerts} className="text-[9px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-all">
                Clear all
              </button>
            )}
            <button
              onClick={() => setShowCreate((v) => !v)}
              className="text-[9px] font-mono text-[#4d7cff] hover:text-[#6b9aff] transition-all ml-auto"
            >
              + New Alert
            </button>
          </div>

          {/* Inline Create Form */}
          {showCreate && <CreateAlertForm onCreated={() => { setShowCreate(false); api.listAlerts().then((d) => setRules(d.rules)).catch(() => {}); }} />}
        </div>
      )}
    </div>
  );
}

// ─── Inline Create Alert Form ───────────────────────────────────

function CreateAlertForm({ onCreated }: { onCreated: () => void }) {
  const { activeTicker } = useStore();
  const [ticker, setTicker] = useState(activeTicker);
  const [alertType, setAlertType] = useState<'signal_threshold' | 'price_level'>('signal_threshold');
  const [condition, setCondition] = useState<'above' | 'below'>('above');
  const [threshold, setThreshold] = useState('60');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = useCallback(async () => {
    if (!ticker.trim() || !threshold) return;
    setSubmitting(true);
    try {
      await api.createAlert({
        ticker: ticker.trim().toUpperCase(),
        alert_type: alertType,
        condition,
        threshold: parseFloat(threshold),
      });
      onCreated();
    } catch {
      // silent
    } finally {
      setSubmitting(false);
    }
  }, [ticker, alertType, condition, threshold, onCreated]);

  return (
    <div className="px-3 py-3 border-t border-[var(--border-dim)] bg-[var(--bg-primary)]">
      <div className="flex gap-2 mb-2">
        <input
          type="text"
          value={ticker}
          onChange={(e) => setTicker(e.target.value.toUpperCase())}
          placeholder="AAPL"
          className="w-16 px-1.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center focus:border-[#4d7cff40] outline-none"
        />
        <select
          value={alertType}
          onChange={(e) => setAlertType(e.target.value as 'signal_threshold' | 'price_level')}
          className="flex-1 px-1.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#4d7cff40] outline-none"
        >
          <option value="signal_threshold">Signal Score</option>
          <option value="price_level">Price Level</option>
        </select>
      </div>
      <div className="flex gap-2">
        <select
          value={condition}
          onChange={(e) => setCondition(e.target.value as 'above' | 'below')}
          className="w-20 px-1.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] focus:border-[#4d7cff40] outline-none"
        >
          <option value="above">Above</option>
          <option value="below">Below</option>
        </select>
        <input
          type="number"
          value={threshold}
          onChange={(e) => setThreshold(e.target.value)}
          placeholder="60"
          className="flex-1 px-1.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-dim)] rounded text-[10px] font-mono text-[var(--text-primary)] text-center focus:border-[#4d7cff40] outline-none"
        />
        <button
          onClick={handleSubmit}
          disabled={submitting}
          className="px-3 py-1 text-[9px] font-mono font-bold text-[#4d7cff] bg-[#4d7cff15] border border-[#4d7cff30] rounded hover:bg-[#4d7cff25] transition-all disabled:opacity-50"
        >
          {submitting ? '...' : 'CREATE'}
        </button>
      </div>
    </div>
  );
}
