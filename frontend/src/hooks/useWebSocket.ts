'use client';
import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '@/lib/store';

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<NodeJS.Timeout>(undefined);
  const { setWsConnected, updateSnapshot, updateSignal } = useStore();

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket('ws://localhost:8000/ws');

    ws.onopen = () => {
      setWsConnected(true);
      // Subscribe to watchlist
      const watchlist = useStore.getState().watchlist;
      ws.send(JSON.stringify({ action: 'subscribe', tickers: watchlist }));
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'snapshot') {
        updateSnapshot(msg.data.ticker, msg.data);
      } else if (msg.type === 'signal') {
        updateSignal(msg.data.ticker, msg.data);
      } else if (msg.type === 'alert') {
        useStore.getState().addAlert(msg.data);
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
      reconnectTimer.current = setTimeout(connect, 3000);
    };

    ws.onerror = () => ws.close();
    wsRef.current = ws;
  }, [setWsConnected, updateSnapshot, updateSignal]);

  const sendMessage = useCallback((data: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data));
    }
  }, []);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimer.current);
      wsRef.current?.close();
    };
  }, [connect]);

  return { sendMessage };
}
