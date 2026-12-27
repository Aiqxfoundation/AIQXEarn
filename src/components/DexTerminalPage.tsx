import React, { FC } from 'react';
import { AlertCircle, RefreshCw, ArrowLeft } from 'lucide-react';
import { RealCandlestickChart } from './RealCandlestickChart';
import { RealSwapTerminal } from './RealSwapTerminal';
import { PoolMetrics } from '../lib/marketData';

const formatLivePrice = (price: number): string => {
  if (!Number.isFinite(price) || price <= 0) return '—';
  if (price >= 1) return `$${price.toFixed(2)}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  return `$${price.toFixed(6)}`;
};

interface DexTerminalPageProps {
  poolMetrics: PoolMetrics;
  poolError?: string | null;
  isPoolLoading?: boolean;
  solBalance: number;
  aiqxBalance: number;
  onRefreshPool: () => void;
  onRefreshBalances: () => void;
  onBack?: () => void;
}

export const DexTerminalPage: FC<DexTerminalPageProps> = ({
  poolMetrics,
  poolError,
  isPoolLoading = false,
  solBalance,
  aiqxBalance,
  onRefreshPool,
  onRefreshBalances,
  onBack,
}) => {
  const hasLivePrice = poolMetrics.loaded && poolMetrics.baseTokenPriceUsd > 0;
  const priceChange =
    poolMetrics.priceChange24h !== null && Number.isFinite(poolMetrics.priceChange24h)
      ? poolMetrics.priceChange24h
      : null;

  return (
    <div className="relative space-y-4">
      {poolError && !poolMetrics.loaded && (
        <div
          role="alert"
          className="absolute top-0 right-0 z-20 rounded-xl bg-[#1F1417]/95 backdrop-blur-sm border border-rose-500/35 px-3.5 py-2 flex items-center gap-3 text-xs text-rose-300 shadow-lg"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
            <span className="truncate max-w-[260px]">{poolError}</span>
          </div>
          <button
            type="button"
            onClick={onRefreshPool}
            disabled={isPoolLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#171D27] hover:bg-[#1E2533] text-white font-medium transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3 h-3 ${isPoolLoading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Minimal Token Header: Back + AIQX + Live Price */}
      <div className="flex items-center gap-3 px-0.5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="w-8 h-8 rounded-lg bg-[#11161E] hover:bg-[#171D27] border border-[#1E2533] text-[#8B949E] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        <img
          src="/aiqx-logo.png"
          alt="AIQX"
          className="w-8 h-8 rounded-full object-cover ring-1 ring-[#1E2533] shrink-0"
        />
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="text-lg font-bold tracking-tight text-white leading-none">
            AIQX
          </h1>
          <span className="font-mono text-base font-semibold tabular-nums text-[#F5A623] leading-none">
            {hasLivePrice ? formatLivePrice(poolMetrics.baseTokenPriceUsd) : '—'}
          </span>
          {priceChange !== null && (
            <span
              className={`font-mono text-xs font-medium tabular-nums leading-none ${
                priceChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {priceChange >= 0 ? '+' : ''}
              {priceChange.toFixed(2)}%
            </span>
          )}
        </div>
      </div>

      {/* Main Trading Workspace: Chart + Swap Ticket (strict fixed desktop height) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-stretch min-w-0 lg:h-[540px]">
        <RealCandlestickChart
          poolMetrics={poolMetrics}
          onRefreshPool={onRefreshPool}
        />
        <RealSwapTerminal
          poolMetrics={poolMetrics}
          solBalance={solBalance}
          aiqxBalance={aiqxBalance}
          onRefreshBalances={onRefreshBalances}
        />
      </div>
    </div>
  );
};
