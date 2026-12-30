import React, { FC } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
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
          className="aiqx-popover-in sm:absolute sm:top-0 sm:right-0 z-20 relative overflow-hidden rounded-2xl bg-[#0F131A]/95 backdrop-blur-2xl border border-rose-500/25 px-3.5 py-2.5 flex items-center justify-between sm:justify-start gap-3 text-xs shadow-[0_20px_48px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.05)]"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" />
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
            </span>
            <span className="text-[#E6EDF3] truncate max-w-[260px]">{poolError}</span>
          </div>
          <button
            type="button"
            onClick={onRefreshPool}
            disabled={isPoolLoading}
            className="h-7 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#F5A623] hover:bg-[#E59917] text-[#0B0E11] font-bold transition-colors cursor-pointer shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${isPoolLoading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Minimal Token Header: AIQX + Live Price */}
      <div className="flex items-center gap-3 px-0.5">
        <img
          src="/aiqx-logo.png"
          alt="AIQX"
          className="w-8 h-8 object-contain shrink-0"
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
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-stretch min-w-0 lg:min-h-[540px]">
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
