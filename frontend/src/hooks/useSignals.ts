'use client';
import { useState, useEffect, useCallback } from 'react';
import { api, type CompositeSignal } from '@/lib/api';

export function useSignals(ticker: string) {
  const [signal, setSignal] = useState<CompositeSignal | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSignal = useCallback(async () => {
    if (!ticker) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getSignals(ticker);
      setSignal(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to fetch signals');
    } finally {
      setLoading(false);
    }
  }, [ticker]);

  useEffect(() => {
    fetchSignal();
    const interval = setInterval(fetchSignal, 30_000);
    return () => clearInterval(interval);
  }, [fetchSignal]);

  return { signal, loading, error, refetch: fetchSignal };
}
