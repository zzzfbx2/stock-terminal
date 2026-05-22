'use client';
import TopBar from '@/components/terminal/TopBar';
import Dashboard from '@/components/terminal/Dashboard';
import ThemeProvider from '@/components/ui/ThemeProvider';
import { useWebSocket } from '@/hooks/useWebSocket';

export default function Home() {
  useWebSocket();

  return (
    <>
      <ThemeProvider />
      <main className="h-screen w-screen overflow-hidden bg-[var(--bg-primary)]">
        <TopBar />
        <Dashboard />
      </main>
    </>
  );
}
