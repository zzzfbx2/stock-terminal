'use client';
import { useEffect } from 'react';
import { useStore } from '@/lib/store';

/**
 * Syncs the Zustand theme state to the document's data-theme attribute.
 * Renders nothing — mount once in the app root.
 */
export default function ThemeProvider() {
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return null;
}
