'use client';
import { useState, useEffect } from 'react';
import { api, type ApiKeysStatus, type SignalWeights, type SystemStatus } from '@/lib/api';
import GlowCard from '@/components/ui/GlowCard';

export default function SettingsPanel() {
  const [apiKeys, setApiKeys] = useState<ApiKeysStatus | null>(null);
  const [weights, setWeights] = useState<SignalWeights | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [watchlist, setWatchlistLocal] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  // Form state for API keys
  const [editKeys, setEditKeys] = useState({
    massive_api_key: '',
    massive_s3_access_key_id: '',
    massive_s3_secret_access_key: '',
    massive_s3_endpoint: '',
    massive_s3_bucket: '',
  });

  const [newTicker, setNewTicker] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const [keysData, weightsData, statusData, wlData] = await Promise.all([
          api.getApiKeys(),
          api.getSignalWeights(),
          api.getSystemStatus(),
          api.getWatchlist(),
        ]);
        setApiKeys(keysData);
        setWeights(weightsData);
        setStatus(statusData);
        setWatchlistLocal(wlData.tickers || []);
        setEditKeys({
          massive_api_key: '',
          massive_s3_access_key_id: '',
          massive_s3_secret_access_key: '',
          massive_s3_endpoint: keysData.massive_s3_endpoint || '',
          massive_s3_bucket: keysData.massive_s3_bucket || '',
        });
      } catch (e) {
        console.error('Settings load error:', e);
      }
    };
    load();
  }, []);

  const saveApiKeys = async () => {
    setSaving(true);
    setMessage('');
    try {
      const payload: Record<string, string> = {};
      if (editKeys.massive_api_key) payload.massive_api_key = editKeys.massive_api_key;
      if (editKeys.massive_s3_access_key_id) payload.massive_s3_access_key_id = editKeys.massive_s3_access_key_id;
      if (editKeys.massive_s3_secret_access_key) payload.massive_s3_secret_access_key = editKeys.massive_s3_secret_access_key;
      if (editKeys.massive_s3_endpoint) payload.massive_s3_endpoint = editKeys.massive_s3_endpoint;
      if (editKeys.massive_s3_bucket) payload.massive_s3_bucket = editKeys.massive_s3_bucket;

      await api.updateApiKeys(payload);
      setMessage('API keys updated successfully');
      const refreshed = await api.getApiKeys();
      setApiKeys(refreshed);
      setEditKeys(prev => ({ ...prev, massive_api_key: '', massive_s3_access_key_id: '', massive_s3_secret_access_key: '' }));
    } catch (e) {
      setMessage('Failed to update API keys');
    } finally {
      setSaving(false);
    }
  };

  const saveWeights = async () => {
    if (!weights) return;
    setSaving(true);
    try {
      const result = await api.updateSignalWeights(weights);
      setWeights(result);
      setMessage('Signal weights updated');
    } catch (e) {
      setMessage('Failed to update weights');
    } finally {
      setSaving(false);
    }
  };

  const addTicker = () => {
    const t = newTicker.trim().toUpperCase();
    if (t && !watchlist.includes(t)) {
      const updated = [...watchlist, t];
      setWatchlistLocal(updated);
      api.updateWatchlist(updated);
      setNewTicker('');
    }
  };

  const removeTicker = (t: string) => {
    const updated = watchlist.filter((x) => x !== t);
    setWatchlistLocal(updated);
    api.updateWatchlist(updated);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-4 max-h-[calc(100vh-120px)] overflow-y-auto">
      {/* Connection Status */}
      <GlowCard>
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Connection Status</h3>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">REST API</span>
            <div className="flex items-center gap-2">
              <div
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: status?.api_connected ? '#00e5a0' : '#ff3b5c',
                  boxShadow: `0 0 6px ${status?.api_connected ? '#00e5a0' : '#ff3b5c'}`,
                }}
              />
              <span className="text-xs font-mono" style={{ color: status?.api_connected ? '#00e5a0' : '#ff3b5c' }}>
                {status?.api_connected ? 'Connected' : 'Disconnected'}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">S3 Flat Files</span>
            <div className="flex items-center gap-2">
              <div
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor: status?.s3_configured ? '#00e5a0' : '#ffb347',
                  boxShadow: `0 0 6px ${status?.s3_configured ? '#00e5a0' : '#ffb347'}`,
                }}
              />
              <span className="text-xs font-mono" style={{ color: status?.s3_configured ? '#00e5a0' : '#ffb347' }}>
                {status?.s3_configured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
          </div>
          {status?.api_error && (
            <p className="text-[10px] text-[#ff3b5c] mt-1">{status.api_error}</p>
          )}
        </div>
      </GlowCard>

      {/* API Keys */}
      <GlowCard>
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">API Keys</h3>
        {message && (
          <div className={`text-xs mb-2 px-2 py-1 rounded ${message.includes('success') ? 'bg-[#00e5a010] text-[#00e5a0]' : 'bg-[#ff3b5c10] text-[#ff3b5c]'}`}>
            {message}
          </div>
        )}
        <div className="space-y-3">
          <div>
            <label className="block text-[10px] text-[var(--text-secondary)] uppercase tracking-wider mb-1">REST API Key</label>
            <div className="text-xs font-mono text-[var(--text-muted)] mb-1">
              Current: {apiKeys?.massive_api_key || 'Not set'}
            </div>
            <input
              type="password"
              value={editKeys.massive_api_key}
              onChange={(e) => setEditKeys(prev => ({ ...prev, massive_api_key: e.target.value }))}
              placeholder="Enter new API key..."
              className="w-full bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] placeholder-[#55556a] focus:border-[#4d7cff] focus:outline-none transition-colors"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[var(--text-secondary)] uppercase tracking-wider mb-1">S3 Access Key ID</label>
            <div className="text-xs font-mono text-[var(--text-muted)] mb-1">
              Current: {apiKeys?.massive_s3_access_key_id || 'Not set'}
            </div>
            <input
              type="password"
              value={editKeys.massive_s3_access_key_id}
              onChange={(e) => setEditKeys(prev => ({ ...prev, massive_s3_access_key_id: e.target.value }))}
              placeholder="Enter S3 access key..."
              className="w-full bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] placeholder-[#55556a] focus:border-[#4d7cff] focus:outline-none transition-colors"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[var(--text-secondary)] uppercase tracking-wider mb-1">S3 Secret Key</label>
            <div className="text-xs font-mono text-[var(--text-muted)] mb-1">
              Current: {apiKeys?.massive_s3_secret_access_key || 'Not set'}
            </div>
            <input
              type="password"
              value={editKeys.massive_s3_secret_access_key}
              onChange={(e) => setEditKeys(prev => ({ ...prev, massive_s3_secret_access_key: e.target.value }))}
              placeholder="Enter S3 secret key..."
              className="w-full bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] placeholder-[#55556a] focus:border-[#4d7cff] focus:outline-none transition-colors"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[var(--text-secondary)] uppercase tracking-wider mb-1">S3 Endpoint</label>
              <input
                type="text"
                value={editKeys.massive_s3_endpoint}
                onChange={(e) => setEditKeys(prev => ({ ...prev, massive_s3_endpoint: e.target.value }))}
                className="w-full bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] focus:border-[#4d7cff] focus:outline-none transition-colors"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-secondary)] uppercase tracking-wider mb-1">S3 Bucket</label>
              <input
                type="text"
                value={editKeys.massive_s3_bucket}
                onChange={(e) => setEditKeys(prev => ({ ...prev, massive_s3_bucket: e.target.value }))}
                className="w-full bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] focus:border-[#4d7cff] focus:outline-none transition-colors"
              />
            </div>
          </div>
          <button
            onClick={saveApiKeys}
            disabled={saving}
            className="w-full py-2 text-xs font-semibold rounded bg-[#4d7cff20] text-[#4d7cff] hover:bg-[#4d7cff30] transition-all duration-200 disabled:opacity-50"
            style={{ boxShadow: '0 0 12px rgba(77,124,255,0.15)' }}
          >
            {saving ? 'Saving...' : 'Save API Keys'}
          </button>
        </div>
      </GlowCard>

      {/* Signal Weights */}
      <GlowCard>
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Signal Weights</h3>
        <p className="text-[10px] text-[var(--text-muted)] mb-3">Adjust the weight of each signal model (should sum to 1.0)</p>
        {weights && (
          <div className="space-y-3">
            {[
              { key: 'garch_weight' as const, label: 'GARCH Volatility', color: '#4d7cff' },
              { key: 'rainbow_weight' as const, label: 'Rainbow Oscillator', color: '#a855f7' },
              { key: 'insider_weight' as const, label: 'Insider Conviction', color: '#00e5a0' },
            ].map(({ key, label, color }) => (
              <div key={key}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-[var(--text-secondary)]">{label}</span>
                  <span className="text-xs font-mono" style={{ color }}>{(weights[key] * 100).toFixed(0)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={weights[key] * 100}
                  onChange={(e) => setWeights(prev => prev ? { ...prev, [key]: parseInt(e.target.value) / 100 } : prev)}
                  className="w-full h-1 rounded-full appearance-none cursor-pointer"
                  style={{
                    background: `linear-gradient(to right, ${color} ${weights[key] * 100}%, #1e1e2e ${weights[key] * 100}%)`,
                  }}
                />
              </div>
            ))}
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-dim)]">
              <span className="text-xs text-[var(--text-secondary)]">Total</span>
              <span className={`text-xs font-mono ${
                Math.abs((weights.garch_weight + weights.rainbow_weight + weights.insider_weight) - 1) < 0.01
                  ? 'text-[#00e5a0]' : 'text-[#ff3b5c]'
              }`}>
                {((weights.garch_weight + weights.rainbow_weight + weights.insider_weight) * 100).toFixed(0)}%
              </span>
            </div>
            <button
              onClick={saveWeights}
              disabled={saving}
              className="w-full py-2 text-xs font-semibold rounded bg-[#a855f720] text-[#a855f7] hover:bg-[#a855f730] transition-all duration-200 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Weights'}
            </button>
          </div>
        )}
      </GlowCard>

      {/* Watchlist Management */}
      <GlowCard>
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Watchlist</h3>
        <div className="flex gap-2 mb-3">
          <input
            type="text"
            value={newTicker}
            onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && addTicker()}
            placeholder="Add ticker..."
            className="flex-1 bg-[var(--bg-primary)] border border-[var(--border-dim)] rounded px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] placeholder-[#55556a] focus:border-[#4d7cff] focus:outline-none"
          />
          <button
            onClick={addTicker}
            className="px-3 py-1.5 text-xs font-semibold rounded bg-[#00e5a020] text-[#00e5a0] hover:bg-[#00e5a030] transition-all"
          >
            Add
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {watchlist.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono bg-[var(--bg-elevated)] border border-[var(--border-dim)] rounded text-[var(--text-primary)]"
            >
              {t}
              <button
                onClick={() => removeTicker(t)}
                className="text-[var(--text-muted)] hover:text-[#ff3b5c] transition-colors ml-0.5"
              >
                x
              </button>
            </span>
          ))}
        </div>
      </GlowCard>
    </div>
  );
}
