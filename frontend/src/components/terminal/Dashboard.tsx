'use client';
import { useStore } from '@/lib/store';
import PriceChart from '@/components/chart/PriceChart';
import Watchlist from '@/components/market/Watchlist';
import SignalPanel from '@/components/signals/SignalPanel';
import ScannerPanel from '@/components/scanner/ScannerPanel';
import RainbowTerminal from '@/components/rainbow/RainbowTerminal';
import NewsPanel from '@/components/market/NewsPanel';
import SettingsPanel from '@/components/settings/SettingsPanel';
import InsiderTerminal from '@/components/insider/InsiderTerminal';
import GannTerminal from '@/components/gann/GannTerminal';
import BacktestTerminal from '@/components/backtest/BacktestTerminal';
import ActionableScanner from '@/components/scanner/ActionableScanner';
import PairsTerminal from '@/components/pairs/PairsTerminal';
import VolumeTerminal from '@/components/volume/VolumeTerminal';
import SpringboardTerminal from '@/components/springboard/SpringboardTerminal';
import MonteCarloTerminal from '@/components/montecarlo/MonteCarloTerminal';
import RegimeMCTerminal from '@/components/regime-mc/RegimeMCTerminal';
import BoxBreakoutTerminal from '@/components/box-breakout/BoxBreakoutTerminal';
import MacroTerminal from '@/components/macro/MacroTerminal';
import GlowCard from '@/components/ui/GlowCard';

export default function Dashboard() {
  const { activeTicker, activePanel } = useStore();

  if (activePanel === 'settings') {
    return <SettingsPanel />;
  }

  if (activePanel === 'insider') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <InsiderTerminal />
      </div>
    );
  }

  if (activePanel === 'gann') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <GannTerminal />
      </div>
    );
  }

  if (activePanel === 'backtest') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <BacktestTerminal />
      </div>
    );
  }

  if (activePanel === 'alpha-scanner') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <ActionableScanner />
      </div>
    );
  }

  if (activePanel === 'pairs') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <PairsTerminal />
      </div>
    );
  }

  if (activePanel === 'volume') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <VolumeTerminal />
      </div>
    );
  }

  if (activePanel === 'springboard') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <SpringboardTerminal />
      </div>
    );
  }

  if (activePanel === 'montecarlo') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <MonteCarloTerminal />
      </div>
    );
  }

  if (activePanel === 'regime-mc') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <RegimeMCTerminal />
      </div>
    );
  }

  if (activePanel === 'box-breakout') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <BoxBreakoutTerminal />
      </div>
    );
  }

  if (activePanel === 'macro') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <MacroTerminal />
      </div>
    );
  }

  if (activePanel === 'rainbow') {
    return (
      <div className="h-[calc(100vh-44px)]">
        <RainbowTerminal />
      </div>
    );
  }

  // Default: Dashboard
  return (
    <div className="grid grid-cols-12 grid-rows-[1fr_1fr] gap-3 p-3 h-[calc(100vh-44px)]">
      {/* Left: Watchlist (full height) */}
      <div className="col-span-2 row-span-2 h-full min-h-0">
        <Watchlist />
      </div>

      {/* Center top: Chart */}
      <div className="col-span-7 h-full min-h-0">
        <GlowCard className="h-full">
          <PriceChart ticker={activeTicker} />
        </GlowCard>
      </div>

      {/* Right: Signals (full height) */}
      <div className="col-span-3 row-span-2 h-full min-h-0">
        <SignalPanel ticker={activeTicker} />
      </div>

      {/* Center bottom left: Scanner */}
      <div className="col-span-3 h-full min-h-0">
        <ScannerPanel />
      </div>

      {/* Center bottom right: News */}
      <div className="col-span-4 h-full min-h-0">
        <NewsPanel ticker={activeTicker} />
      </div>
    </div>
  );
}
